<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub;

/**
 * Rooms with seats signed by the hub: a type set by the game owner (`room_types`), a visibility,
 * an owner and settings. Seats are handed out one at a time (the room row is locked) and signed
 * with the hub's Ed25519 key, so players accept only whoever brings a valid one. Same rules as
 * `RoomBook` in @mesh2play/hub (rooms.ts), checked by the conformance suite.
 */
final class Rooms
{
    public const TYPE = '/^[a-z][a-z0-9_-]{0,31}$/D';
    public const ACCOUNT = '/^[\w-]{1,36}$/D';
    public const VISIBILITIES = ['public', 'private', 'friends', 'guild', 'invite'];
    public const MAX_PLAYERS = 10000;
    public const MAX_SETTINGS_BYTES = 4096;
    public const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    public const SEAT_MS = 600000;
    public const AWAY_MS = 30000;
    public const WAIT_MS = 20000;
    public const LINK_DEFAULT_SECONDS = 86400;
    public const LINK_MAX_SECONDS = 30 * 86400;
    public const LINK_MAX_USES = 1000;
    public const MAX_LINKS = 100;
    public const LINK_KEEP_MS = 86400000;
    public const MAX_INVITED = 1000;
    public const KEEP_REVOKED = 50;
    public const MAX_ROOMS_PER_ACCOUNT = 10;
    public const MAX_PERSISTENT_PER_OWNER = 10;
    public const MAX_LIST = 50;
    public const MAX_ADMIN_LIST = 200;
    /** The players that a game's mesh and its open world hold, unless the hub's `room_limits` say another number. */
    public const WORLD_PLAYERS = 1000;
    /** Without `room_types`: one type `default`, 8 players, every visibility, guests welcome. */
    public const DEFAULT_TYPES = ['default' => ['max' => 8, 'visibility' => self::VISIBILITIES]];

    /** @var array<string, array{max:int, spectators:int, visibility:list<string>, guests:bool, hold_seconds:int, reserved:int, persistent:bool}> */
    public readonly array $types;
    /** @var \Closure(): int */
    private \Closure $now;
    /** @var \Closure(array): string */
    private \Closure $sign;

    /** @param array<string, mixed>|null $types `room_types` from the config */
    public function __construct(private readonly Db $db, ?array $types, callable $now, callable $sign)
    {
        $this->now = \Closure::fromCallable($now);
        $this->sign = \Closure::fromCallable($sign);
        $this->types = self::checkTypes($types ?? self::DEFAULT_TYPES);
    }

    /** The places of the biggest room there can be, spectators too. */
    public static function mostSeats(?array $types): int
    {
        return max([0, ...array_map(static fn (array $t) => $t['max'] + $t['spectators'], array_values(self::checkTypes($types ?? self::DEFAULT_TYPES)))]);
    }

    /** Checks the room types; a mistake fails at once, not in the middle of a match (as in the Node hub). */
    public static function checkTypes(array $types): array
    {
        $out = [];
        $int = static fn (mixed $v, int $min, int $max) => is_int($v) && $v >= $min && $v <= $max;
        foreach ($types as $name => $t) {
            $bad = static function (string $why) use ($name): never {
                throw new \RuntimeException("Invalid room_types.$name: $why");
            };
            if (!is_string($name) || !preg_match(self::TYPE, $name)) {
                $bad('name must match /^[a-z][a-z0-9_-]{0,31}$/');
            }
            if (!is_array($t) || !$int($t['max'] ?? null, 1, self::MAX_PLAYERS)) {
                $bad('max must be 1 to 10000');
            }
            $vis = $t['visibility'] ?? null;
            if (!is_array($vis) || !$vis || !array_is_list($vis) || array_diff($vis, self::VISIBILITIES) || count(array_unique($vis)) !== count($vis)) {
                $bad('visibility must list public, private, friends, guild or invite');
            }
            $full = [
                'max' => $t['max'], 'spectators' => $t['spectators'] ?? 0, 'visibility' => $vis, 'guests' => $t['guests'] ?? true,
                'hold_seconds' => $t['hold_seconds'] ?? 60, 'reserved' => $t['reserved'] ?? 0, 'persistent' => $t['persistent'] ?? false,
            ];
            if (!$int($full['spectators'], 0, self::MAX_PLAYERS)) {
                $bad('spectators must be 0 to 10000');
            }
            if (!$int($full['hold_seconds'], 5, 3600)) {
                $bad('hold_seconds must be 5 to 3600');
            }
            if (!$int($full['reserved'], 0, $full['max'] - 1)) {
                $bad('reserved must be 0 to max - 1');
            }
            if (!is_bool($full['guests']) || !is_bool($full['persistent'])) {
                $bad('guests and persistent are true or false');
            }
            $out[$name] = $full;
        }
        return $out;
    }

    private function now(): int
    {
        return ($this->now)();
    }

    // ------------------------------------------------------------------ reading

