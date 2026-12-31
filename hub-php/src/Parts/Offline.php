<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub\Parts;

use Mesh2Play\Hub\Canonical;
use Mesh2Play\Hub\Fail;

/** Playing alone: sealed loot, offline sessions, and the beacon. */
trait Offline
{
    /** Offline branches remembered per checkpoint; more than one is already flagged. */
    private const MAX_BRANCHES = 16;

    /** Loot boxes and offline sessions remembered per account (as the Node hub). */
    private const MAX_MARKS = 10000;

    /** @return list<array{0:string,1:string,2:callable}> */
    private function offlineRoutes(): array
    {
        return [
            ['POST', '/loot/claim', fn ($c) => $this->lootClaim($c)],
            ['GET', '/beacon', fn () => $this->beacon()],
            ['POST', '/loot/reveal', fn ($c) => $this->loot($c)],
            ['POST', '/offline/sync', fn ($c) => $this->offline($c)],
        ];
    }

    /** Hash-chain beacon (one value per minute; another chain each week, or the week before would tell what comes), cached on disk. */
    private function beacon(): array
    {
        $n = 10080;
        $minute = intdiv($this->now(), 60000);
        [$season, $epoch] = [intdiv($minute, $n), $minute % $n + 1]; // from 1: 0 is the commitment
        $base = rtrim((string) $this->cfg['data_dir'], '/') . '/m2p-beacon-' . substr($this->hmac('beacon-file'), 0, 16);
        $file = "$base-$season.bin";
        $chain = is_file($file) ? (string) @file_get_contents($file) : '';
        if (strlen($chain) !== ($n + 1) * 32) {
            $h = hash('sha256', $this->hmac("beacon-seed|$season"), true);
            $parts = [$h];
            for ($i = 0; $i < $n; $i++) {
                $parts[] = $h = hash('sha256', $h, true);
            }
            $chain = implode('', array_reverse($parts));
            array_map(static fn ($old) => @unlink($old), glob("$base*") ?: []); // the seasons before
            // It holds the values to come of this season: owner-only (a data_dir in a shared /tmp would let
            // the host's other users read them), written whole and then renamed into place.
            $tmp = $file . '.' . bin2hex(random_bytes(4));
            $mask = umask(0077);
            if (@file_put_contents($tmp, $chain, LOCK_EX) !== false) {
                @rename($tmp, $file) || @unlink($tmp);
            }
            umask($mask);
        }
        return ['season' => $season, 'epoch' => $epoch, 'value' => bin2hex(substr($chain, $epoch * 32, 32)), 'commitment' => bin2hex(substr($chain, 0, 32))];
    }

    private function loot(array $c): array
    {
        $a = $this->authed($c);
        $box = self::str($this->json($c)->boxId ?? null, 128, 1);
        $n = (int) ($this->db->one('SELECT n FROM m2p_loot_counts WHERE account = ? AND box = ?', [$a['id'], $box])['n'] ?? 0);
        // Same seed until claimed: retrying, reloading or reconnecting never re-rolls.
        return ['boxId' => $box, 'n' => $n, 'seed' => $this->hmac("loot|{$a['id']}|$box|$n")];
    }

    /** The names of loot boxes and of offline sessions are the player's word, and each takes a place for ever: not without end. */
    private function roomForMark(string $id): void
    {
        $n = $this->db->one('SELECT (SELECT COUNT(*) FROM m2p_loot_counts WHERE account = ?) + (SELECT COUNT(DISTINCT checkpoint) FROM m2p_offline WHERE account = ?) AS n', [$id, $id])['n'];
        if ((int) $n >= self::MAX_MARKS) {
            throw new Fail(409, 'limit_reached');
        }
    }

