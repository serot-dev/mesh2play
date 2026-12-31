<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub\Parts;

use Mesh2Play\Hub;
use Mesh2Play\Hub\Canonical;
use Mesh2Play\Hub\Fail;
use Mesh2Play\Hub\Witness;

/** Signalling: who is in a room, the messages that link two players, witnesses, and the worlds they are in. */
trait Signalling
{
    /** More accounts than this that signalled the same attacked hosts: it points to nobody. */
    private const ATTACK_SUSPECTS = 5;

    private const ROOM = '/^[\w.:-]{1,64}$/D';

    /** A player's short note about its device and connections (`describeConnections` in @mesh2play/weave). */
    private const INFO = '/^[\w=;.,-]{0,120}$/D';

    private const TAB = '/^[\w-]{1,64}$/D';

    /** @return list<array{0:string,1:string,2:callable}> */
    private function signallingRoutes(): array
    {
        return [
            ['POST', '/signal/announce', fn ($c) => $this->announce($c)],
            ['POST', '/signal/leave', fn ($c) => $this->leaveRoom($c)],
            ['POST', '/signal/witness', fn ($c) => $this->drawWitnesses($c)],
            ['POST', '/signal/send', fn ($c) => $this->signalSend($c)],
            ['POST', '/signal/attacked', fn ($c) => $this->signalAttacked($c)],
            ['GET', '/signal/poll', fn ($c) => $this->poll($c)],
            ['GET', '/worlds', fn () => $this->worlds()],
        ];
    }

    private function announce(array $c): array
    {
        $a = $this->authed($c);
        $b = $this->json($c);
        $room = self::match(self::ROOM, $b->room ?? null);
        $peer = $this->ownsKey($a, self::match(self::HEX64, $b->peer ?? null));
        $this->takeSeat($a['id'], $peer, property_exists($b, 'tab') ? self::match(self::TAB, $b->tab) : 'main');
        $t = $this->now();
        // Expired presence is skipped by every read; deleting it on each announce made every worker
        // delete (and lock) the same rows at once: PostgreSQL stopped answering at 200 players.
        if (random_int(0, 49) === 0) {
            $this->db->ephemeralTx(fn () => $this->db->run('DELETE FROM m2p_presence WHERE expires < ?', [$t]));
        }
        $this->present($room, $peer, $t, property_exists($b, 'info') ? self::match(self::INFO, $b->info) : '');
        if (isset($this->edges()[$peer])) {
            $this->edgeSeen($peer);
        }
        return $this->whoIsIn($room, 50, $peer);
    }

    /**
     * Who is in a room (`$but`: not this one), most recently active first (they poll often, so they
     * answer a newcomer fast), as in the Node hub, with the public part of each one's note (device,
     * network, place on the Netmap): a player chooses its neighbours before linking. The rest of the
     * note stays for staff. And how many are in it: in a big room only a few greet (`HubSignaler`).
     */
    private function whoIsIn(string $room, int $most, string $but = ''): array
    {
        $t = $this->now();
        // (Both DESC: the index is read from its end, and only this many; with `peer ASC` MariaDB sorted the whole room each time.)
        $rows = $this->db->all("SELECT peer, info FROM m2p_presence WHERE room = ? AND peer <> ? AND expires >= ? ORDER BY expires DESC, peer DESC LIMIT $most", [$room, $but, $t]);
        // Counted only when the list is full; otherwise it is the list (and this one).
        $n = count($rows) < $most ? count($rows) + ($but === '' ? 0 : 1) : (int) ($this->db->one('SELECT COUNT(*) AS n FROM m2p_presence WHERE room = ? AND expires >= ?', [$room, $t])['n'] ?? 0);
        return ['peers' => array_column($rows, 'peer'), 'notes' => array_map(fn ($r) => self::publicNote((string) ($r['info'] ?? '')), $rows), 'n' => $n];
    }

    /** The part of a presence note other players see: device (`d`), network (`m`, `v`), place on the Netmap (`g`). */
    private static function publicNote(string $info): string
    {
        return implode(';', array_values(array_filter(explode(';', $info), fn ($kv) => in_array(explode('=', $kv)[0], ['d', 'm', 'v', 'g'], true))));
    }

