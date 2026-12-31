<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub\Parts;

use Mesh2Play\Hub\Fail;

/**
 * Edge hubs (`edges`) ask for all of their players in one request: who is there, the signals that link
 * two players, and those that wait for them. For each player an edge hub shows the pass this hub gave
 * that player (`GET /v1/ice`), so a stolen edge key alone speaks for nobody.
 */
trait Edges
{
    /** What one request may ask for, and how long a pass is good: `EDGE_RULES` in the Node hub. */
    private const EDGE_ENTER = 200;
    private const EDGE_SEND = 100;
    private const EDGE_ROOMS = 100;
    private const EDGE_MESSAGES = 500;
    private const EDGE_PASS_MS = 900_000;

    /** Signals this recent are told again each time: one with a lower id may still be on its way to the database. */
    private const EDGE_AGAIN_MS = 3000;

    /** @return list<array{0:string,1:string,2:callable}> */
    private function edgesRoutes(): array
    {
        return [['POST', '/edge/relay', fn ($c) => $this->edgeRelay($c)]];
    }

    private function isEdge(string $account): bool
    {
        $edges = array_keys($this->edges());
        return $edges && $this->db->one('SELECT 1 FROM m2p_keys WHERE account = ? AND retired IS NULL AND pk IN (' . implode(', ', array_fill(0, count($edges), '?')) . ')', [$account, ...$edges]);
    }

    /** What a player gives its edge hub: "this account is mine", for a while. It opens no session. */
    private function edgePass(array $a): string
    {
        $payload = self::b64url(json_encode(['sub' => $a['id'], 'v' => (int) $a['sv'], 'exp' => $this->now() + self::EDGE_PASS_MS]));
        return $payload . '.' . $this->hmac('pass|' . $payload);
    }

    /** Whose pass it is. A ban, maintenance and the end of its sessions count at once, as on any request. */
    private function passHolder(string $pass): array
    {
        $parts = explode('.', $pass);
        if (count($parts) !== 2 || !hash_equals($this->hmac('pass|' . $parts[0]), $parts[1])) {
            throw new Fail(401, 'unauthorized');
        }
        $claims = (array) json_decode((string) base64_decode(strtr($parts[0], '-_', '+/')), true);
        $a = $this->db->one('SELECT * FROM m2p_accounts WHERE id = ?', [(string) ($claims['sub'] ?? '')]);
        if (!$a || (int) ($claims['exp'] ?? 0) < $this->now() || (int) $a['sv'] !== (int) ($claims['v'] ?? -1)) {
            throw new Fail(401, 'unauthorized');
        }
        $this->notBanned($a);
        $this->gate($a);
        return $a;
    }

    /** A signal's id, or 0. */
    private static function edgeId(mixed $v): int
    {
        if (self::int($v) < 0) {
            throw new Fail(400, 'bad_request');
        }
        return $v;
    }

    /** @return list<\stdClass> */
    private static function edgeList(\stdClass $b, string $name, int $max): array
    {
        $list = property_exists($b, $name) ? $b->$name : [];
        if (!is_array($list) || count($list) > $max) {
            throw new Fail(400, 'bad_request');
        }
        foreach ($list as $x) {
            if (!$x instanceof \stdClass) {
                throw new Fail(400, 'bad_request');
            }
        }
        return $list;
    }

