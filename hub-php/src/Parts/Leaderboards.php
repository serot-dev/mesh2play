<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub\Parts;

/** Leaderboards: a final `score` receipt puts its player on one. */
trait Leaderboards
{
    /** @return list<array{0:string,1:string,2:callable}> */
    private function leaderboardsRoutes(): array
    {
        return [
            ['GET', '/leaderboards/([^/]{1,64})', fn ($c, $id) => $this->leaderboard($c, $id)],
        ];
    }

    /** A board where the lowest score wins (`lower_is_better`, as the Node hub's `lowerIsBetter`). */
    private function ascending(string $board): bool
    {
        return $this->boardIn($board, 'lower_is_better');
    }

    /** A board that adds up (`sum_boards`, as the Node hub's `sumBoards`). */
    private function summed(string $board): bool
    {
        return $this->boardIn($board, 'sum_boards');
    }

    private function boardIn(string $board, string $option): bool
    {
        return self::listed($this->cfg[$option] ?? [], $board);
    }

    /** A `score` receipt, on its leaderboard: its player's, whichever of its devices it played on. */
    private function scoreOf(string $id, string $player, \stdClass $r): void
    {
        $board = $r->data->board ?? null;
        $score = $r->data->score ?? null;
        if (($r->kind ?? '') === 'score' && is_string($board) && strlen($board) <= 64 && is_int($score)) {
            $this->db->tx(function () use ($id, $board, $player, $score) {
                // (A row nobody reads until it has a score: what makes two at once take turns.)
                $none = $this->summed($board) ? 0 : ($this->ascending($board) ? PHP_INT_MAX : -PHP_INT_MAX);
                $this->db->upsert('m2p_boards', ['board' => $board, 'player' => $player, 'score' => $none], ['board', 'player'], []);
                $was = (int) $this->db->one('SELECT score FROM m2p_boards WHERE board = ? AND player = ?' . $this->db->forUpdate(), [$board, $player])['score'];
                $was = $was === $none ? null : $was;
                $this->putScore($board, $player, $this->scored($board, $was, $score));
                $this->economy()->note($id, $player, [], ['name' => $board, 'player' => $player, 'score' => $score, 'was' => $was]);
            });
        }
    }

    /** What a leaderboard shows for a player that had `$was` (null: nothing) after one more score (as in the Node hub). */
    private function scored(string $board, ?int $was, int $s): ?int
    {
        if (!$this->summed($board)) {
            return $was === null ? $s : ($this->ascending($board) ? min($was, $s) : max($was, $s));
        }
        // Adds up: a whole number from 1 to 10^12, the total never past 2^53 - 1.
        return $s >= 1 && $s <= 1_000_000_000_000 && ($was ?? 0) + $s <= 9007199254740991 ? ($was ?? 0) + $s : $was;
    }

    private function putScore(string $board, string $player, ?int $score): void
    {
        if ($score === null) {
            $this->db->run('DELETE FROM m2p_boards WHERE board = ? AND player = ?', [$board, $player]);
        } else {
            $this->db->upsert('m2p_boards', ['board' => $board, 'player' => $player, 'score' => $score], ['board', 'player']);
        }
    }

    private function leaderboard(array $c, string $id): array
    {
        $a = $this->authed($c);
        $limit = min(100, max(1, self::qInt($c['query'], 'limit', 20)));
        [$order, $better] = $this->ascending($id) ? ['ASC', '<'] : ['DESC', '>'];
        $rows = $this->db->all("SELECT player, score FROM m2p_boards WHERE board = ? ORDER BY score $order, player ASC LIMIT $limit", [$id]);
        // The name of each one's first character.
        $names = [];
        if ($rows) {
            $marks = implode(',', array_fill(0, count($rows), '?'));
            foreach ($this->db->all("SELECT account, name FROM m2p_characters WHERE account IN ($marks) ORDER BY account, pos", array_column($rows, 'player')) as $r) {
                $names[$r['account']] ??= $r['name'];
            }
        }
        $out = ['entries' => array_map(static fn ($r) => ['player' => $r['player'], 'score' => (int) $r['score'], ...(isset($names[$r['player']]) ? ['name' => $names[$r['player']]] : [])], $rows)];
        // Where the one that asks is, on the list or not.
        $mine = $this->db->one('SELECT score FROM m2p_boards WHERE board = ? AND player = ?', [$id, $a['id']]);
        if ($mine) {
            $s = (int) $mine['score'];
            $before = $this->db->one("SELECT COUNT(*) AS n FROM m2p_boards WHERE board = ? AND (score $better ? OR (score = ? AND player < ?))", [$id, $s, $s, $a['id']]);
            $out['mine'] = ['score' => $s, 'place' => (int) $before['n'] + 1];
        }
        return $out;
    }
}
