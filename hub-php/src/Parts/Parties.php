<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub\Parts;

use Mesh2Play\Hub\Fail;

/** Parties: a group that plays together, with its own room, and queues together. */
trait Parties
{
    /** @return list<array{0:string,1:string,2:callable}> */
    private function partiesRoutes(): array
    {
        return [
            ['POST', '/party', fn ($c) => $this->partyCreate($c)],
            ['GET', '/party', fn ($c) => $this->partyGet($c)],
            ['POST', '/party/invite', fn ($c) => $this->partyInvite($c)],
            ['POST', '/party/join', fn ($c) => $this->partyJoin($c)],
            ['POST', '/party/leave', fn ($c) => $this->partyLeave($c)],
            ['POST', '/party/kick', fn ($c) => $this->partyKick($c)],
            ['POST', '/party/lead', fn ($c) => $this->partyLead($c)],
        ];
    }

    private function myParty(string $account): ?array
    {
        $m = $this->db->one('SELECT party FROM m2p_party_members WHERE account = ?', [$account]);
        return $m ? $this->partyById($m['party']) : null;
    }

    private function partyById(string $id): ?array
    {
        $p = $this->db->one('SELECT * FROM m2p_parties WHERE id = ?', [$id]);
        if (!$p) {
            return null;
        }
        $members = array_column($this->db->all('SELECT account FROM m2p_party_members WHERE party = ? ORDER BY pos', [$id]), 'account');
        return ['id' => $p['id'], 'leader' => $p['leader'], 'members' => $members, 'max' => (int) $p['max_size'], 'room' => 'party:' . $p['id']];
    }

    private function partyLeave(array $c): array
    {
        $this->leaveParty($this->authed($c)['id']);
        return ['ok' => true];
    }

    /** Leaves the current party: the next member leads; an empty party is gone. Any change cancels its queue ticket. */
    private function leaveParty(string $account, ?string $only = null): void
    {
        $this->db->tx(function () use ($account, $only) {
            // Locking reads only: on MySQL a plain read would fix the transaction's snapshot, and a
            // kick could then see the player in this party after they had joined another one (and
            // take them out of that one), or two last members could each see the other still there.
            $lock = $this->db->driver === 'sqlite' ? '' : ' FOR UPDATE';
            $m = $this->db->one("SELECT party FROM m2p_party_members WHERE account = ?$lock", [$account]);
            if (!$m || ($only !== null && $m['party'] !== $only)) {
                return; // not in a party, or (a kick) no longer in that one
            }
            $id = $m['party'];
            $p = $this->db->one("SELECT id, leader FROM m2p_parties WHERE id = ?$lock", [$id]);
            $members = array_column($this->db->all("SELECT account FROM m2p_party_members WHERE party = ? ORDER BY pos$lock", [$id]), 'account');
            if (!$p || !in_array($account, $members, true)) {
                return;
            }
            $this->unqueue($p['leader']);
            $this->db->run('DELETE FROM m2p_party_members WHERE account = ? AND party = ?', [$account, $id]);
            $rest = array_values(array_diff($members, [$account]));
            if (!$rest) {
                $this->db->run('DELETE FROM m2p_parties WHERE id = ?', [$id]);
                $this->db->run('DELETE FROM m2p_messages WHERE party = ?', [$id]);
                $this->db->run('DELETE FROM m2p_party_invites WHERE party = ?', [$id]);
            } elseif ($p['leader'] === $account) {
                $this->db->run('UPDATE m2p_parties SET leader = ? WHERE id = ?', [$rest[0], $id]);
            }
        });
    }

    private function leaderParty(string $account): array
    {
        $p = $this->myParty($account) ?? throw new Fail(404, 'not_found');
        if ($p['leader'] !== $account) {
            throw new Fail(403, 'forbidden');
        }
        return $p;
    }

    private function partyCreate(array $c): array
    {
        $a = $this->authed($c);
        $b = $this->json($c);
        $max = $b->max ?? 5;
        if (!is_int($max) || $max < 2 || $max > 40) {
            throw new Fail(400, 'bad_request');
        }
        $id = bin2hex(random_bytes(8));
        $this->db->tx(function () use ($a, $id, $max) {
            $this->leaveParty($a['id']);
            $this->db->run('INSERT INTO m2p_parties (id, leader, max_size) VALUES (?, ?, ?)', [$id, $a['id'], $max]);
            $this->db->run('INSERT INTO m2p_party_members (account, party, pos) VALUES (?, ?, ?)', [$a['id'], $id, $this->nextPos()]);
        });
        return $this->partyById($id);
    }

    /** Join order (the next leader is the member who joined first). */
    private function nextPos(): int
    {
        return (int) ($this->db->one('SELECT MAX(pos) AS m FROM m2p_party_members')['m'] ?? 0) + 1;
    }