    private function lootClaim(array $c): array
    {
        $a = $this->member($c);
        $b = $this->json($c);
        $box = self::str($b->boxId ?? null, 128, 1);
        $n = self::int($b->n ?? null);
        return $this->db->tx(function () use ($a, $box, $n) {
            if (!$this->db->one('SELECT 1 FROM m2p_loot_counts WHERE account = ? AND box = ?', [$a['id'], $box])) {
                if ($n !== 0) {
                    throw new Fail(409, 'conflict');
                }
                $this->roomForMark($a['id']);
            }
            $this->db->upsert('m2p_loot_counts', ['account' => $a['id'], 'box' => $box, 'n' => 0], ['account', 'box'], []);
            if ($this->db->run('UPDATE m2p_loot_counts SET n = n + 1 WHERE account = ? AND box = ? AND n = ?', [$a['id'], $box, $n])->rowCount() !== 1) {
                throw new Fail(409, 'conflict');
            }
            return ['boxId' => $box, 'n' => $n + 1];
        });
    }

    private function offline(array $c): array
    {
        $a = $this->member($c);
        $b = $this->json($c, 512 * 1024);
        $cp = self::str($b->checkpoint ?? null, 128);
        $head = self::str($b->head ?? null, 128);
        $length = self::int($b->length ?? null);
        if ($length < 0 || $length > 1_000_000_000) {
            throw new Fail(400, 'bad_request');
        }
        $from = $b->from ?? null;
        $entries = $b->entries ?? null;
        if ($from !== null && (!$from instanceof \stdClass || !is_string($from->head ?? null) || strlen($from->head) > 128 || !is_int($from->length ?? null) || $from->length < 0)) {
            throw new Fail(400, 'bad_request');
        }
        if ($entries !== null && (!is_array($entries) || count($entries) > 5000)) {
            throw new Fail(400, 'bad_request');
        }
        $known = fn (string $h) => $this->db->one('SELECT len FROM m2p_offline WHERE account = ? AND checkpoint = ? AND head = ?', [$a['id'], $cp, $h]);
        // Branches before this sync (a longer head replacing its shorter self below is not a new one).
        $before = (int) $this->db->one('SELECT COUNT(*) AS n FROM m2p_offline WHERE account = ? AND checkpoint = ?', [$a['id'], $cp])['n'];
        if (!$before) {
            $this->roomForMark($a['id']);
        }
        // The answer to an earlier sync was lost and the player played on: the same session,
        // longer. Proven by hashing the entries since, it replaces the shorter head (as in Node).
        if ($from && is_array($entries) && !$known($head) && ($prev = $known($from->head)) && (int) $prev['len'] === $from->length
            && $this->extendsChain($from->head, $from->length, $entries, $head, $length)) {
            $this->db->run('DELETE FROM m2p_offline WHERE account = ? AND checkpoint = ? AND head = ?', [$a['id'], $cp, $from->head]);
        }
        $branches = (int) $this->db->one('SELECT COUNT(*) AS n FROM m2p_offline WHERE account = ? AND checkpoint = ?', [$a['id'], $cp])['n'];
        if ($branches < self::MAX_BRANCHES && !$known($head)) {
            // Capped: a cheater could otherwise post endless branches.
            $this->db->upsert('m2p_offline', ['account' => $a['id'], 'checkpoint' => $cp, 'head' => $head, 'len' => $length], ['account', 'checkpoint', 'head'], []);
            $branches = (int) $this->db->one('SELECT COUNT(*) AS n FROM m2p_offline WHERE account = ? AND checkpoint = ?', [$a['id'], $cp])['n'];
        }
        $flagged = $branches > 1;
        if ($flagged && $branches > $before) {
            // Once per new branch: resending the same heads used to add a flag every time and push
            // the operator's other flags out of the list.
            $this->flag($a['id'], 'offline_branch', $cp);
        }
        return ['accepted' => !$flagged, 'flagged' => $flagged, 'branches' => $branches];
    }

    /** Whether `entries` continue the chain at `fromHead` (length `fromLength`) up to `head` (length `length`). */
    private function extendsChain(string $fromHead, int $fromLength, array $entries, string $head, int $length): bool
    {
        if ($fromLength + count($entries) !== $length) {
            return false;
        }
        $prev = $fromHead;
        foreach (array_values($entries) as $n => $e) {
            if (!$e instanceof \stdClass || ($e->i ?? null) !== $fromLength + $n || ($e->prev ?? null) !== $prev) {
                return false;
            }
            try {
                $prev = hash('sha256', Canonical::encode($e)); // AttemptChain.hashEntry
            } catch (\Throwable) {
                return false;
            }
        }
        return $prev === $head;
    }
}