    /**
     * Leaving a room: the place is free at once, instead of after 60 s without polling. Only the key's
     * own account can take it out; leaving a room it is not in is fine.
     */
    private function leaveRoom(array $c): array
    {
        $a = $this->authed($c);
        $b = $this->json($c);
        $room = self::match(self::ROOM, $b->room ?? null);
        $peer = $this->ownsKey($a, self::match(self::HEX64, $b->peer ?? null));
        $this->db->ephemeralTx(fn () => $this->db->run('DELETE FROM m2p_presence WHERE room = ? AND peer = ?', [$room, $peer]));
        return [];
    }

    /** How many players a room holds at most: the longest `room_limits` prefix, else `max_room_peers`. */
    private function roomLimit(string $room): int
    {
        $max = (int) ($this->cfg['max_room_peers'] ?? 64);
        $limits = (array) ($this->cfg['room_limits'] ?? []) + ['m:' => Hub\Rooms::WORLD_PLAYERS, 'w:' => Hub\Rooms::WORLD_PLAYERS, 'r:' => max($max, Hub\Rooms::mostSeats($this->cfg['room_types']))];
        $limit = null;
        $longest = -1;
        foreach ($limits as $prefix => $n) {
            $prefix = (string) $prefix;
            if (strlen($prefix) > $longest && str_starts_with($room, $prefix)) {
                $limit = (int) $n;
                $longest = strlen($prefix);
            }
        }
        return max(1, $limit ?? $max);
    }

    /**
     * Puts `peer` in `room` (or keeps it there) for 60 s. A player not in the room yet comes in only
     * while there is a place. Requests run at the same time on several workers, so a newcomer is
     * written first and counted after: if the room turns out to be over its limit (others came in at
     * the same instant), the newcomer leaves again with `room_full`. The room never holds more; at
     * worst two players arriving together both have to try again. `$run`: through which edge hub
     * (`Edges`), if any.
     */
    private function present(string $room, string $peer, int $t, string $info = '', string $run = ''): void
    {
        $count = fn () => (int) $this->db->one('SELECT COUNT(*) AS n FROM m2p_presence WHERE room = ? AND expires >= ?', [$room, $t])['n'];
        $already = (bool) $this->db->one('SELECT 1 FROM m2p_presence WHERE room = ? AND peer = ? AND expires >= ?', [$room, $peer, $t]);
        $limit = $this->roomLimit($room);
        if (!$already && $count() >= $limit) {
            throw new Fail(409, 'room_full');
        }
        $this->db->ephemeralTx(fn () => $this->db->upsert('m2p_presence', ['room' => $room, 'peer' => $peer, 'expires' => $t + 60000, 'info' => $info, 'edge' => $run], ['room', 'peer']));
        if (!$already && $count() > $limit) {
            $this->db->ephemeralTx(fn () => $this->db->run('DELETE FROM m2p_presence WHERE room = ? AND peer = ?', [$room, $peer]));
            throw new Fail(409, 'room_full');
        }
    }

    /** The tab a room is asked from (none: an older client). */
    private static function tabOf(\stdClass $b): ?string
    {
        return property_exists($b, 'tab') ? self::match(self::TAB, $b->tab) : null;
    }

