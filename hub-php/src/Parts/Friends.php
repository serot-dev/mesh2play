<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub\Parts;

use Mesh2Play\Hub\Fail;

/**
 * Friends, blocks, and invitations to a room.
 * Room invites: one per pair (a new one replaces it), 10 minutes, only between friends (so a
 * block or an unfriend hides them at once). Same rules as the Node hub.
 */
trait Friends
{
    private const FRIEND_LIMITS = ['friends' => 1000, 'pending_out' => 100, 'pending_in' => 500, 'blocked' => 1000];

    private const INVITE_TTL = 600000;

    /** @return list<array{0:string,1:string,2:callable}> */
    private function friendsRoutes(): array
    {
        return [
            ['GET', '/friends', fn ($c) => $this->friendList($this->authed($c)['id'])],
            ['POST', '/invites', fn ($c) => $this->invite($c)],
            ['GET', '/invites', fn ($c) => $this->inviteList($c)],
            ['DELETE', '/invites/([\w-]{1,36})', fn ($c, $from) => $this->inviteDismiss($c, $from)],
            ['POST', '/friends/([\w-]{1,36})', fn ($c, $id) => $this->friendRequest($c, $id)],
            ['DELETE', '/friends/([\w-]{1,36})', fn ($c, $id) => $this->friendRemove($c, $id)],
            ['POST', '/friends/([\w-]{1,36})/block', fn ($c, $id) => $this->friendBlock($c, $id)],
        ];
    }

    private function areFriends(string $a, string $b): bool
    {
        return (bool) $this->db->one("SELECT 1 FROM m2p_friends WHERE a = ? AND b = ? AND status = 'friends'", [$a, $b]);
    }

    private function friendList(string $id): array
    {
        $rows = $this->db->all('SELECT b, status FROM m2p_friends WHERE a = ? ORDER BY b', [$id]);
        return ['friends' => array_map(static fn ($r) => ['account' => $r['b'], 'status' => $r['status']], $rows)];
    }

    private function setFriend(string $a, string $b, ?string $status): void
    {
        if ($status) {
            $this->db->upsert('m2p_friends', ['a' => $a, 'b' => $b, 'status' => $status], ['a', 'b']);
        } else {
            $this->db->run('DELETE FROM m2p_friends WHERE a = ? AND b = ?', [$a, $b]);
        }
    }

    private function friendStatus(string $a, string $b): ?string
    {
        return $this->db->one('SELECT status FROM m2p_friends WHERE a = ? AND b = ?', [$a, $b])['status'] ?? null;
    }

    private function friendCount(string $a, string $status): int
    {
        return (int) $this->db->one('SELECT COUNT(*) AS n FROM m2p_friends WHERE a = ? AND status = ?', [$a, $status])['n'];
    }

    private function friendRequest(array $c, string $other): array
    {
        $a = $this->authed($c);
        $target = $this->db->one('SELECT banned, banned_until FROM m2p_accounts WHERE id = ?', [$other]);
        $mine = $this->friendStatus($a['id'], $other);
        $theirs = $this->friendStatus($other, $a['id']);
        // A block looks exactly like an unknown account: the blocked player learns nothing.
        if ($other === $a['id'] || !$target || $this->bannedRow($target) || $theirs === 'blocked' || $mine === 'blocked') {
            throw new Fail(404, 'not_found');
        }
        $this->db->tx(function () use ($a, $other) {
            // Read again under a lock on both accounts: crossing requests cannot interleave.
            $this->db->lockRows('m2p_accounts', 'id', [$a['id'], $other]);
            $mine = $this->friendStatus($a['id'], $other);
            $theirs = $this->friendStatus($other, $a['id']);
            if ($theirs === 'blocked' || $mine === 'blocked') {
                throw new Fail(404, 'not_found');
            }
            if ($mine === 'friends' || $mine === 'pending_out') {
                return;
            }
            if ($theirs === 'pending_out') {
                if ($this->friendCount($a['id'], 'friends') >= self::FRIEND_LIMITS['friends'] || $this->friendCount($other, 'friends') >= self::FRIEND_LIMITS['friends']) {
                    throw new Fail(409, 'limit_reached');
                }
                $this->setFriend($a['id'], $other, 'friends');
                $this->setFriend($other, $a['id'], 'friends');
            } else {
                if ($this->friendCount($a['id'], 'pending_out') >= self::FRIEND_LIMITS['pending_out'] || $this->friendCount($other, 'pending_in') >= self::FRIEND_LIMITS['pending_in']) {
                    throw new Fail(409, 'limit_reached');
                }
                $this->setFriend($a['id'], $other, 'pending_out');
                $this->setFriend($other, $a['id'], 'pending_in');
            }
        });
        return $this->friendList($a['id']);
    }

