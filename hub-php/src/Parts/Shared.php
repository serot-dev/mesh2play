<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub\Parts;

use Mesh2Play\Hub\Canonical;
use Mesh2Play\Hub\Db;
use Mesh2Play\Hub\Fail;

/**
 * Shared data: what a persistent world keeps (chunks, buildings, a town's state).
 * `player:<id>` (and `player:<id>:…`) is that player's to write; the rest is for accounts with
 * standing (hosts, judges, your servers). Writes carry the version they replace. Same rules as the
 * Node hub.
 */
trait Shared
{
    private const SHARED_KEYS = 100000;

    /** Writes each signer account makes a minute at most in committee spaces (`committee_spaces`), as the Node hub. */
    private const COSIGNED_PER_MINUTE = 30;

    private const PLAYER_KEYS = 1000;

    private const PLAYER_BYTES = 4194304;

    /** @return list<array{0:string,1:string,2:callable}> */
    private function sharedRoutes(): array
    {
        return [
            ['GET', '/shared/([\w.:-]{1,64})/([\w.:-]{1,128})', fn ($c, $space, $key) => $this->sharedGet($c, $space, $key)],
            ['GET', '/shared/([\w.:-]{1,64})', fn ($c, $space) => $this->sharedList($c, $space)],
            ['PUT', '/shared/([\w.:-]{1,64})/([\w.:-]{1,128})', fn ($c, $space, $key) => $this->sharedPut($c, $space, $key)],
        ];
    }

    private static function sharedId(string $space, string $key): string
    {
        return bin2hex($space) . ':' . bin2hex($key);
    }

    /** A player's own spaces (`player:<id>` and `player:<id>:…`) for its data export, ordered as the Node hub orders them. */
    private function ownShared(string $id): array
    {
        $h = bin2hex('player:' . $id);
        $out = [];
        foreach ($this->db->all('SELECT k, version, data FROM m2p_shared WHERE k LIKE ? OR k LIKE ?', [$h . ':%', $h . '3a%']) as $r) {
            [$sp, $key] = explode(':', $r['k'], 2);
            $out[] = ['space' => (string) hex2bin($sp), 'key' => (string) hex2bin($key), 'version' => (int) $r['version'], 'data' => json_decode($r['data'], false)];
        }
        usort($out, fn ($x, $y) => strcmp($x['space'], $y['space']) ?: strcmp($x['key'], $y['key']));
        return $out;
    }

    private function sharedGet(array $c, string $space, string $key): array
    {
        $this->authed($c);
        $row = $this->db->one('SELECT version, data, at FROM m2p_shared WHERE k = ?', [self::sharedId($space, $key)]);
        return $row && ((int) $row['at'] === 0 || (int) $row['at'] >= $this->lapsedBefore($space)) ? ['version' => (int) $row['version'], 'data' => json_decode($row['data'], false)] : ['version' => 0, 'data' => null];
    }

    /** Keys of a space in order, with their versions, after `after` (100 at most). */
    private function sharedList(array $c, string $space): array
    {
        $this->authed($c);
        $q = $c['query'];
        $after = $q['after'] ?? '';
        if (!is_string($after) || strlen($after) > 128) {
            throw new Fail(400, 'bad_request');
        }
        $limit = min(100, max(1, self::qInt($q, 'limit', 100)));
        $prefix = bin2hex($space) . ':';
        $rows = $this->db->all("SELECT k, version FROM m2p_shared WHERE k > ? AND k < ? AND (at = 0 OR at >= ?) ORDER BY k LIMIT $limit", [$prefix . bin2hex($after), bin2hex($space) . ';', $this->lapsedBefore($space)]);
        $entries = array_map(static fn ($r) => ['key' => (string) hex2bin(substr($r['k'], strlen($prefix))), 'version' => (int) $r['version']], $rows);
        return ['entries' => $entries, 'cursor' => $entries ? end($entries)['key'] : $after];
    }

    private function committeeSpace(string $space): bool
    {
        return self::listed($this->cfg['committee_spaces'], $space);
    }

    /** Values of a committee space last written before this (ms) read as never written (`committee_keep_days`); 0 in the others. */
    private function lapsedBefore(string $space): int
    {
        $days = (float) $this->cfg['committee_keep_days'];
        return $days > 0 && $this->committeeSpace($space) ? (int) floor($this->now() - $days * 86400000) : 0;
    }