    /**
     * A seat for one tab of one device: refused past max_devices devices or max_tabs_per_device
     * tabs on a device. Seats last 60 s and polls renew them. Same rules as the Node hub.
     */
    private function takeSeat(string $account, string $peer, string $tab): void
    {
        $this->db->ephemeralTx(function () use ($account, $peer, $tab) {
            $this->db->lockRows('m2p_accounts', 'id', [$account]); // two tabs at once must not both fit
            $t = $this->now();
            $this->db->run('DELETE FROM m2p_seats WHERE account = ? AND expires < ?', [$account, $t]);
            if (!$this->db->one('SELECT 1 FROM m2p_seats WHERE account = ? AND peer = ? AND tab = ?', [$account, $peer, $tab])) {
                $maxDevices = (int) $this->cfg['max_devices'];
                $maxTabs = (int) $this->cfg['max_tabs_per_device'];
                $tabs = (int) $this->db->one('SELECT COUNT(*) AS n FROM m2p_seats WHERE account = ? AND peer = ?', [$account, $peer])['n'];
                if ($tabs === 0 && $maxDevices > 0 && (int) $this->db->one('SELECT COUNT(DISTINCT peer) AS n FROM m2p_seats WHERE account = ?', [$account])['n'] >= $maxDevices) {
                    throw new Fail(409, 'device_limit');
                }
                if ($tabs > 0 && $maxTabs > 0 && $tabs >= $maxTabs) {
                    throw new Fail(409, 'tab_limit');
                }
            }
            $this->db->upsert('m2p_seats', ['account' => $account, 'peer' => $peer, 'tab' => $tab, 'expires' => $t + 60000], ['account', 'peer', 'tab']);
        });
    }

    private function signalSend(array $c): array
    {
        $a = $this->authed($c);
        $b = $this->json($c);
        $room = self::match(self::ROOM, $b->room ?? null);
        $from = $this->ownsKey($a, self::match(self::HEX64, $b->from ?? null));
        $to = self::match(self::HEX64, $b->to ?? null);
        return ['id' => $this->deliver($a['id'], $room, $from, $to, self::str($b->data ?? null, 16384))];
    }

    /** A signal from one player of a room to another, by `$account`. */
    private function deliver(string $account, string $room, string $from, string $to, string $data): int
    {
        $t = $this->now();
        // Old signals are skipped by every read (`at >`): cleaned now and then, not on each of the
        // dozens of signals a WebRTC handshake sends (see announce).
        $id = $this->db->ephemeralTx(function () use ($room, $to, $from, $data, $t, $account) {
            // The recipient's presence row is locked until this signal is committed, so signals to one
            // player are committed in the order of their ids. Without it, two sent at once could
            // commit out of order (MySQL, PostgreSQL): a poll in between saw the later one, moved its
            // cursor past the earlier one, and that signal was never delivered: a lost ICE candidate,
            // and two players who never connected.
            $lock = $this->db->driver === 'sqlite' ? '' : ' FOR UPDATE';
            if (!$this->db->one('SELECT 1 FROM m2p_presence WHERE room = ? AND peer = ? AND expires >= ?' . $lock, [$room, $to, $t])) {
                throw new Fail(404, 'not_found');
            }
            // Only from inside the room, as in the Node hub: anyone could fill a player's queue from
            // outside with signals that buried the real ones.
            if (!$this->db->one('SELECT 1 FROM m2p_presence WHERE room = ? AND peer = ? AND expires >= ?', [$room, $from, $t])) {
                throw new Fail(403, 'forbidden');
            }
            if (random_int(0, 49) === 0) {
                $this->db->run('DELETE FROM m2p_signals WHERE at < ?', [$t - 120000]);
            }
            $this->db->run('INSERT INTO m2p_signals (room, to_peer, from_peer, data, at) VALUES (?, ?, ?, ?, ?)', [$room, $to, $from, $data, $t]);
            $id = (int) $this->db->pdo->lastInsertId();
            // Who signalled whom, kept 10 min (no addresses): see signalAttacked.
            $this->db->upsert('m2p_contacts', ['peer' => $to, 'account' => $account, 'at' => $t], ['peer', 'account']);
            return $id;
        });
        if (random_int(0, 99) === 0) {
            $this->db->run('DELETE FROM m2p_contacts WHERE at < ?', [$t - 600000]); // otherwise only reports would clean it
        }
        return $id;
    }