    /** Blocks an account: removes any link and hides you from its requests. */
    private function friendBlock(array $c, string $other): array
    {
        $a = $this->authed($c);
        if ($other === $a['id'] || !$this->db->one('SELECT 1 FROM m2p_accounts WHERE id = ?', [$other])) {
            throw new Fail(404, 'not_found');
        }
        $this->db->tx(function () use ($a, $other) {
            $this->db->lockRows('m2p_accounts', 'id', [$a['id'], $other]);
            if ($this->friendStatus($a['id'], $other) !== 'blocked' && $this->friendCount($a['id'], 'blocked') >= self::FRIEND_LIMITS['blocked']) {
                throw new Fail(409, 'limit_reached');
            }
            $this->setFriend($a['id'], $other, 'blocked');
            if ($this->friendStatus($other, $a['id']) !== 'blocked') {
                $this->setFriend($other, $a['id'], null);
            }
        });
        return $this->friendList($a['id']);
    }

    /** Unfriends, cancels or declines a request, or unblocks. */
    private function friendRemove(array $c, string $other): array
    {
        $a = $this->authed($c);
        $this->db->tx(function () use ($a, $other) {
            $this->db->lockRows('m2p_accounts', 'id', [$a['id'], $other]);
            $mine = $this->friendStatus($a['id'], $other);
            $this->setFriend($a['id'], $other, null);
            if ($mine !== 'blocked' && $this->friendStatus($other, $a['id']) !== 'blocked') {
                $this->setFriend($other, $a['id'], null);
            }
        });
        return $this->friendList($a['id']);
    }

    private function anyBlocked(array $a, array $b): bool
    {
        $ia = implode(',', array_fill(0, count($a), '?'));
        $ib = implode(',', array_fill(0, count($b), '?'));
        return (bool) $this->db->one("SELECT 1 FROM m2p_friends WHERE status = 'blocked' AND ((a IN ($ia) AND b IN ($ib)) OR (a IN ($ib) AND b IN ($ia)))", [...$a, ...$b, ...$b, ...$a]);
    }

    private function invite(array $c): array
    {
        $a = $this->authed($c);
        $b = $this->json($c);
        $to = self::str($b->to ?? null, 36);
        $room = self::match(self::ROOM, $b->room ?? null);
        // Not a friend looks like an unknown account, as with friend requests.
        if ($this->friendStatus($a['id'], $to) !== 'friends') {
            throw new Fail(404, 'not_found');
        }
        $this->db->run('DELETE FROM m2p_invites WHERE at < ?', [$this->now() - self::INVITE_TTL]);
        $this->db->upsert('m2p_invites', ['to_acc' => $to, 'from_acc' => $a['id'], 'room' => $room, 'at' => $this->now()], ['to_acc', 'from_acc']);
        return ['ok' => true];
    }

    private function inviteList(array $c): array
    {
        $a = $this->authed($c);
        $rows = $this->db->all(
            "SELECT i.from_acc, i.room, i.at FROM m2p_invites i JOIN m2p_friends f ON f.a = i.to_acc AND f.b = i.from_acc AND f.status = 'friends'
             WHERE i.to_acc = ? AND i.at > ? ORDER BY i.at DESC, i.from_acc",
            [$a['id'], $this->now() - self::INVITE_TTL],
        );
        return ['invites' => array_map(static fn ($r) => ['from' => $r['from_acc'], 'room' => $r['room'], 'at' => (int) $r['at']], $rows)];
    }

    private function inviteDismiss(array $c, string $from): array
    {
        $a = $this->authed($c);
        $this->db->run('DELETE FROM m2p_invites WHERE to_acc = ? AND from_acc = ?', [$a['id'], $from]);
        return ['ok' => true];
    }
}
