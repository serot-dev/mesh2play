<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub\Parts;

use Mesh2Play\Hub\Db;
use Mesh2Play\Hub\Fail;

/** Limits per account and per address, and the sweep of what expired. */
trait Limits
{
    /**
     * Rate-limit key for an address. IPv6 is limited per /64 (the block one home
     * or server gets), IPv4-mapped IPv6 counts as the IPv4 address. Same rule as the Node hub.
     */
    public static function rateKey(string $addr): string
    {
        $s = strtolower(trim($addr));
        if (str_starts_with($s, '[')) {
            $end = strpos($s, ']');
            $s = $end === false ? substr($s, 1) : substr($s, 1, $end - 1);
        }
        $s = (string) preg_replace('/%.*$/D', '', $s);
        if (!str_contains($s, ':')) {
            return $s;
        }
        $bin = @inet_pton($s);
        if ($bin === false || strlen($bin) !== 16) {
            return $s;
        }
        if (str_starts_with($bin, str_repeat("\0", 10) . "\xff\xff")) {
            return (string) inet_ntop(substr($bin, 12));
        }
        return bin2hex(substr($bin, 0, 8)) . '::/64';
    }

    /** The account a request is signed in as (session token or edge ticket, signature checked), or null. */
    private function signedInAs(string $authorization): ?string
    {
        $parts = explode('.', (string) preg_replace('/^Bearer /', '', $authorization));
        if (count($parts) !== 2 || strlen($parts[0]) > 4096
            || (!hash_equals($this->hmac('token|' . $parts[0]), $parts[1]) && !hash_equals($this->hmac('edge|' . $parts[0]), $parts[1]))) {
            return null;
        }
        $claims = json_decode((string) base64_decode(strtr($parts[0], '-_', '+/')), true);
        $sub = is_array($claims) ? ($claims['sub'] ?? null) : null;
        return is_string($sub) && strlen($sub) <= 64 ? $sub : null;
    }

    /**
     * Takes one token from each bucket, or none if any is empty (429). A bucket is
     * [key, times]: an address key, `ip+address#n` or `a:account`, and how many times
     * `rate_per_minute` it holds.
     *
     * @param list<array{0: string, 1: float}> $buckets
     */
    private function rateLimit(array $buckets): void
    {
        $t = $this->now();
        $caps = [];
        foreach ($buckets as [$key, $times]) {
            $caps[$key] = (float) $this->cfg['rate_per_minute'] * $times;
        }
        if (function_exists('apcu_fetch') && apcu_enabled()) {
            $taken = [];
            $ok = true;
            foreach ($caps as $key => $cap) {
                $cost = (int) ceil(60_000_000 / $cap); // of a minute, in µs
                if (!self::takeCached("m2p_rate:$key", $cost, $t * 1000)) {
                    $ok = false;
                    break;
                }
                $taken["m2p_rate:$key"] = $cost;
            }
            foreach ($ok ? [] : $taken as $key => $cost) {
                apcu_dec($key, $cost); // all or none
            }
        } else {
            // One conditional UPDATE per bucket: atomic, so parallel requests from one address cannot
            // all read the same bucket and get through together (they did, several times the limit),
            // and the row is locked only for that statement. Reading and writing in a transaction
            // with the row locked made every player behind one address wait for each other's
            // requests in turn: PostgreSQL stopped answering with 200 players on one address.
            $taken = [];
            $ok = true;
            foreach ($caps as $key => $cap) {
                if (!$this->takeToken($key, $cap, $t)) {
                    $ok = false;
                    break;
                }
                $taken[] = $key;
            }
            if (!$ok && $taken) {
                $in = implode(',', array_fill(0, count($taken), '?'));
                $this->db->ephemeralTx(fn () => $this->db->run("UPDATE m2p_rate SET tokens = tokens + 1 WHERE ip IN ($in)", $taken)); // all or none
            }
            if (random_int(0, 199) === 0) {
                // A bucket idle for a minute is full again, the same as no row: keeps the table small.
                $this->db->run('DELETE FROM m2p_rate WHERE at < ?', [$t - 60000]);
            }
        }
        if (!$ok) {
            throw new Fail(429, 'rate_limited');
        }
    }

    /**
     * Takes a token from one bucket in APCu, by compare-and-swap: parallel requests cannot take the
     * same one. What is kept is when the bucket will be full again, at most a minute from now.
     */
    private static function takeCached(string $key, int $cost, int $now): bool
    {
        for ($i = 0; $i < 100; $i++) {
            apcu_add($key, $now, 600);
            $full = apcu_fetch($key);
            if (!is_int($full)) {
                continue; // it expired just now
            }
            $next = min(max($full, $now), $now + 60_000_000) + $cost; // (a clock set back does not block for longer)
            if ($next > $now + 60_000_000) {
                return false;
            }
            if (apcu_cas($key, $full, $next)) {
                return true;
            }
        }
        return false;
    }

    /** Takes a token from one bucket in a single statement (see rateLimit). */
    private function takeToken(string $key, float $cap, int $t): bool
    {
        $d = $this->db->driver;
        [$least, $greatest] = $d === 'sqlite' ? ['MIN', 'MAX'] : ['LEAST', 'GREATEST'];
        [$real, $int] = match ($d) { 'mysql' => ['DOUBLE', 'SIGNED'], 'pgsql' => ['DOUBLE PRECISION', 'BIGINT'], default => ['REAL', 'INTEGER'] };
        // A clock set back (NTP) must not drain the bucket: the time since the last request is never negative.
        // Numbers cast in SQL: PDO binds them as text, and SQLite's MIN() ranks any number below any
        // text, so the cap was ignored and the bucket never emptied.
        $refill = "$least(CAST(? AS $real), tokens + ($greatest(0, CAST(? AS $int) - at) / 60000.0) * CAST(? AS $real))";
        $update = fn () => $this->db->ephemeralTx(fn () => $this->db->run(
            "UPDATE m2p_rate SET tokens = $refill - 1, at = $greatest(at, CAST(? AS $int)) WHERE ip = ? AND $refill >= 1",
            [$cap, $t, $cap, $t, $key, $cap, $t, $cap],
        )->rowCount() === 1);
        if ($update()) {
            return true;
        }
        if ($this->db->one('SELECT 1 FROM m2p_rate WHERE ip = ?', [$key])) {
            return false; // empty
        }
        try {
            $this->db->ephemeralTx(fn () => $this->db->run('INSERT INTO m2p_rate (ip, tokens, at) VALUES (?, ?, ?)', [$key, $cap - 1, $t])); // a full bucket, less this one
            return true;
        } catch (\PDOException $e) {
            if (!Db::isUniqueViolation($e)) {
                throw $e;
            }
            return $update(); // another request made the row first
        }
    }
}