    /** @param array{id:string, guest:bool, staff:bool} $who */
    public function get(array $who, string $id): array
    {
        return $this->db->tx(function () use ($who, $id) {
            $r = $this->live($id) ?? throw new Fail(404, 'not_found');
            if (!$this->member($id, $who['id']) && !$who['staff']) {
                throw new Fail(403, 'forbidden');
            }
            return ['room' => $this->view($r)];
        });
    }

    /** Public rooms of a type with someone in them, not locked, fullest first. */
    public function list(string $type, array $filter): array
    {
        if (!array_key_exists($type, $this->types)) {
            throw new Fail(400, 'bad_request');
        }
        $this->lapse($type);
        $rows = $this->db->all(
            "SELECT r.*, (SELECT COUNT(*) FROM m2p_room_members m WHERE m.room = r.id AND m.role = 'player') AS np, (SELECT COUNT(*) FROM m2p_room_members m WHERE m.room = r.id AND m.role = 'spectator') AS ns FROM m2p_rooms r WHERE r.rtype = ? AND r.visibility = 'public' AND r.locked = 0",
            [$type]
        );
        $out = [];
        foreach ($rows as $r) {
            if ((int) $r['np'] < 1) {
                continue;
            }
            $settings = self::settingsOf($r);
            foreach ($filter as $k => $v) {
                if (!property_exists($settings, (string) $k) || self::asText($settings->{$k}) !== $v) {
                    continue 2;
                }
            }
            $out[] = $r;
        }
        return ['rooms' => array_map(fn ($r) => $this->summary($r, (int) $r['np'], (int) $r['ns']), array_slice(self::order($out), 0, self::MAX_LIST))];
    }

    /** Every room, for staff. */
    public function adminList(?string $type): array
    {
        $this->lapse($type);
        $t = $this->now();
        $rows = $this->db->all(
            "SELECT r.*, (SELECT COUNT(*) FROM m2p_room_members m WHERE m.room = r.id AND m.role = 'player') AS np, (SELECT COUNT(*) FROM m2p_room_members m WHERE m.room = r.id AND m.role = 'spectator') AS ns, (SELECT COUNT(*) FROM m2p_room_waiting w WHERE w.room = r.id AND w.seen >= ?) AS nw FROM m2p_rooms r"
            . ($type === null ? '' : ' WHERE r.rtype = ?') . ' ORDER BY r.created, r.id LIMIT ' . self::MAX_ADMIN_LIST,
            $type === null ? [$t - self::WAIT_MS] : [$t - self::WAIT_MS, $type]
        );
        return ['rooms' => array_map(fn ($r) => $this->summary($r, (int) $r['np'], (int) $r['ns']) + [
            'visibility' => $r['visibility'], 'owner' => $r['owner'], 'locked' => (bool) (int) $r['locked'], 'persistent' => (bool) (int) $r['persistent'],
            'created' => (int) $r['created'], 'waiting' => (int) $r['nw'],
        ], $rows)];
    }

    // ------------------------------------------------------------------ entering

    /** @param array{id:string, guest:bool, staff:bool} $who */
    public function create(array $who, array $b, ?string $guild): array
    {
        $match = $b['match'] ?? null; // the room of a match (`matched`), with this id: whatever visibilities its type has, and gone with its players
        $t = array_key_exists($b['type'], $this->types) ? $this->types[$b['type']] : throw new Fail(400, 'bad_request');
        $visibility = $b['visibility'] ?? $t['visibility'][0];
        if ($match === null && !in_array($visibility, $t['visibility'], true)) {
            throw new Fail(400, 'bad_request');
        }
        if ($who['guest'] && !$t['guests']) {
            throw new Fail(403, 'guest');
        }
        $max = $b['max'] ?? $t['max'];
        $spectators = $b['spectators'] ?? $t['spectators'];
        if ($max > $t['max'] || $spectators > $t['spectators']) {
            throw new Fail(400, 'bad_request');
        }
        $settings = self::checkSettings($b['settings'] ?? new \stdClass());
        if ($visibility === 'guild' && $guild === null) {
            throw new Fail(403, 'forbidden');
        }
        return $this->db->tx(function () use ($who, $b, $t, $visibility, $max, $spectators, $settings, $guild, $match) {
            $this->db->lockRows('m2p_accounts', 'id', [$who['id']]); // two rooms at once must not pass the limits
            if ($this->roomsOf($who['id']) >= self::MAX_ROOMS_PER_ACCOUNT) {
                throw new Fail(409, 'limit_reached');
            }
            $persistent = $t['persistent'] && $match === null;
            if ($persistent && (int) $this->db->one('SELECT COUNT(*) AS n FROM m2p_rooms WHERE persistent = 1 AND owner = ?', [$who['id']])['n'] >= self::MAX_PERSISTENT_PER_OWNER) {
                throw new Fail(409, 'limit_reached');
            }
            $invited = array_values(array_unique(array_filter($b['invite'] ?? [], static fn ($a) => $a !== $who['id'])));
            if (count($invited) > self::MAX_INVITED) {
                throw new Fail(409, 'limit_reached');
            }
            $now = $this->now();
            do {
                $id = $match ?? bin2hex(random_bytes(8));
            } while ($match === null && $this->db->one('SELECT 1 FROM m2p_rooms WHERE id = ?', [$id]));
            do {
                $code = '';
                foreach (str_split(random_bytes(6)) as $ch) {
                    $code .= self::CODE_ALPHABET[ord($ch) % 32];
                }
            } while ($this->db->one('SELECT 1 FROM m2p_rooms WHERE code = ?', [$code]));
            $this->db->run(
                'INSERT INTO m2p_rooms (id, code, rtype, visibility, owner, guild, max_players, spectators, reserved, hold_ms, locked, persistent, settings, created, rev) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 1)',
                [$id, $code, $b['type'], $visibility, $who['id'], $visibility === 'guild' ? $guild : null, $max, $spectators, min($t['reserved'], $max - 1), $t['hold_seconds'] * 1000, $persistent ? 1 : 0, json_encode($settings, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR), $now]
            );
            $this->db->run('INSERT INTO m2p_room_members (room, account, player, tab, role, since, pos, seen) VALUES (?, ?, ?, ?, ?, ?, 1, ?)', [$id, $who['id'], $b['peer'], $b['tab'] ?? null, 'player', $now, $now]);
            foreach ($invited as $a) {
                $this->db->run("INSERT INTO m2p_room_lists (room, kind, account) VALUES (?, 'i', ?)", [$id, $a]);
            }
            return $this->entry($this->row($id), $who['id']);
        });
    }