    private function partyGet(array $c): array
    {
        $a = $this->authed($c);
        $p = $this->myParty($a['id']);
        $rows = $this->db->all('SELECT i.party, p.leader FROM m2p_party_invites i JOIN m2p_parties p ON p.id = i.party WHERE i.account = ? AND i.at > ? ORDER BY i.at, i.party', [$a['id'], $this->now() - self::INVITE_TTL]);
        return ['party' => $p, 'invites' => array_map(static fn ($r) => ['party' => $r['party'], 'from' => $r['leader']], $rows)];
    }

    private function partyInvite(array $c): array
    {
        $a = $this->authed($c);
        $to = self::str($this->json($c)->to ?? null, 36);
        $p = $this->leaderParty($a['id']);
        $target = $this->db->one('SELECT banned, banned_until FROM m2p_accounts WHERE id = ?', [$to]);
        // A block, an unknown or banned account, or yourself: all look the same.
        if ($to === $a['id'] || !$target || $this->bannedRow($target) || $this->anyBlocked([$a['id']], [$to])) {
            throw new Fail(404, 'not_found');
        }
        if (random_int(0, 99) === 0) {
            $this->db->run('DELETE FROM m2p_party_invites WHERE at <= ?', [$this->now() - self::INVITE_TTL]); // everyone's, now and then
        }
        $this->db->tx(function () use ($to, $p) {
            $this->db->run('DELETE FROM m2p_party_invites WHERE account = ? AND at <= ?', [$to, $this->now() - self::INVITE_TTL]);
            $mine = $this->db->one('SELECT 1 FROM m2p_party_invites WHERE account = ? AND party = ?', [$to, $p['id']]);
            if (!$mine && (int) $this->db->one('SELECT COUNT(*) AS n FROM m2p_party_invites WHERE account = ?', [$to])['n'] >= 20) {
                throw new Fail(409, 'limit_reached');
            }
            $this->db->upsert('m2p_party_invites', ['account' => $to, 'party' => $p['id'], 'at' => $this->now()], ['account', 'party']);
        });
        return ['ok' => true];
    }

    private function partyJoin(array $c): array
    {
        $a = $this->authed($c);
        $id = self::str($this->json($c)->id ?? null, 36);
        return $this->db->tx(function () use ($a, $id) {
            // Lock the party before reading anything: on MySQL a read before the lock would see an
            // older snapshot, and two players could take the last place.
            $this->db->lockRows('m2p_parties', 'id', [$id]);
            $inv = $this->db->one('SELECT at FROM m2p_party_invites WHERE account = ? AND party = ?', [$a['id'], $id]);
            $p = $this->partyById($id);
            if (!$inv || (int) $inv['at'] <= $this->now() - self::INVITE_TTL || !$p) {
                throw new Fail(404, 'not_found');
            }
            if (count($p['members']) >= $p['max']) {
                throw new Fail(409, 'limit_reached');
            }
            $this->db->run('DELETE FROM m2p_party_invites WHERE account = ? AND party = ?', [$a['id'], $id]);
            $this->leaveParty($a['id']);
            $p = $this->partyById($id) ?? throw new Fail(404, 'not_found'); // it may have been our own, now empty
            $this->unqueue($p['leader']);
            $this->db->run('INSERT INTO m2p_party_members (account, party, pos) VALUES (?, ?, ?)', [$a['id'], $id, $this->nextPos()]);
            return $this->partyById($id);
        });
    }

    private function partyKick(array $c): array
    {
        $a = $this->authed($c);
        $member = self::str($this->json($c)->member ?? null, 36);
        $p = $this->leaderParty($a['id']);
        if ($member === $a['id'] || !in_array($member, $p['members'], true)) {
            throw new Fail(404, 'not_found');
        }
        $this->leaveParty($member, $p['id']); // only from this party, if they moved on meanwhile
        return $this->partyById($p['id']);
    }

    private function partyLead(array $c): array
    {
        $a = $this->authed($c);
        $member = self::str($this->json($c)->member ?? null, 36);
        $p = $this->leaderParty($a['id']);
        if (!in_array($member, $p['members'], true)) {
            throw new Fail(404, 'not_found');
        }
        $this->db->tx(function () use ($a, $member, $p) {
            // Under the lock: the new leader must still be a member, and we still the leader.
            $this->db->lockRows('m2p_parties', 'id', [$p['id']]);
            $now = $this->partyById($p['id']);
            if (!$now || $now['leader'] !== $a['id'] || !in_array($member, $now['members'], true)) {
                throw new Fail(404, 'not_found');
            }
            $this->unqueue($now['leader']);
            $this->db->run('UPDATE m2p_parties SET leader = ? WHERE id = ?', [$member, $p['id']]);
        });
        return $this->partyById($p['id']);
    }
}