    private function edgeRelay(array $c): array
    {
        $me = $this->authed($c);
        if (!$this->isEdge($me['id'])) {
            throw new Fail(403, 'forbidden');
        }
        $b = $this->json($c, 512 * 1024);
        // `run` is this edge hub's own, new each time it starts: whoever has its key and not that gets no signal of its players.
        $run = self::match('/^[0-9a-f]{32}$/D', $b->run ?? null);
        $after = self::edgeId($b->after ?? null);
        $wait = property_exists($b, 'wait') ? self::int($b->wait) : 0;
        if ($wait < 0 || $wait > 60) {
            throw new Fail(400, 'bad_request');
        }
        // All of it is checked before any of it is done, as in the Node hub.
        $enter = array_map(static fn ($x) => [
            self::str($x->pass ?? null, 1024), self::match(self::HEX64, $x->peer ?? null), self::match(self::ROOM, $x->room ?? null), self::match(self::TAB, $x->tab ?? null),
            self::match(self::INFO, $x->info ?? null), property_exists($x, 'after') ? self::edgeId($x->after) : null,
        ], self::edgeList($b, 'enter', self::EDGE_ENTER));
        $leave = array_map(static fn ($x) => [self::match(self::ROOM, $x->room ?? null), self::match(self::HEX64, $x->peer ?? null)], self::edgeList($b, 'leave', self::EDGE_ENTER));
        $send = array_map(static fn ($x) => [
            self::str($x->pass ?? null, 1024), self::match(self::ROOM, $x->room ?? null), self::match(self::HEX64, $x->from ?? null), self::match(self::HEX64, $x->to ?? null), self::str($x->data ?? null, 16384),
        ], self::edgeList($b, 'send', self::EDGE_SEND));
        $rooms = property_exists($b, 'rooms') ? $b->rooms : [];
        if (!is_array($rooms) || count($rooms) > self::EDGE_ROOMS) {
            throw new Fail(400, 'bad_request');
        }
        $rooms = array_map(static fn ($r) => self::match(self::ROOM, $r), $rooms);

        $holders = [];
        $holder = function (string $pass) use (&$holders): array {
            return $holders[$pass] ??= $this->passHolder($pass);
        };
        // One player's part: what goes wrong with it is told of it alone.
        $each = static function (callable $fn): array {
            try {
                return $fn();
            } catch (Fail $f) {
                return ['error' => $f->codeName, 'status' => $f->status];
            }
        };
        if ($leave) {
            $this->db->ephemeralTx(function () use ($leave, $run) {
                foreach ($leave as [$room, $peer]) {
                    $this->db->run('DELETE FROM m2p_presence WHERE room = ? AND peer = ? AND edge = ?', [$room, $peer, $run]);
                }
            });
        }
        if ($enter && random_int(0, 9) === 0) {
            $this->db->ephemeralTx(fn () => $this->db->run('DELETE FROM m2p_presence WHERE expires < ?', [$this->now()]));
        }
        $entered = array_map(fn ($x) => $each(function () use ($x, $holder, $run) {
            [$pass, $peer, $room, $tab, $info, $since] = $x;
            $a = $holder($pass);
            $this->ownsKey($a, $peer);
            $this->takeSeat($a['id'], $peer, $tab);
            $this->present($room, $peer, $this->now(), $info, $run);
            return ['mail' => $this->latestMail($a['id'])] + ($since === null ? [] : ['messages' => $this->signalsFor([$room], $peer, $since)]);
        }), $enter);
        $sent = array_map(fn ($x) => $each(function () use ($x, $holder) {
            [$pass, $room, $from, $to, $data] = $x;
            $a = $holder($pass);
            $this->ownsKey($a, $from);
            return ['id' => $this->deliver($a['id'], $room, $from, $to, $data)];
        }), $send);
        [$messages, $held] = $this->heldFor($wait, fn () => array_map(
            static fn ($r) => ['id' => (int) $r['id'], 'room' => $r['room'], 'to' => $r['to_peer'], 'from' => $r['from_peer'], 'data' => $r['data'], 'at' => (int) $r['at']],
            $this->db->all(
                'SELECT s.id, s.room, s.to_peer, s.from_peer, s.data, s.at FROM m2p_presence p JOIN m2p_signals s ON s.room = p.room AND s.to_peer = p.peer WHERE p.edge = ? AND p.expires >= ? AND s.id > ? AND s.at > ? ORDER BY s.id LIMIT ' . self::EDGE_MESSAGES,
                [$run, $this->now(), $after, $this->now() - 120000],
            ),
        ));
        // Up to which none can still be missing. (Cut by the limit: the rest comes next, so up to the last one.)
        $cursor = $after;
        foreach ($messages as $m) {
            if (count($messages) === self::EDGE_MESSAGES || $m['at'] < $this->now() - self::EDGE_AGAIN_MS) {
                $cursor = $m['id'];
            }
        }
        return [
            'entered' => $entered, 'sent' => $sent, 'rooms' => array_map(fn ($r) => $this->whoIsIn($r, 51), $rooms),
            'messages' => array_map(static fn ($m) => array_diff_key($m, ['at' => 0]), $messages), 'cursor' => $cursor,
        ] + ($held ? ['longPoll' => true] : []) + ['st' => (int) $this->status()['rev']];
    }
}