    /**
     * Enters by code or link; a member asking again keeps its place. When the room is full, a place on its
     * waiting list. `areFriends(owner, account)` and `guildOf(account)` come from the hub.
     */
    public function join(array $who, array $b, callable $areFriends, callable $guildOf): array
    {
        return $this->db->tx(function () use ($who, $b, $areFriends, $guildOf) {
            $now = $this->now();
            $link = null;
            if (isset($b['link'])) {
                $link = $this->db->one('SELECT * FROM m2p_room_links WHERE id = ?', [$b['link']]) ?? throw new Fail(404, 'not_found');
                $id = (string) $link['room'];
            } else {
                $id = (string) ($this->db->one('SELECT id FROM m2p_rooms WHERE code = ?', [strtoupper((string) $b['code'])])['id'] ?? '');
            }
            $this->db->lockRows('m2p_rooms', 'id', [$id]);
            $r = $id === '' ? null : $this->live($id);
            if ($r === null) {
                throw new Fail(404, 'not_found');
            }
            // A member asking again keeps its place, whatever became of the link: here from now on, if it
            // was on another device or in another tab (that one lets go: `elsewhere`).
            if ($this->member($id, $who['id'])) {
                if ($this->db->run('UPDATE m2p_room_members SET player = ? WHERE room = ? AND account = ? AND player <> ?', [$b['peer'], $id, $who['id'], $b['peer']])->rowCount() > 0) {
                    $this->db->run('UPDATE m2p_rooms SET rev = rev + 1 WHERE id = ?', [$id]);
                }
                $this->db->run('UPDATE m2p_room_members SET tab = ?, seen = ? WHERE room = ? AND account = ?', [$b['tab'] ?? null, $now, $id, $who['id']]);
                return $this->entry($r, $who['id']);
            }
            if ($link && (int) $link['expires'] < $now) {
                throw new Fail(410, 'expired');
            }
            if ($this->listed($id, 'b', $who['id'])) {
                throw new Fail(403, 'room_banned');
            }
            if ($who['guest'] && !($this->types[$r['rtype']]['guests'] ?? false)) {
                throw new Fail(403, 'guest');
            }
            // The owner (of a kept room) and staff always get back in.
            $owner = $r['owner'] === $who['id'];
            if ((int) $r['locked'] && !$owner && !$who['staff']) {
                throw new Fail(403, 'room_locked');
            }
            $invited = $this->listed($id, 'i', $who['id']);
            if (!$link && !$invited && !$owner && !$who['staff']) {
                if ($r['visibility'] === 'friends' && !$areFriends((string) $r['owner'], $who['id'])) {
                    throw new Fail(403, 'forbidden');
                }
                if ($r['visibility'] === 'guild' && $guildOf($who['id']) !== $r['guild']) {
                    throw new Fail(403, 'forbidden');
                }
                if ($r['visibility'] === 'invite') {
                    throw new Fail(403, 'forbidden');
                }
            }
            $queue = array_column($this->db->all('SELECT account FROM m2p_room_waiting WHERE room = ? ORDER BY id', [$id]), 'account');
            $waiting = array_search($who['id'], $queue, true);
            if ($waiting === false) {
                if ($link && $link['uses'] !== null && (int) $link['uses'] === 0) {
                    throw new Fail(409, 'limit_reached');
                }
                if ($this->roomsOf($who['id']) >= self::MAX_ROOMS_PER_ACCOUNT) {
                    throw new Fail(409, 'limit_reached');
                }
            }
            // A link is used once per account: when it brings someone in or onto the waiting list.
            $use = function () use ($link, $waiting) {
                if ($link && $waiting === false && $link['uses'] !== null) {
                    $this->db->run('UPDATE m2p_room_links SET uses = uses - 1 WHERE id = ?', [$link['id']]);
                }
            };
            if (($b['as'] ?? 'player') === 'spectator') {
                if ($this->count($id, 'spectator') >= (int) $r['spectators']) {
                    throw new Fail(409, 'room_full');
                }
                $use();
                return $this->admit($r, $who['id'], $b, 'spectator', $now);
            }
            $privileged = $who['staff'] || $invited || $owner;
            $cap = $privileged ? (int) $r['max_players'] : (int) $r['max_players'] - (int) $r['reserved'];
            $free = $cap - $this->count($id, 'player');
            $position = $waiting === false ? count($queue) : $waiting;
            if ($free > 0 && ($privileged || $position < $free)) {
                if ($waiting !== false) {
                    $this->db->run('DELETE FROM m2p_room_waiting WHERE room = ? AND account = ?', [$id, $who['id']]);
                }
                $use();
                return $this->admit($r, $who['id'], $b, 'player', $now);
            }
            if ($waiting !== false) {
                $this->db->run('UPDATE m2p_room_waiting SET seen = ?, player = ? WHERE room = ? AND account = ?', [$now, $b['peer'], $id, $who['id']]);
            } else {
                $use();
                $this->db->run('INSERT INTO m2p_room_waiting (room, account, player, seen) VALUES (?, ?, ?, ?)', [$id, $who['id'], $b['peer'], $now]);
            }
            return ['waiting' => ['room' => $id, 'position' => $position + 1]];
        });
    }

