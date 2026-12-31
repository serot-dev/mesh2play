<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub\Parts;

use Mesh2Play\Hub\Fail;
use Mesh2Play\Hub\Retry;

/**
 * Matchmaking: one ticket per account, or per party; close skills meet.
 * One ticket per account (a party queues as one ticket); 30 s without a poll and it leaves the
 * queue; a match is shown for 2 min. Players may be 100 apart in skill, widening by 10 per
 * second the oldest has waited. Same rules as the Node hub.
 */
trait Matchmaking
{
    private const MATCH_IDLE = 30000;

    private const MATCH_KEEP = 120000;

    /** @return list<array{0:string,1:string,2:callable}> */
    private function matchmakingRoutes(): array
    {
        return [
            ['POST', '/match', fn ($c) => $this->matchJoin($c)],
            ['GET', '/match', fn ($c) => $this->matchPoll($c)],
            ['DELETE', '/match', fn ($c) => $this->matchLeave($c)],
        ];
    }

    /** Takes an account out of any queue (with its whole party ticket, if it was in one). */
    private function matchLeave(array $c): array
    {
        $this->unqueue($this->authed($c)['id']);
        return ['ok' => true];
    }

    private function unqueue(string $account): void
    {
        $row = $this->db->one('SELECT ticket FROM m2p_tickets WHERE account = ?', [$account]);
        if ($row) {
            $this->db->run('DELETE FROM m2p_tickets WHERE ticket = ?', [$row['ticket']]);
        }
    }

    private function matchJoin(array $c): array
    {
        $a = $this->authed($c);
        $b = $this->json($c);
        $queue = self::match(self::ROOM, $b->queue ?? null);
        $size = $b->size ?? null;
        $skill = $b->skill ?? 0;
        $withParty = $b->party ?? null;
        if (!is_int($size) || $size < 2 || $size > 64 || !is_int($skill) || $skill < 0 || $skill > 1000000 || ($withParty !== null && $withParty !== true)) {
            throw new Fail(400, 'bad_request');
        }
        $members = [$a['id']];
        if ($withParty) {
            // The leader queues the whole party.
            $p = $this->myParty($a['id']) ?? throw new Fail(404, 'not_found');
            if ($p['leader'] !== $a['id']) {
                throw new Fail(403, 'forbidden');
            }
            if (count($p['members']) > $size) {
                throw new Fail(400, 'bad_request');
            }
            $members = $p['members'];
        }
        $t = $this->now();
        $this->db->tx(function () use ($a, $members, $queue, $size, $skill, $t) {
            $this->db->run('DELETE FROM m2p_tickets WHERE (room IS NULL AND seen < ?) OR (room IS NOT NULL AND matched < ?)', [$t - self::MATCH_IDLE, $t - self::MATCH_KEEP]);
            foreach ($members as $m) {
                $this->unqueue($m);
            }
            foreach ($members as $m) {
                $this->db->run('INSERT INTO m2p_tickets (account, ticket, queue, size, skill, joined, seen) VALUES (?, ?, ?, ?, ?, ?, ?)', [$m, $a['id'], $queue, $size, $skill, $t, $t]);
            }
        });
        $this->tryMatch($queue, $size);
        return $this->ticketView($a['id']);
    }

    private function matchPoll(array $c): array
    {
        $a = $this->authed($c);
        $row = $this->db->one('SELECT ticket, queue, size, room FROM m2p_tickets WHERE account = ?', [$a['id']]);
        if ($row && $row['room'] === null) {
            $this->db->run('UPDATE m2p_tickets SET seen = ? WHERE ticket = ?', [$this->now(), $row['ticket']]);
            $this->tryMatch($row['queue'], (int) $row['size']);
        }
        return $this->ticketView($a['id']);
    }

    /** Tickets still waiting in a queue, oldest first (polled in the last 30 s), each with its members. */
    private function waitingIn(string $queue, int $size): array
    {
        $rows = $this->db->all('SELECT account, ticket, skill, joined FROM m2p_tickets WHERE room IS NULL AND queue = ? AND size = ? AND seen > ? ORDER BY joined, ticket, account', [$queue, $size, $this->now() - self::MATCH_IDLE]);
        $tickets = [];
        foreach ($rows as $r) {
            $tickets[$r['ticket']] ??= ['id' => $r['ticket'], 'skill' => (int) $r['skill'], 'joined' => (int) $r['joined'], 'members' => []];
            $tickets[$r['ticket']]['members'][] = $r['account'];
        }
        return array_values($tickets);
    }

    /**
     * Forms every match it can: each waiting ticket, oldest first, takes the next ones within its
     * skill window that fit (a party counts all its members) and that nobody in the group blocked.
     * A ticket nobody is close to never holds up the others.
     */
    private function tryMatch(string $queue, int $size): void
    {
        $this->db->tx(function () use ($queue, $size) {
            $list = $this->waitingIn($queue, $size);
            for ($i = 0; $i < count($list); $i++) {
                $first = $list[$i];
                $window = 100 + intdiv($this->now() - $first['joined'], 1000) * 10;
                $group = [$first['id']];
                $players = $first['members'];
                foreach (array_slice($list, $i + 1) as $t) {
                    if (count($players) === $size) {
                        break;
                    }
                    if (count($players) + count($t['members']) > $size || abs($t['skill'] - $first['skill']) > $window || $this->anyBlocked($t['members'], $players)) {
                        continue;
                    }
                    $group[] = $t['id'];
                    $players = [...$players, ...$t['members']];
                }
                if (count($players) < $size) {
                    continue;
                }
                sort($players, SORT_STRING);
                $room = 'match:' . bin2hex(random_bytes(8));
                $in = implode(',', array_fill(0, count($group), '?'));
                // Only tickets still waiting: a concurrent request that matched one of them makes this retry.
                $n = $this->db->run("UPDATE m2p_tickets SET room = ?, players = ?, matched = ? WHERE room IS NULL AND ticket IN ($in)", [$room, json_encode($players), $this->now(), ...$group])->rowCount();
                if ($n !== count($players)) {
                    throw new Retry();
                }
                $list = array_values(array_filter($list, fn ($t) => !in_array($t['id'], $group, true)));
                $i = -1; // start again from the oldest left
            }
        });
    }

    private function ticketView(string $account): array
    {
        $t = $this->db->one('SELECT * FROM m2p_tickets WHERE account = ?', [$account]);
        if (!$t || ($t['room'] !== null && (int) $t['matched'] < $this->now() - self::MATCH_KEEP)) {
            return ['status' => 'none'];
        }
        if ($t['room'] !== null) {
            return ['status' => 'matched', 'queue' => $t['queue'], 'room' => $t['room'], 'players' => json_decode($t['players'], true)];
        }
        $waiting = array_sum(array_map(fn ($x) => count($x['members']), $this->waitingIn($t['queue'], (int) $t['size'])));
        return ['status' => 'waiting', 'queue' => $t['queue'], 'size' => (int) $t['size'], 'waiting' => $waiting, 'since' => (int) $t['joined']];
    }
}