    /**
     * A host under a flood reports it. Three attacked hosts, reported by three different accounts
     * with standing, all signalled by the same account within 10 minutes flag that account for
     * the operator. The caller learns nothing back. Same rule as the Node hub.
     */
    private function signalAttacked(array $c): array
    {
        $a = $this->authed($c);
        $b = $this->json($c);
        $peer = $this->ownsKey($a, self::match(self::HEX64, $b->peer ?? null));
        $standing = false;
        foreach ($a['keys'] ?? array_column($this->db->all('SELECT pk FROM m2p_keys WHERE account = ? AND retired IS NULL', [$a['id']]), 'pk') as $k) {
            $standing = $standing || $this->eligibleKey($k);
        }
        if (!$standing) {
            return ['recorded' => false]; // fresh accounts could frame others
        }
        $t = $this->now();
        $since = $t - 600000;
        $this->db->run('DELETE FROM m2p_attacked WHERE at < ?', [$since]);
        $this->db->run('DELETE FROM m2p_contacts WHERE at < ?', [$since]);
        $fresh = !$this->db->one('SELECT 1 FROM m2p_attacked WHERE peer = ?', [$peer]);
        $this->db->upsert('m2p_attacked', ['peer' => $peer, 'account' => $a['id'], 'at' => $t], ['peer']);
        if ($fresh) {
            $rows = $this->db->all('SELECT account FROM m2p_contacts WHERE peer = ? AND account <> ?', [$peer, $a['id']]);
            $all = [];
            foreach (array_column($rows, 'account') as $acc) {
                $n = (int) $this->db->one('SELECT COUNT(DISTINCT x.account) AS n FROM m2p_attacked x JOIN m2p_contacts c ON c.peer = x.peer WHERE c.account = ? AND x.account <> ?', [$acc, $acc])['n'];
                if ($n >= 3) {
                    $all[$acc] = $n;
                }
            }
            // When many did (a provider's network down, a popular room), it points to nobody.
            if (count($all) <= self::ATTACK_SUSPECTS) {
                foreach ($all as $acc => $n) {
                    if ($n === 3) {
                        $this->flag((string) $acc, 'ddos_suspect', 'signalled 3 hosts reported as attacked within 10 min; accounts that did: ' . count($all));
                    }
                }
            }
        }
        return ['recorded' => true];
    }

    private function poll(array $c): array
    {
        $a = $this->authed($c);
        $q = $c['query'];
        $room = self::match(self::ROOM, $q['room'] ?? null);
        $peer = $this->ownsKey($a, $q['peer'] ?? null);
        $after = max(0, self::qInt($q, 'after', 0));
        $tab = array_key_exists('tab', $q) ? self::match(self::TAB, $q['tab']) : 'main';
        $info = array_key_exists('info', $q) ? self::match(self::INFO, $q['info']) : '';
        // Polling keeps the seat too; one that lapsed (a sleeping tab) is taken again, within the limits.
        if (!$this->db->one('SELECT 1 FROM m2p_seats WHERE account = ? AND peer = ? AND tab = ? AND expires >= ?', [$a['id'], $peer, $tab, $this->now() + 30000])) {
            $this->takeSeat($a['id'], $peer, $tab);
        }
        // With `also`: another room this player is already in (a joinWorld player's mesh and scene),
        // polled in the same request. One it is not in is left out (announcing there comes first).
        $t = $this->now();
        $also = null;
        if (array_key_exists('also', $q)) {
            $x = self::match(self::ROOM, $q['also']);
            if ($x !== $room && $this->db->one('SELECT 1 FROM m2p_presence WHERE room = ? AND peer = ? AND expires >= ?', [$x, $peer, $t])) {
                $also = $x;
            }
        }
        // Polling keeps a player present: without it, an idle player vanished from the room after
        // 60 s and nobody could connect to it any more. Refreshed at most every 30 s (cheap on SQLite).
        foreach ($also === null ? [$room] : [$room, $also] as $r) {
            // (And one that polls by itself is no longer in through an edge hub.)
            if (!$this->db->one("SELECT 1 FROM m2p_presence WHERE room = ? AND peer = ? AND expires >= ? AND edge = ''", [$r, $peer, $t + 30000])) {
                $this->present($r, $peer, $t, $info); // the note goes with the presence: at most every 30 s
            }
        }
        [$rows, $held] = $this->heldFor(self::qInt($q, 'wait', 0), fn () => $this->signalsFor($also === null ? [$room] : [$room, $also], $peer, $after));
        $messages = $also === null ? array_map(static fn ($r) => array_diff_key($r, ['room' => 0]), $rows) : $rows;
        $out = ['messages' => $messages, 'cursor' => $rows ? end($rows)['id'] : $after];
        if ($held) {
            $out += ['longPoll' => true];
        }
        if ($also !== null) {
            $out += ['also' => true];
        }
        // With `mail=1`: the newest message waiting for this player (to it, its guild, its party). The
        // chat fetches its messages only when this grows, so a closed chat costs no requests.
        if (($q['mail'] ?? '') === '1') {
            $out['mail'] = $this->latestMail($a['id']);
        }
        $out['st'] = (int) $this->status()['rev'];
        return $out;
    }