    /** Quick play: the fullest public room of the type with a place (and the same `mode`), else a new one. */
    public function quick(array $who, string $type, ?string $mode, string $peer, ?string $tab, callable $areFriends, callable $guildOf, ?string $guild): array
    {
        $t = array_key_exists($type, $this->types) ? $this->types[$type] : throw new Fail(400, 'bad_request');
        if (!in_array('public', $t['visibility'], true)) {
            throw new Fail(400, 'bad_request');
        }
        if ($who['guest'] && !$t['guests']) {
            throw new Fail(403, 'guest');
        }
        $this->lapse($type);
        $now = $this->now();
        $rows = $this->db->all(
            "SELECT r.*, (SELECT COUNT(*) FROM m2p_room_members m WHERE m.room = r.id AND m.role = 'player') AS np,
                (SELECT role FROM m2p_room_members m WHERE m.room = r.id AND m.account = ?) AS mine,
                (SELECT COUNT(*) FROM m2p_room_waiting w WHERE w.room = r.id AND w.seen >= ?) AS nw,
                (SELECT COUNT(*) FROM m2p_room_lists l WHERE l.room = r.id AND l.kind = 'b' AND l.account = ?) AS banned
             FROM m2p_rooms r WHERE r.rtype = ? AND r.visibility = 'public' ORDER BY r.created, r.id",
            [$who['id'], $now - self::WAIT_MS, $who['id'], $type]
        );
        $open = [];
        foreach ($rows as $r) {
            if ($mode !== null && self::asText(self::settingsOf($r)->mode ?? null) !== $mode) {
                continue;
            }
            if ($r['mine'] === 'player') {
                return $this->join($who, ['code' => $r['code'], 'peer' => $peer, 'tab' => $tab], $areFriends, $guildOf);
            }
            if (!(int) $r['locked'] && !(int) $r['banned'] && !(int) $r['nw'] && (int) $r['np'] < (int) $r['max_players'] - (int) $r['reserved']) {
                $open[] = $r;
            }
        }
        $best = self::order($open)[0] ?? null;
        if ($best) {
            return $this->join($who, ['code' => $best['code'], 'peer' => $peer, 'tab' => $tab], $areFriends, $guildOf);
        }
        $settings = new \stdClass();
        if ($mode !== null) {
            $settings->mode = $mode;
        }
        return $this->create($who, ['type' => $type, 'visibility' => 'public', 'settings' => $settings, 'peer' => $peer, 'tab' => $tab], $guild);
    }

    /**
     * The room of a match (`match:…`): made by the first of its players that asks, for them alone. Its
     * id comes from the match and the type, so the others find it; one that asks for another type is
     * alone in its own.
     */
    public function matched(array $who, string $match, array $players, string $type, string $peer, ?string $tab, callable $areFriends, callable $guildOf): array
    {
        $id = substr(hash('sha256', "$match|$type"), 0, 16);
        return $this->db->tx(function () use ($who, $id, $players, $type, $peer, $tab, $areFriends, $guildOf) {
            $this->db->lockRows('m2p_rooms', 'id', [$id]);
            $r = $this->live($id);
            if ($r) {
                return $this->join($who, ['code' => $r['code'], 'peer' => $peer, 'tab' => $tab], $areFriends, $guildOf);
            }
            try {
                return $this->create($who, ['type' => $type, 'visibility' => 'invite', 'max' => count($players), 'invite' => $players, 'peer' => $peer, 'tab' => $tab, 'match' => $id], null);
            } catch (\PDOException $e) {
                throw Db::isUniqueViolation($e) ? new Retry() : $e; // another of its players made it just now
            }
        });
    }

