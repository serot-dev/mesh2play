<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub\Parts;

use Mesh2Play\Hub;
use Mesh2Play\Hub\Canonical;
use Mesh2Play\Hub\Fail;

/** Rooms with seats: a type set by the game owner, an owner, settings, and seats the hub signs. */
trait Rooms
{
    private const ROOM_ID = '/^[0-9a-f]{16}$/D';

    private ?Hub\Rooms $rooms = null;

    /** @return list<array{0:string,1:string,2:callable}> */
    private function roomsRoutes(): array
    {
        return [
            ['GET', '/rooms', fn ($c) => $this->roomList($c)],
            ['POST', '/rooms/quick', fn ($c) => $this->roomQuick($c)],
            ['GET', '/key', fn () => ['key' => bin2hex(sodium_crypto_sign_publickey($this->hubKeyPair()))]],
            ['POST', '/rooms', fn ($c) => $this->roomCreate($c)],
            ['POST', '/rooms/match', fn ($c) => $this->roomMatch($c)],
            ['POST', '/rooms/join', fn ($c) => $this->roomJoin($c)],
            ['GET', '/rooms/([\w-]{1,36})', fn ($c, $id) => $this->rooms()->get($this->roomCaller($c), self::match(self::ROOM_ID, $id))],
            ['POST', '/rooms/([\w-]{1,36})/seat', fn ($c, $id) => $this->roomSeat($c, $id)],
            ['POST', '/rooms/([\w-]{1,36})/leave', fn ($c, $id) => $this->rooms()->leave($this->roomCaller($c), self::match(self::ROOM_ID, $id), self::tabOf($this->json($c)))],
            ['POST', '/rooms/([\w-]{1,36})/kick', fn ($c, $id) => $this->roomKick($c, $id)],
            ['POST', '/rooms/([\w-]{1,36})/lock', fn ($c, $id) => $this->roomLock($c, $id)],
            ['POST', '/rooms/([\w-]{1,36})/transfer', fn ($c, $id) => $this->roomTransfer($c, $id)],
            ['POST', '/rooms/([\w-]{1,36})/settings', fn ($c, $id) => $this->roomSettings($c, $id)],
            ['POST', '/rooms/([\w-]{1,36})/invite', fn ($c, $id) => $this->roomInvite($c, $id)],
            ['POST', '/rooms/([\w-]{1,36})/link', fn ($c, $id) => $this->roomLink($c, $id)],
            ['GET', '/admin/rooms', fn ($c) => $this->adminRooms($c)],
            ['POST', '/admin/rooms/close', fn ($c) => $this->adminCloseRoom($c)],
        ];
    }

    private function rooms(): Hub\Rooms
    {
        $r = $this->rooms ??= new Hub\Rooms($this->db, $this->cfg['room_types'], fn () => $this->now(), fn (array $v) => bin2hex(sodium_crypto_sign_detached(Canonical::encode(self::toObj($v)), sodium_crypto_sign_secretkey($this->hubKeyPair()))));
        if (random_int(0, 49) === 0) {
            $r->sweep(); // lapsed seats, rooms without players and old links, now and then
        }
        return $r;
    }

    /** Who asks: the account, whether it is a guest, and whether it is staff with `rooms`. */
    private function roomCaller(array $c): array
    {
        $a = $this->authed($c);
        $p = $this->permsOf(self::rolesOf($a));
        return ['id' => (string) $a['id'], 'guest' => (bool) (int) ($a['guest'] ?? 0), 'staff' => in_array('*', $p, true) || in_array('rooms', $p, true), 'row' => $a];
    }

    private function roomList(array $c): array
    {
        $this->roomCaller($c);
        $filter = [];
        foreach ($c['query'] as $k => $v) {
            $k = (string) $k;
            if (str_starts_with($k, 's.') && strlen($k) > 2 && mb_strlen($k) <= 66 && mb_strlen((string) $v) <= 200) {
                $filter[substr($k, 2)] = (string) $v;
            }
        }
        return $this->rooms()->list((string) $c['query']['type'], $filter);
    }

    private function roomCreate(array $c): array
    {
        $who = $this->roomCaller($c);
        $b = $this->json($c);
        $body = [
            'type' => self::str($b->type ?? null, 32),
            'visibility' => self::opt($b, 'visibility', static fn ($v) => in_array($v, Hub\Rooms::VISIBILITIES, true)),
            'max' => self::opt($b, 'max', self::between(1, Hub\Rooms::MAX_PLAYERS)),
            'spectators' => self::opt($b, 'spectators', self::between(0, Hub\Rooms::MAX_PLAYERS)),
            'settings' => self::opt($b, 'settings', static fn ($v) => $v instanceof \stdClass),
            'invite' => self::opt($b, 'invite', static fn ($v) => is_array($v) && count($v) <= Hub\Rooms::MAX_INVITED && !array_filter($v, static fn ($a) => !is_string($a) || !preg_match(Hub\Rooms::ACCOUNT, $a))),
            'peer' => self::match(self::HEX64, $b->peer ?? null),
            'tab' => self::tabOf($b),
        ];
        $this->ownsKey($who['row'], $body['peer']);
        return $this->rooms()->create($who, $body, $this->guildOf($who['id']));
    }

