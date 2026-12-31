<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub\Parts;

use Mesh2Play\Hub\Fail;
use Mesh2Play\Hub\Http;

/** Sessions and edge tickets: who a request comes from. */
trait Sessions
{
    /** @return list<array{0:string,1:string,2:callable}> */
    private function sessionsRoutes(): array
    {
        return [
            ['POST', '/edge/ticket', fn ($c) => $this->edgeTicket($c)],
            ['GET', '/edge/revocations', fn ($c) => $this->revocations($c)],
        ];
    }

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
        $ok = is_string($k) && (isset($a['keys'])
            ? in_array($k, $a['keys'], true) // edge ticket: keys travel inside the ticket
            : (bool) $this->db->one('SELECT 1 FROM m2p_keys WHERE pk = ? AND account = ? AND retired IS NULL', [$k, $a['id']]));
        if (!$ok) {
            throw new Fail(403, 'forbidden');
        }
        return $k;
    }

    /** Short-lived, stateless ticket for edge hubs (signalling only). */
    private function edgeTicket(array $c): array
    {
        $a = $this->authed($c);
        $keys = array_column($this->db->all('SELECT pk FROM m2p_keys WHERE account = ? AND retired IS NULL ORDER BY pk', [$a['id']]), 'pk');
        $exp = intdiv($this->now(), 1000) + (int) $this->cfg['edge_ticket_ttl'];
        $payload = self::b64url(json_encode(['t' => 'edge', 'sub' => $a['id'], 'keys' => $keys, 'iat' => $this->now(), 'exp' => $exp, 'r' => self::rolesOf($a)]));
        return ['ticket' => $payload . '.' . $this->hmac('edge|' . $payload), 'expires' => $exp];
    }

    /** Voids the edge tickets of an account (ban, erasure): edges pull this list. */
    private function revoke(string $account): void
    {
        $this->db->upsert('m2p_revocations', ['account' => $account, 'at' => $this->now()], ['account']);
    }

    /** Anchor hub → edges: accounts whose tickets are void. Authenticated with the shared secret. */
    private function revocations(array $c): array
    {
        if (!preg_match('/^Edge (\d{1,16})\.([0-9a-f]{64})$/D', (string) ($c['headers']['authorization'] ?? ''), $m)
            || abs($this->now() - (int) $m[1]) > 60000 || !hash_equals($this->hmac('revocations|' . $m[1]), $m[2])) {
            throw new Fail(401, 'unauthorized');
        }
        // Older revocations only cover expired tickets; 5 minutes more for an edge whose clock is behind.
        $this->db->run('DELETE FROM m2p_revocations WHERE at < ?', [$this->now() - (int) $this->cfg['edge_ticket_ttl'] * 1000 - 300000]);
        $since = max(0, self::qInt($c['query'], 'since', 0));
        $rows = $this->db->all('SELECT account, at FROM m2p_revocations WHERE at >= ? ORDER BY at LIMIT 100000', [$since]);
        return ['revocations' => array_map(static fn ($r) => ['account' => $r['account'], 'at' => (int) $r['at']], $rows), 'now' => $this->now(), 'status' => $this->status()];
    }

    /** Edge hubs: refresh revocations from the anchor hub at most every `revocation_poll_seconds` (fails open). */
    private function pullRevocations(): void
    {
        $home = rtrim((string) $this->cfg['home_url'], '/');
        if ($home === '') {
            return;
        }
        $last = (int) ($this->db->one("SELECT v FROM m2p_kv WHERE k = 'revocations_at'")['v'] ?? 0);
        // A clock set back (NTP, a machine without a battery-backed clock) must not stop the polls until it catches up.
        $elapsed = $this->now() - $last;
        if ($elapsed >= 0 && $elapsed < (int) $this->cfg['revocation_poll_seconds'] * 1000) {
            return;
        }
        $this->db->upsert('m2p_kv', ['k' => 'revocations_at', 'v' => (string) $this->now()], ['k']);
        // Signed with the anchor hub's time (its clock minus ours, learnt below): it accepts 60 s either
        // way, and an edge whose clock was further off was refused every time and stopped hearing of bans.
        $offset = (int) ($this->db->one("SELECT v FROM m2p_kv WHERE k = 'home_clock_offset'")['v'] ?? 0);
        // From the last answer that arrived, by the anchor hub's own clock: counting from the last
        // attempt lost every ban made during an outage longer than a minute.
        $since = (int) ($this->db->one("SELECT v FROM m2p_kv WHERE k = 'revocations_since'")['v'] ?? 0);
        $ask = function () use ($home, $since, &$offset): array {
            $ts = (string) ($this->now() + $offset);
            return Http::json('GET', $home . '/v1/edge/revocations?since=' . max(0, $since - 60000), ['Authorization: Edge ' . $ts . '.' . $this->hmac('revocations|' . $ts)], '', 2);
        };
        [$status, $data] = $ask();
        if ($status === 401) {
            // Perhaps our clock: read the anchor hub's (public /health) and try once more.
            [$hs, $health] = Http::json('GET', $home . '/v1/health', [], '', 2);
            if ($hs === 200 && is_int($health['time'] ?? null)) {
                $offset = $health['time'] - $this->now();
                if (abs($offset) > 30000) {
                    error_log('mesh2play edge hub: this server\'s clock is ' . intdiv($offset, 1000) . ' s off the anchor hub\'s; using the anchor hub\'s time (set up NTP)');
                }
                $this->db->upsert('m2p_kv', ['k' => 'home_clock_offset', 'v' => (string) $offset], ['k']);
                [$status, $data] = $ask();
            }
        }
        if ($status !== 200 || !is_array($data['revocations'] ?? null)) {
            return; // home unreachable: keep the last list (tickets still expire)
        }
        // An edge hub follows the anchor hub's status.
        $home = $data['status'] ?? null;
        if (is_array($home) && is_int($home['rev'] ?? null) && is_bool($home['maintenance'] ?? null)) {
            $this->statusCache = self::statusOf((string) json_encode($home));
            $this->db->upsert('m2p_kv', ['k' => 'status', 'v' => json_encode($this->statusCache)], ['k']);
            $this->forgetStatus();
        }
        $this->db->tx(function () use ($data) {
            foreach (array_slice($data['revocations'], 0, 100000) as $r) {
                if (is_string($r['account'] ?? null) && strlen($r['account']) <= 36 && is_int($r['at'] ?? null)) {
                    $old = (int) ($this->db->one('SELECT at FROM m2p_revocations WHERE account = ?', [$r['account']])['at'] ?? 0);
                    $this->db->upsert('m2p_revocations', ['account' => $r['account'], 'at' => max($old, $r['at'])], ['account']);
                }
            }
            if (is_int($data['now'] ?? null)) {
                $this->db->upsert('m2p_kv', ['k' => 'revocations_since', 'v' => (string) $data['now']], ['k']);
            }
        });
    }

    /** Session token (anchor hub) or edge ticket (any hub sharing the secret). */
    private function signalAuth(array $c): array
    {
        $token = (string) preg_replace('/^Bearer /', '', (string) ($c['headers']['authorization'] ?? ''));
        $parts = explode('.', $token);
        if (count($parts) === 2 && hash_equals($this->hmac('edge|' . $parts[0]), $parts[1])) {
            $t = json_decode((string) base64_decode(strtr($parts[0], '-_', '+/')), true);
            if (is_array($t) && ($t['t'] ?? '') === 'edge' && is_array($t['keys'] ?? null) && (int) ($t['exp'] ?? 0) * 1000 >= $this->now()) {
                $this->pullRevocations();
                $at = $this->db->one('SELECT at FROM m2p_revocations WHERE account = ?', [(string) $t['sub']])['at'] ?? null;
                if ($at === null || (int) $at < (int) ($t['iat'] ?? 0)) {
                    if (!$this->mayEnter((string) $t['sub'], is_array($t['r'] ?? null) ? array_values(array_filter($t['r'], 'is_string')) : [])) {
                        throw new Fail(503, 'maintenance');
                    }
                    return ['id' => (string) $t['sub'], 'keys' => array_values(array_filter($t['keys'], 'is_string'))];
                }
            }
            throw new Fail(401, 'unauthorized');
        }
        if ($this->cfg['edge_only']) {
            throw new Fail(401, 'unauthorized');
        }
        return $this->authed($c);
    }
}