    /** Renews this player's seat (every 20 s): it stays while it renews, and is kept `hold_seconds` after. */
    public function seat(array $who, string $id, string $peer, ?string $tab): array
    {
        return $this->db->tx(function () use ($who, $id, $peer, $tab) {
            $this->db->lockRows('m2p_rooms', 'id', [$id]);
            $r = $this->live($id) ?? throw new Fail(404, 'not_found');
            $m = $this->seated($id, $who['id']) ?? throw new Fail(404, 'not_found');
            if ($m['player'] !== $peer || !self::sameTab($m, $tab)) {
                throw new Fail(409, 'elsewhere');
            }
            $this->db->run('UPDATE m2p_room_members SET seen = ? WHERE room = ? AND account = ?', [$this->now(), $id, $who['id']]);
            return $this->entry($r, $who['id']);
        });
    }

    /** Leaves at once (the place is free for the next one); leaving a room one is not in is fine. */
    public function leave(array $who, string $id, ?string $tab): array
    {
        return $this->db->tx(function () use ($who, $id, $tab) {
            $this->db->lockRows('m2p_rooms', 'id', [$id]);
            $r = $this->live($id);
            // (Not the place it has now on another device, or in another tab.)
            if ($r === null || !self::sameTab($this->seated($id, $who['id']), $tab)) {
                return [];
            }
            $this->db->run('DELETE FROM m2p_room_waiting WHERE room = ? AND account = ?', [$id, $who['id']]);
            if ($this->db->run('DELETE FROM m2p_room_members WHERE room = ? AND account = ?', [$id, $who['id']])->rowCount() > 0) {
                $this->changed($r);
            }
            return [];
        });
    }

    // ------------------------------------------------------------------ the room owner

    public function kick(array $who, string $id, string $player, bool $ban): array
    {
        return $this->db->tx(function () use ($who, $id, $player, $ban) {
            $r = $this->owned($who, $id);
            $m = $this->find($id, $player) ?? throw new Fail(404, 'not_found');
            if ($m['account'] === $who['id']) {
                throw new Fail(400, 'bad_request');
            }
            $before = $this->now();
            $body = ['t' => 'revoke', 'room' => $id, 'player' => $m['player'], 'before' => $before];
            $sig = ($this->sign)($body);
            $this->db->run('INSERT INTO m2p_room_revoked (room, player, cutoff, sig) VALUES (?, ?, ?, ?)', [$id, $m['player'], $before, $sig]);
            $keep = $this->db->all('SELECT id FROM m2p_room_revoked WHERE room = ? ORDER BY id DESC LIMIT ' . self::KEEP_REVOKED, [$id]);
            $this->db->run('DELETE FROM m2p_room_revoked WHERE room = ? AND id < ?', [$id, (int) end($keep)['id']]);
            $this->db->run('DELETE FROM m2p_room_members WHERE room = ? AND account = ?', [$id, $m['account']]);
            $this->db->run("DELETE FROM m2p_room_lists WHERE room = ? AND kind = 'i' AND account = ?", [$id, $m['account']]);
            if ($ban) {
                $this->db->upsert('m2p_room_lists', ['room' => $id, 'kind' => 'b', 'account' => $m['account']], ['room', 'kind', 'account'], []);
            }
            $this->changed($r);
            return ['revoked' => $body + ['sig' => $sig]];
        });
    }

    public function lock(array $who, string $id, bool $locked): array
    {
        return $this->db->tx(function () use ($who, $id, $locked) {
            $this->owned($who, $id);
            $this->db->run('UPDATE m2p_rooms SET locked = ?, rev = rev + 1 WHERE id = ?', [$locked ? 1 : 0, $id]);
            return ['room' => $this->view($this->row($id))];
        });
    }

    public function transfer(array $who, string $id, string $player): array
    {
        return $this->db->tx(function () use ($who, $id, $player) {
            $this->owned($who, $id);
            $m = $this->find($id, $player) ?? throw new Fail(404, 'not_found');
            if ($m['role'] !== 'player') {
                throw new Fail(400, 'bad_request');
            }
            $this->db->run('UPDATE m2p_rooms SET owner = ?, rev = rev + 1 WHERE id = ?', [$m['account'], $id]);
            return ['room' => $this->view($this->row($id))];
        });
    }