    private function roomJoin(array $c): array
    {
        $who = $this->roomCaller($c);
        $b = $this->json($c);
        $as = self::opt($b, 'as', static fn ($v) => $v === 'player' || $v === 'spectator') ?? 'player';
        $peer = self::match(self::HEX64, $b->peer ?? null);
        $code = is_string($b->code ?? null) && preg_match('/^[A-Za-z0-9]{6}$/D', $b->code) ? $b->code : null;
        $link = $code === null && is_string($b->link ?? null) && preg_match('/^[0-9a-f]{24}$/D', $b->link) ? $b->link : null;
        if ($code === null && $link === null) {
            throw new Fail(400, 'bad_request');
        }
        $this->ownsKey($who['row'], $peer);
        return $this->rooms()->join($who, ($code !== null ? ['code' => $code] : ['link' => $link]) + ['as' => $as, 'peer' => $peer, 'tab' => self::tabOf($b)], fn ($a, $x) => $this->areFriends($a, $x), fn ($a) => $this->guildOf($a));
    }

    /** The room of the match this account is in (`POST /match`): {type, peer}. */
    private function roomMatch(array $c): array
    {
        $b = $this->json($c);
        $type = self::str($b->type ?? null, 32);
        $peer = self::match(self::HEX64, $b->peer ?? null);
        $tab = self::tabOf($b);
        $who = $this->roomCaller($c);
        $this->ownsKey($who['row'], $peer);
        $m = $this->ticketView($who['id']);
        if ($m['status'] !== 'matched') {
            throw new Fail(404, 'not_found');
        }
        return $this->rooms()->matched($who, $m['room'], $m['players'], $type, $peer, $tab, fn ($a, $x) => $this->areFriends($a, $x), fn ($a) => $this->guildOf($a));
    }

    /** Quick play by room type ({type, mode?, peer}). */
    private function roomQuick(array $c): array
    {
        $b = $this->json($c);
        $mode = property_exists($b, 'mode') ? $b->mode : null;
        if (!is_string($b->type ?? null) || strlen($b->type) > 32 || !($mode === null && !property_exists($b, 'mode') || is_string($mode) && mb_strlen($mode) <= 64) || !is_string($b->peer ?? null) || !preg_match(self::HEX64, $b->peer)) {
            throw new Fail(400, 'bad_request');
        }
        $tab = self::tabOf($b);
        $who = $this->roomCaller($c);
        $this->ownsKey($who['row'], $b->peer);
        return $this->rooms()->quick($who, $b->type, $mode, $b->peer, $tab, fn ($a, $x) => $this->areFriends($a, $x), fn ($a) => $this->guildOf($a), $this->guildOf($who['id']));
    }

    private function roomSeat(array $c, string $id): array
    {
        $who = $this->roomCaller($c);
        $b = $this->json($c);
        $peer = self::match(self::HEX64, $b->peer ?? null);
        $tab = self::tabOf($b);
        $this->ownsKey($who['row'], $peer);
        return $this->rooms()->seat($who, self::match(self::ROOM_ID, $id), $peer, $tab);
    }

    private function roomKick(array $c, string $id): array
    {
        $who = $this->roomCaller($c);
        $b = $this->json($c);
        $player = self::str($b->player ?? null, 64);
        $ban = self::opt($b, 'ban', 'is_bool') ?? false;
        return $this->rooms()->kick($who, self::match(self::ROOM_ID, $id), $player, $ban);
    }

    private function roomLock(array $c, string $id): array
    {
        $who = $this->roomCaller($c);
        $locked = $this->json($c)->locked ?? null;
        if (!is_bool($locked)) {
            throw new Fail(400, 'bad_request');
        }
        return $this->rooms()->lock($who, self::match(self::ROOM_ID, $id), $locked);
    }

    private function roomTransfer(array $c, string $id): array
    {
        $who = $this->roomCaller($c);
        return $this->rooms()->transfer($who, self::match(self::ROOM_ID, $id), self::str($this->json($c)->player ?? null, 64));
    }

    private function roomSettings(array $c, string $id): array
    {
        $who = $this->roomCaller($c);
        $s = $this->json($c)->settings ?? null;
        if (!$s instanceof \stdClass) {
            throw new Fail(400, 'bad_request');
        }
        return $this->rooms()->settings($who, self::match(self::ROOM_ID, $id), $s);
    }

    private function roomInvite(array $c, string $id): array
    {
        $who = $this->roomCaller($c);
        $accounts = $this->json($c)->accounts ?? null;
        if (!is_array($accounts) || !$accounts || count($accounts) > 100 || array_filter($accounts, static fn ($a) => !is_string($a) || !preg_match(Hub\Rooms::ACCOUNT, $a))) {
            throw new Fail(400, 'bad_request');
        }
        return $this->rooms()->invite($who, self::match(self::ROOM_ID, $id), $accounts);
    }

    private function roomLink(array $c, string $id): array
    {
        $who = $this->roomCaller($c);
        $b = $this->json($c);
        $uses = self::opt($b, 'uses', self::between(1, Hub\Rooms::LINK_MAX_USES));
        $expiresIn = self::opt($b, 'expiresIn', self::between(60, Hub\Rooms::LINK_MAX_SECONDS));
        return $this->rooms()->link($who, self::match(self::ROOM_ID, $id), $uses, $expiresIn);
    }

    /** Every room on this hub (oldest first, at most 200), for staff. */
    private function adminRooms(array $c): array
    {
        $this->staff($c, 'rooms');
        $type = $c['query']['type'] ?? null;
        return $this->rooms()->adminList($type === null ? null : (string) $type);
    }

    /** Closes a room at once: its members' next renewal answers 404. */
    private function adminCloseRoom(array $c): array
    {
        $who = $this->staff($c, 'rooms');
        $room = self::match(self::ROOM_ID, $this->json($c)->room ?? null);
        $this->rooms()->close($room);
        $this->staffLog($who, 'close_room', $room);
        return [];
    }
}
