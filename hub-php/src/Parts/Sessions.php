<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub\Parts;

use Mesh2Play\Hub\Fail;

/** Sessions: who a request comes from. */
trait Sessions
{
    private function notBanned(array &$a): void
    {
        if ($this->isBanned($a)) {
            throw new Fail(403, 'banned', ['account' => $a['id']]);
        }
    }

    private function issue(array $a): string
    {
        $payload = self::b64url(json_encode(['sub' => $a['id'], 'v' => (int) $a['sv'], 'exp' => intdiv($this->now(), 1000) + (int) $this->cfg['session_ttl']]));
        return $payload . '.' . $this->hmac('token|' . $payload);
    }

    private function authed(array $c): array
    {
        $token = preg_replace('/^Bearer /', '', (string) ($c['headers']['authorization'] ?? ''));
        $parts = explode('.', (string) $token);
        if (count($parts) !== 2 || !hash_equals($this->hmac('token|' . $parts[0]), $parts[1])) {
            throw new Fail(401, 'unauthorized');
        }
        $claims = json_decode((string) base64_decode(strtr($parts[0], '-_', '+/')), true);
        $a = is_array($claims) ? $this->db->one('SELECT * FROM m2p_accounts WHERE id = ?', [(string) ($claims['sub'] ?? '')]) : null;
        if (!$a || (int) ($claims['exp'] ?? 0) * 1000 < $this->now()) {
            throw new Fail(401, 'unauthorized');
        }
        $this->notBanned($a); // (a ban ends its sessions: it is told why, not only that this one is over)
        if ((int) $a['sv'] !== (int) ($claims['v'] ?? -1)) {
            throw new Fail(401, 'unauthorized');
        }
        if ((int) ($a['guest'] ?? 0)) {
            // A guest unused for too long is gone, whatever its token says.
            if ((int) $a['seen'] + $this->guestTtl() < $this->now()) {
                $this->dropGuest($a['id']);
                throw new Fail(401, 'unauthorized');
            }
            if ($this->now() - (int) $a['seen'] > 60000) { // one write a minute at most
                $this->db->run('UPDATE m2p_accounts SET seen = ? WHERE id = ?', [$this->now(), $a['id']]);
            }
        }
        $this->gate($a);
        return $a;
    }

    /** Signed in with a full account: what keeps progress on the hub is not for guests (403 `guest`). */
    private function member(array $c): array
    {
        $a = $this->authed($c);
        if ((int) ($a['guest'] ?? 0)) {
            throw new Fail(403, 'guest');
        }
        return $a;
    }

    private function ownsKey(array $a, mixed $k): string
    {
        if (!is_string($k) || !$this->db->one('SELECT 1 FROM m2p_keys WHERE pk = ? AND account = ? AND retired IS NULL', [$k, $a['id']])) {
            throw new Fail(403, 'forbidden');
        }
        return $k;
    }
}