    public function settings(array $who, string $id, \stdClass $settings): array
    {
        return $this->db->tx(function () use ($who, $id, $settings) {
            $this->owned($who, $id);
            $s = self::checkSettings($settings);
            $this->db->run('UPDATE m2p_rooms SET settings = ?, rev = rev + 1 WHERE id = ?', [json_encode($s, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR), $id]);
            return ['room' => $this->view($this->row($id))];
        });
    }

    /** @param list<string> $accounts */
    public function invite(array $who, string $id, array $accounts): array
    {
        return $this->db->tx(function () use ($who, $id, $accounts) {
            $r = $this->owned($who, $id);
            $have = array_column($this->db->all("SELECT account FROM m2p_room_lists WHERE room = ? AND kind = 'i'", [$id]), 'account');
            $new = array_values(array_diff(array_unique(array_filter($accounts, static fn ($a) => $a !== $r['owner'])), $have));
            if (count($have) + count($new) > self::MAX_INVITED) {
                throw new Fail(409, 'limit_reached');
            }
            foreach ($new as $a) {
                $this->db->run("INSERT INTO m2p_room_lists (room, kind, account) VALUES (?, 'i', ?)", [$id, $a]);
            }
            $this->db->run('UPDATE m2p_rooms SET rev = rev + 1 WHERE id = ?', [$id]);
            return ['room' => $this->view($this->row($id))];
        });
    }

    /** An invite link: any member for public and private rooms, only the owner for the others. */
    public function link(array $who, string $id, ?int $uses, ?int $expiresIn): array
    {
        return $this->db->tx(function () use ($who, $id, $uses, $expiresIn) {
            $this->db->lockRows('m2p_rooms', 'id', [$id]);
            $r = $this->live($id) ?? throw new Fail(404, 'not_found');
            if (!$this->member($id, $who['id']) && !$who['staff']) {
                throw new Fail(403, 'forbidden');
            }
            if ($r['visibility'] !== 'public' && $r['visibility'] !== 'private' && $r['owner'] !== $who['id'] && !$who['staff']) {
                throw new Fail(403, 'forbidden');
            }
            if ((int) $this->db->one('SELECT COUNT(*) AS n FROM m2p_room_links WHERE room = ? AND expires >= ?', [$id, $this->now()])['n'] >= self::MAX_LINKS) {
                throw new Fail(409, 'limit_reached');
            }
            $until = $this->now() + ($expiresIn ?? self::LINK_DEFAULT_SECONDS) * 1000;
            $link = bin2hex(random_bytes(12));
            $this->db->run('INSERT INTO m2p_room_links (id, room, uses, expires) VALUES (?, ?, ?, ?)', [$link, $id, $uses, $until]);
            return ['link' => $link, 'until' => $until, 'uses' => $uses];
        });
    }

    /** Staff: closes a room at once; its members' next renewal answers 404. */
    public function close(string $id): array
    {
        return $this->db->tx(function () use ($id) {
            $this->row($id) ?? throw new Fail(404, 'not_found');
            $this->drop($id);
            return [];
        });
    }

    /** An account is erased: out of every room, waiting and list, and the kept rooms it owned go to who is in them, or close. */
    public function erase(string $account): void
    {
        $in = array_column($this->db->all('SELECT room FROM m2p_room_members WHERE account = ? UNION SELECT id FROM m2p_rooms WHERE owner = ?', [$account, $account]), 'room');
        $this->db->lockRows('m2p_rooms', 'id', $in);
        $this->db->run('DELETE FROM m2p_room_waiting WHERE account = ?', [$account]);
        $this->db->run('DELETE FROM m2p_room_lists WHERE account = ?', [$account]);
        foreach ($in as $id) {
            if ($this->db->run('DELETE FROM m2p_room_members WHERE room = ? AND account = ?', [$id, $account])->rowCount() > 0 && ($r = $this->row($id))) {
                $this->changed($r);
            }
            if (($this->row($id)['owner'] ?? null) !== $account) {
                continue;
            }
            $next = $this->db->one("SELECT account FROM m2p_room_members WHERE room = ? AND role = 'player' ORDER BY since, pos LIMIT 1", [$id]);
            if ($next) {
                $this->db->run('UPDATE m2p_rooms SET owner = ? WHERE id = ?', [$next['account'], $id]);
            } else {
                $this->drop($id);
            }
        }
    }

    /**
     * Lapses seats and waiting places, closes rooms without players, and forgets links a day after
     * they expire (until then they answer `expired` or `limit_reached`). Called now and then.
     */
    public function sweep(): void
    {
        $this->lapse(null);
        $t = $this->now();
        $this->db->run('DELETE FROM m2p_room_waiting WHERE seen < ?', [$t - self::WAIT_MS]);
        foreach ($this->db->all("SELECT id FROM m2p_rooms r WHERE persistent = 0 AND NOT EXISTS (SELECT 1 FROM m2p_room_members m WHERE m.room = r.id AND m.role = 'player') LIMIT 100") as $r) {
            $this->db->tx(fn () => $this->drop((string) $r['id']));
        }
        $this->db->run('DELETE FROM m2p_room_links WHERE expires < ? OR room NOT IN (SELECT id FROM m2p_rooms)', [$t - self::LINK_KEEP_MS]);
    }