    /**
     * In a committee space (`committee_spaces`, as the Node hub's `committeeSpaces`): signed by the
     * keys of two accounts at least (as `voucher` counts them), each signing what is written; each
     * signer account writes `COSIGNED_PER_MINUTE` a minute at most there.
     */
    private function cosigned(string $space, string $key, int $version, mixed $data, mixed $signed): bool
    {
        if (!is_array($signed) || count($signed) > 9) {
            return false;
        }
        if (!$this->committeeSpace($space)) {
            return false;
        }
        $value = (object) ['t' => 'm2p.shared', 'space' => $space, 'key' => $key, 'version' => $version, 'data' => $data];
        $by = [];
        foreach ($signed as $s) {
            if (!is_array($s) || count($s) !== 2 || !is_string($s[0]) || !is_string($s[1])) {
                continue;
            }
            $acc = $this->voucher($s[0]);
            if ($acc !== null && !isset($by[$acc]) && Canonical::verify($s[0], $value, $s[1])) {
                $by[$acc] = true;
            }
        }
        if (count($by) < 2) {
            return false;
        }
        // Each signer account writes 30 a minute at most there (two that agree cannot rewrite a whole world).
        $this->rateLimit(array_map(fn ($a) => ['cw:' . $a, self::COSIGNED_PER_MINUTE / max(1, (float) $this->cfg['rate_per_minute'])], array_keys($by)));
        return true;
    }

    private function sharedPut(array $c, string $space, string $key): array
    {
        $a = $this->member($c);
        $b = $this->json($c, 81920);
        $version = self::int($b->version ?? null);
        if ($version < 0) {
            throw new Fail(400, 'bad_request');
        }
        // `player:<id>` (and `player:<id>:…`) is that player's (and your trusted servers'), never
        // another player's however much standing it has; the rest is for accounts with standing.
        $owner = str_starts_with($space, 'player:') ? explode(':', substr($space, 7))[0] : null;
        $keys = array_column($this->db->all('SELECT pk FROM m2p_keys WHERE account = ? AND retired IS NULL', [$a['id']]), 'pk');
        $may = $owner !== null
            ? $owner === $a['id'] || array_filter($keys, fn ($k) => $this->trusted($k)) !== []
            : array_filter($keys, fn ($k) => $this->eligibleKey($k)) !== [];
        $data = property_exists($b, 'data') ? $b->data : null;
        if (!$may && !$this->cosigned($space, $key, $version, $data, $b->signed ?? null)) {
            throw new Fail(403, 'forbidden');
        }
        $encoded = Canonical::encode($data);
        if (strlen($encoded) > 65536) {
            throw new Fail(413, 'too_large');
        }
        $id = self::sharedId($space, $key);
        return $this->db->tx(function () use ($owner, $id, $space, $version, $data, $encoded) {
            if ($owner !== null) {
                // A player's own spaces have a quota (they could otherwise fill the server's disk), whoever writes them.
                $this->db->lockRows('m2p_accounts', 'id', [$owner]);
                $h = bin2hex('player:' . $owner);
                $q = $this->db->one('SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS b FROM m2p_shared WHERE (k LIKE ? OR k LIKE ?) AND k <> ?', [$h . ':%', $h . '3a%', $id]);
                if ((int) $q['n'] + 1 > self::PLAYER_KEYS || (int) $q['b'] + strlen($encoded) > self::PLAYER_BYTES) {
                    throw new Fail(409, 'limit_reached');
                }
            }
            $lapsed = $this->lapsedBefore($space);
            $this->db->run('DELETE FROM m2p_shared WHERE k = ? AND at > 0 AND at < ?', [$id, $lapsed]);
            $cur = $this->db->one('SELECT version FROM m2p_shared WHERE k = ?', [$id]);
            if ((int) ($cur['version'] ?? 0) !== $version) {
                throw new Fail(409, 'conflict');
            }
            if ($cur) {
                if ($this->db->run('UPDATE m2p_shared SET version = ?, data = ?, size = ?, at = ? WHERE k = ? AND version = ?', [$version + 1, $encoded, strlen($encoded), $this->now(), $id, $version])->rowCount() !== 1) {
                    throw new Fail(409, 'conflict');
                }
            } else {
                $prefix = bin2hex($space) . ':';
                $range = [$prefix, bin2hex($space) . ';'];
                $full = fn () => (int) $this->db->one('SELECT COUNT(*) AS n FROM m2p_shared WHERE k > ? AND k < ?', $range)['n'] >= self::SHARED_KEYS;
                if ($full()) {
                    // What lapsed leaves its place.
                    $this->db->run('DELETE FROM m2p_shared WHERE k > ? AND k < ? AND at > 0 AND at < ?', [...$range, $lapsed]);
                    if ($full()) {
                        throw new Fail(409, 'limit_reached');
                    }
                }
                try {
                    $this->db->run('INSERT INTO m2p_shared (k, version, data, size, at) VALUES (?, ?, ?, ?, ?)', [$id, 1, $encoded, strlen($encoded), $this->now()]);
                } catch (\PDOException $e) {
                    if (Db::isUniqueViolation($e)) {
                        throw new Fail(409, 'conflict'); // another writer was first
                    }
                    throw $e;
                }
            }
            return ['version' => $version + 1, 'data' => $data];
        });
    }
}