    /** @return list<array{id: int, room: string, from: string, data: string}> the signals that wait for a player past an id. */
    private function signalsFor(array $rooms, string $peer, int $after): array
    {
        $in = implode(', ', array_fill(0, count($rooms), '?'));
        $rows = $this->db->all("SELECT id, room, from_peer, data FROM m2p_signals WHERE room IN ($in) AND to_peer = ? AND id > ? AND at > ? ORDER BY id LIMIT 200", [...$rooms, $peer, $after, $this->now() - 120000]);
        return array_map(static fn ($r) => ['id' => (int) $r['id'], 'room' => $r['room'], 'from' => $r['from_peer'], 'data' => $r['data']], $rows);
    }

    /**
     * What `$read` finds, waiting up to `$seconds` for something, and whether it could wait.
     *
     * Long-poll (opt-in: it keeps a PHP worker busy, so only where workers are plentiful). At most
     * `signal_wait_slots` polls wait at once: 300 players waiting on 4 workers left none for
     * anything else, and the whole hub (logins, saves, /health) stopped answering. A poll without
     * a slot answers at once, without `longPoll`, and the client polls at its normal pace.
     *
     * @return array{0: list<array<string, mixed>>, 1: bool}
     */
    private function heldFor(int $seconds, callable $read): array
    {
        $wait = min((int) $this->cfg['signal_wait_max'], max(0, $seconds));
        $slot = $wait > 0 ? $this->waitSlot() : null;
        $until = microtime(true) + ($slot === null ? 0 : $wait);
        while (true) {
            $rows = $read();
            if ($rows || microtime(true) >= $until) {
                break;
            }
            usleep(250000);
            if (connection_aborted()) {
                break;
            }
        }
        if ($slot !== null) {
            flock($slot, LOCK_UN);
            fclose($slot);
        }
        return [$rows, $slot !== null];
    }

    /**
     * One of `signal_wait_slots` lock files in `data_dir`, held while a poll waits (released by the
     * OS if the worker dies), or null when every slot is taken.
     *
     * @return resource|null
     */
    private function waitSlot()
    {
        $n = max(0, (int) $this->cfg['signal_wait_slots']);
        $start = random_int(0, max(0, $n - 1));
        for ($i = 0; $i < $n; $i++) {
            $f = @fopen(rtrim((string) $this->cfg['data_dir'], '/') . '/m2p-wait-' . (($start + $i) % $n) . '.lock', 'c');
            if ($f !== false && flock($f, LOCK_EX | LOCK_NB)) {
                return $f;
            }
            if ($f !== false) {
                fclose($f);
            }
        }
        return null;
    }