    // ------------------------------------------------------------------ inside

    private function row(string $id): ?array
    {
        return $this->db->one('SELECT * FROM m2p_rooms WHERE id = ?', [$id]);
    }

    /** The room, after lapsing seats and waiting places; null when it is gone or just closed. */
    private function live(string $id): ?array
    {
        $r = $this->row($id);
        if ($r === null) {
            return null;
        }
        $t = $this->now();
        $lapsed = $this->db->run('DELETE FROM m2p_room_members WHERE room = ? AND seen < ?', [$id, $t - (int) $r['hold_ms']])->rowCount() > 0;
        $this->db->run('DELETE FROM m2p_room_waiting WHERE room = ? AND seen < ?', [$id, $t - self::WAIT_MS]);
        if ($lapsed) {
            $this->changed($r);
            return $this->row($id);
        }
        return $r;
    }

    /** Lapses the seats of every room (of a type) where someone stopped renewing. */
    private function lapse(?string $type): void
    {
        $rows = $this->db->all(
            'SELECT DISTINCT m.room FROM m2p_room_members m JOIN m2p_rooms r ON r.id = m.room WHERE m.seen + r.hold_ms < ?' . ($type === null ? '' : ' AND r.rtype = ?') . ' LIMIT 500',
            $type === null ? [$this->now()] : [$this->now(), $type]
        );
        foreach ($rows as $x) {
            $this->db->tx(function () use ($x) {
                $this->db->lockRows('m2p_rooms', 'id', [(string) $x['room']]);
                $this->live((string) $x['room']);
            });
        }
    }

    /** After someone left: a new owner if the owner went, and a room without players closes. */
    private function changed(array $r): void
    {
        $id = (string) $r['id'];
        $this->db->run('UPDATE m2p_rooms SET rev = rev + 1 WHERE id = ?', [$id]);
        if ((int) $r['persistent']) {
            return;
        }
        $first = $this->db->one("SELECT account FROM m2p_room_members WHERE room = ? AND role = 'player' ORDER BY since, pos LIMIT 1", [$id]);
        if ($first === null) {
            $this->drop($id);
            return;
        }
        $owner = $this->db->one('SELECT role FROM m2p_room_members WHERE room = ? AND account = ?', [$id, $r['owner']]);
        if (($owner['role'] ?? null) !== 'player') {
            $this->db->run('UPDATE m2p_rooms SET owner = ? WHERE id = ?', [$first['account'], $id]);
        }
    }

    private function drop(string $id): void
    {
        foreach (['m2p_room_members', 'm2p_room_waiting', 'm2p_room_lists', 'm2p_room_revoked', 'm2p_room_links'] as $t) {
            $this->db->run("DELETE FROM $t WHERE room = ?", [$id]);
        }
        $this->db->run('DELETE FROM m2p_rooms WHERE id = ?', [$id]);
    }

    private function owned(array $who, string $id): array
    {
        $this->db->lockRows('m2p_rooms', 'id', [$id]);
        $r = $this->live($id) ?? throw new Fail(404, 'not_found');
        if ($r['owner'] !== $who['id'] && !$who['staff']) {
            throw new Fail(403, 'forbidden');
        }
        return $r;
    }

    private function member(string $id, string $account): bool
    {
        return (bool) $this->db->one('SELECT 1 FROM m2p_room_members WHERE room = ? AND account = ?', [$id, $account]);
    }

    /** A member by its account or its player key. */
    private function find(string $id, string $player): ?array
    {
        return $this->db->one('SELECT * FROM m2p_room_members WHERE room = ? AND account = ?', [$id, $player])
            ?? $this->db->one('SELECT * FROM m2p_room_members WHERE room = ? AND player = ? ORDER BY since, pos LIMIT 1', [$id, $player]);
    }

    private function listed(string $id, string $kind, string $account): bool
    {
        return (bool) $this->db->one('SELECT 1 FROM m2p_room_lists WHERE room = ? AND kind = ? AND account = ?', [$id, $kind, $account]);
    }

    private function count(string $id, string $role): int
    {
        return (int) $this->db->one('SELECT COUNT(*) AS n FROM m2p_room_members WHERE room = ? AND role = ?', [$id, $role])['n'];
    }

    /** Rooms the account holds a seat in (seats not lapsed). */
    private function roomsOf(string $account): int
    {
        return (int) $this->db->one('SELECT COUNT(*) AS n FROM m2p_room_members m JOIN m2p_rooms r ON r.id = m.room WHERE m.account = ? AND m.seen + r.hold_ms >= ?', [$account, $this->now()])['n'];
    }

    /** An account's place in a room, if it has one. */
    private function seated(string $id, string $account): ?array
    {
        return $this->db->one('SELECT player, tab FROM m2p_room_members WHERE room = ? AND account = ?', [$id, $account]);
    }

