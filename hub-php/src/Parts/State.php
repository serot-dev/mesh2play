<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub\Parts;

/** What every part asks: the time, ids, the hub's key, who is banned, and flags for the staff. */
trait State
{
    private const HEX64 = '/^[0-9a-f]{64}$/D';

    /** Flags kept for the admin (newest); same number as the Node hub. */
    private const MAX_FLAGS = 10000;

    /** The hub's Ed25519 key pair (sodium), made once per request from the secret. */
    private ?string $hubKeyPair = null;

    /** The client address of the request being handled. */
    private string $ip = '';

    private function now(): int
    {
        return (int) floor(microtime(true) * 1000);
    }

    private function hmac(string $msg): string
    {
        return hash_hmac('sha256', $msg, (string) $this->cfg['secret']);
    }

    private static function b64url(string $s): string
    {
        return rtrim(strtr(base64_encode($s), '+/', '-_'), '=');
    }

    private function uuid(): string
    {
        $b = random_bytes(16);
        $b[6] = chr((ord($b[6]) & 0x0f) | 0x40);
        $b[8] = chr((ord($b[8]) & 0x3f) | 0x80);
        return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($b), 4));
    }

    private function flag(string $account, string $kind, string $detail): void
    {
        $this->db->run('INSERT INTO m2p_flags (account, kind, detail, at) VALUES (?, ?, ?, ?)', [$account, $kind, mb_substr($detail, 0, 500), $this->now()]);
        if (random_int(0, 99) === 0) {
            // Keep the newest flags only (same number as the Node hub).
            $max = (int) ($this->db->one('SELECT MAX(id) AS m FROM m2p_flags')['m'] ?? 0);
            $this->db->run('DELETE FROM m2p_flags WHERE id <= ?', [$max - self::MAX_FLAGS]);
        }
    }

    private function view(array $a): array
    {
        $keys = array_column($this->db->all('SELECT pk FROM m2p_keys WHERE account = ? AND retired IS NULL ORDER BY pk', [$a['id']]), 'pk');
        $roles = self::rolesOf($a);
        sort($roles, SORT_STRING);
        return ['id' => $a['id'], 'email' => $a['email'], 'keys' => $keys, 'banned' => $this->isBanned($a), 'roles' => $roles, 'guest' => (bool) (int) ($a['guest'] ?? 0), 'hasPassword' => ($a['hash'] ?? null) !== null];
    }

    /**
     * Whether a list of names, or prefixes ending in `*`, has this one.
     * @param list<string> $list
     */
    public static function listed(array $list, string $name): bool
    {
        foreach ($list as $p) {
            if (str_ends_with($p, '*') ? str_starts_with($name, substr($p, 0, -1)) : $name === $p) {
                return true;
            }
        }
        return false;
    }

    /** @return list<string> */
    private static function rolesOf(array $a): array
    {
        return ($a['roles'] ?? '') === '' ? [] : explode(',', (string) $a['roles']);
    }

    /** Banned now? A temporary ban that ran out is lifted here (as in the Node hub). */
    private function isBanned(array &$a): bool
    {
        if ((int) $a['banned'] && (int) ($a['banned_until'] ?? 0) > 0 && (int) $a['banned_until'] <= $this->now()) {
            $this->db->run('UPDATE m2p_accounts SET banned = 0, banned_until = 0 WHERE id = ?', [$a['id']]);
            $a['banned'] = 0;
            $a['banned_until'] = 0;
        }
        return (bool) (int) $a['banned'];
    }

    /** A row with `banned` and `banned_until`: banned now? (read only; the lift happens on sign-in). */
    private function bannedRow(array $r): bool
    {
        return (int) $r['banned'] && ((int) ($r['banned_until'] ?? 0) === 0 || (int) $r['banned_until'] > $this->now());
    }

    /** The hub's Ed25519 key, made from its secret (edge hubs share it), as in the Node hub: seats and kicks are signed with it. */
    private function hubKeyPair(): string
    {
        return $this->hubKeyPair ??= sodium_crypto_sign_seed_keypair(hash_hmac('sha256', 'ed25519|hub-key', (string) $this->cfg['secret'], true));
    }
}