    /**
     * Witnesses for a shared thing: the computers present in the room whose keys come next after a
     * point nobody knows beforehand, which goes by the account that asks and the time.
     */
    private function drawWitnesses(array $c): array
    {
        $a = $this->authed($c);
        $b = $this->json($c);
        $room = self::match(self::ROOM, $b->room ?? null);
        $thing = self::match(Witness::THING, $b->thing ?? null);
        $period = intdiv($this->now(), Witness::EVERY_MS);
        $players = (int) ($this->cfg['witnessed_value_per_hour'] ?? 0) > 0;
        $edges = array_keys($this->edges());
        if (!$players && !$edges) {
            throw new Fail(404, 'not_found'); // it takes none
        }
        $by = [];
        $point = $this->hmac("witness|{$a['id']}|$period");
        $mine = $a['keys'] ?? array_column($this->db->all('SELECT pk FROM m2p_keys WHERE account = ? AND retired IS NULL', [$a['id']]), 'pk');
        // (Past that point, then from the first: the keys make a ring. Edge hubs go first: the owner's own machines.)
        $marks = implode(', ', array_fill(0, count($edges), '?'));
        $from = [...($edges ? [["peer IN ($marks)", $edges]] : []), ...($players ? [["(info = 'd=p' OR info LIKE 'd=p;%')", []]] : [])];
        foreach ($from as [$who, $args]) {
            foreach (['peer >= ?', 'peer < ?'] as $side) {
                if (count($by) < Witness::EACH) {
                    $rows = $this->db->all("SELECT peer FROM m2p_presence WHERE room = ? AND expires >= ? AND $side AND $who ORDER BY peer LIMIT 16", [$room, $this->now(), $point, ...$args]);
                    array_push($by, ...array_diff(array_column($rows, 'peer'), $mine, $by));
                }
            }
        }
        $d = (object) ['thing' => $thing, 'by' => array_slice($by, 0, Witness::EACH), 'at' => $period * Witness::EVERY_MS, 'until' => ($period + 2) * Witness::EVERY_MS];
        return (array) $d + ['sig' => bin2hex(sodium_crypto_sign_detached(Canonical::encode(Witness::signed($d)), sodium_crypto_sign_secretkey($this->hubKeyPair())))];
    }

    /**
     * The world a room is in: `<world>:…`, or, for `joinWorld`'s rooms, `m:<world>:<app>` and
     * `w:<world>:<app>`; none for a game with no world (`m:<app>`) or a room with seats (`r:…`).
     */
    private static function worldOf(string $room): ?string
    {
        $parts = explode(':', $room);
        if ($parts[0] === 'm' || $parts[0] === 'w') {
            return count($parts) >= 3 ? $parts[1] : null;
        }
        return $parts[0] === 'r' ? null : $parts[0];
    }

    /** Configured worlds with players online on this hub (server picker). */
    private function worlds(): array
    {
        $out = [];
        $t = $this->now();
        $worlds = (array) $this->cfg['worlds'];
        if (!$worlds) {
            // No configured worlds: report every room prefix in use.
            $ids = [];
            foreach ($this->db->all('SELECT DISTINCT room FROM m2p_presence WHERE expires >= ?', [$t]) as $r) {
                $id = self::worldOf((string) $r['room']);
                if ($id !== null) {
                    $ids[$id] = true;
                }
            }
            ksort($ids, SORT_STRING);
            $worlds = array_map(static fn ($id) => ['id' => (string) $id, 'name' => (string) $id], array_keys($ids));
        }
        foreach ($worlds as $w) {
            $id = (string) ($w['id'] ?? '');
            // Its rooms: `<world>:…`, and `joinWorld`'s mesh and open world, `m:<world>:…` and `w:<world>:…`.
            $like = strtr($id, ['!' => '!!', '%' => '!%', '_' => '!_']) . ':%';
            $online = (int) $this->db->one("SELECT COUNT(DISTINCT peer) AS n FROM m2p_presence WHERE (room = ? OR room LIKE ? ESCAPE '!' OR room LIKE ? ESCAPE '!' OR room LIKE ? ESCAPE '!') AND expires >= ?", [$id, $like, 'm:' . $like, 'w:' . $like, $t])['n'];
            $view = ['id' => $id, 'name' => (string) ($w['name'] ?? $id)];
            if (isset($w['region'])) {
                $view['region'] = (string) $w['region'];
            }
            if (isset($w['capacity'])) {
                $view['capacity'] = (int) $w['capacity'];
            }
            $out[] = $view + ['online' => $online, 'full' => isset($w['capacity']) && $online >= (int) $w['capacity']];
        }
        return ['worlds' => $out];
    }
}