    /** Whether a member asks from the tab that it plays from (an older client says none). */
    private static function sameTab(?array $m, ?string $tab): bool
    {
        return ($m['tab'] ?? null) === null || $tab === null || $m['tab'] === $tab;
    }

    /** @param array<string, mixed> $b `peer`, the key it plays with, and its `tab` */
    private function admit(array $r, string $account, array $b, string $role, int $now): array
    {
        // `pos`: the room's revision when it came in, for who came first within one millisecond.
        $this->db->run('UPDATE m2p_rooms SET rev = rev + 1 WHERE id = ?', [$r['id']]);
        $pos = (int) $this->db->one('SELECT rev FROM m2p_rooms WHERE id = ?', [$r['id']])['rev'];
        $this->db->run('INSERT INTO m2p_room_members (room, account, player, tab, role, since, pos, seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [$r['id'], $account, $b['peer'], $b['tab'] ?? null, $role, $now, $pos, $now]);
        return $this->entry($this->row((string) $r['id']), $account);
    }

    private function entry(array $r, string $account): array
    {
        $m = $this->db->one('SELECT * FROM m2p_room_members WHERE room = ? AND account = ?', [$r['id'], $account]);
        $at = $this->now();
        $body = ['t' => 'seat', 'room' => (string) $r['id'], 'account' => $account, 'player' => (string) $m['player'], 'as' => (string) $m['role'], 'at' => $at, 'until' => $at + self::SEAT_MS];
        return ['room' => $this->view($this->row((string) $r['id'])), 'seat' => $body + ['sig' => ($this->sign)($body)]];
    }

    private function view(array $r): array
    {
        $id = (string) $r['id'];
        $t = $this->now();
        $members = $this->db->all('SELECT account, player, role, since, seen FROM m2p_room_members WHERE room = ? ORDER BY since, pos', [$id]);
        return [
            'id' => $id, 'code' => (string) $r['code'], 'type' => (string) $r['rtype'], 'visibility' => (string) $r['visibility'], 'owner' => (string) $r['owner'],
            'max' => (int) $r['max_players'], 'spectators' => (int) $r['spectators'], 'reserved' => (int) $r['reserved'],
            'locked' => (bool) (int) $r['locked'], 'persistent' => (bool) (int) $r['persistent'], 'settings' => self::settingsOf($r), 'rev' => (int) $r['rev'],
            'members' => array_map(static fn ($m) => ['account' => (string) $m['account'], 'player' => (string) $m['player'], 'as' => (string) $m['role'], 'since' => (int) $m['since'], 'away' => $t - (int) $m['seen'] > self::AWAY_MS], $members),
            'invited' => array_map('strval', array_column($this->db->all("SELECT account FROM m2p_room_lists WHERE room = ? AND kind = 'i' ORDER BY account", [$id]), 'account')),
            'waiting' => (int) $this->db->one('SELECT COUNT(*) AS n FROM m2p_room_waiting WHERE room = ?', [$id])['n'],
            'revoked' => array_map(static fn ($x) => ['t' => 'revoke', 'room' => $id, 'player' => (string) $x['player'], 'before' => (int) $x['cutoff'], 'sig' => (string) $x['sig']], $this->db->all('SELECT player, cutoff, sig FROM m2p_room_revoked WHERE room = ? ORDER BY id', [$id])),
        ];
    }

    private function summary(array $r, int $players, int $spectators): array
    {
        return ['id' => (string) $r['id'], 'code' => (string) $r['code'], 'type' => (string) $r['rtype'], 'players' => $players, 'spectators' => $spectators, 'max' => (int) $r['max_players'], 'settings' => self::settingsOf($r)];
    }

    /** Fullest first, then oldest, then by id. */
    private static function order(array $rows): array
    {
        usort($rows, static fn ($x, $y) => ((int) $y['np'] <=> (int) $x['np']) ?: (((int) $x['created'] <=> (int) $y['created']) ?: strcmp((string) $x['id'], (string) $y['id'])));
        return $rows;
    }

    private static function settingsOf(array $r): \stdClass
    {
        $s = json_decode((string) $r['settings'], false);
        return $s instanceof \stdClass ? $s : new \stdClass();
    }

    /** Room settings: a JSON object of at most 4 KiB. */
    public static function checkSettings(mixed $v): \stdClass
    {
        if (!$v instanceof \stdClass) {
            throw new Fail(400, 'bad_request');
        }
        if (strlen(Canonical::encode($v)) > self::MAX_SETTINGS_BYTES) {
            throw new Fail(413, 'too_large');
        }
        return $v;
    }

    /** How a settings value is compared with a filter: as JavaScript's `String()` writes it. */
    private static function asText(mixed $v): ?string
    {
        return match (true) {
            is_string($v) => $v,
            is_bool($v) => $v ? 'true' : 'false',
            is_int($v) => (string) $v,
            is_float($v) => is_finite($v) ? Canonical::jsNumber($v) : null,
            default => null,
        };
    }
}
