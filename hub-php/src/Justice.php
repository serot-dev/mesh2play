<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub;

/**
 * Reports, verdicts and appeals, with the same rules as the Node hub (`justice.ts`, which says
 * why): what anybody says of a player is a hint for the staff; only a verdict changes anything,
 * and one found wrong gives everything back.
 */
final class Justice
{
    /** Limits shared with the Node hub (`JUSTICE_RULES`). */
    public const PER_REPORTER = 50;
    public const TOTAL = 20000;
    public const PER_ACCOUNT = 200;
    public const DETAIL = 500;
    public const TEXT = 1000;
    public const POINTS = 1000;
    public const VERDICTS = 50;
    public const BANS = 1000;
    public const BANS_MS = 60000;
    public const SIGNED_MS = 300000;

    /** What a report against a player may be. */
    public const REPORTS = ['fault', 'cheating', 'abuse', 'name', 'other'];
    public const KINDS = ['cheating', 'abuse', 'name', 'other'];

    public function __construct(private readonly Db $db, private readonly \Closure $now)
    {
    }

    /** Saying it again replaces it. */
    public function report(string $by, string $account, string $kind, string $detail, bool $standing): void
    {
        $this->db->tx(function () use ($by, $account, $kind, $detail, $standing) {
            $this->db->run('DELETE FROM m2p_said WHERE reporter = ? AND account = ? AND kind = ?', [$by, $account, $kind]);
            $this->db->upsert('m2p_said', ['reporter' => $by, 'account' => $account, 'kind' => $kind, 'detail' => $detail, 'at' => ($this->now)(), 'standing' => $standing ? 1 : 0], ['reporter', 'account', 'kind']);
        });
        // Too many: the oldest goes, those of accounts with standing last (the others are easy to make by the thousand).
        $this->trim('WHERE reporter = ?', [$by], self::PER_REPORTER);
        $this->trim('WHERE account = ?', [$account], self::PER_ACCOUNT);
        if (random_int(0, 49) === 0) {
            $this->trim('', [], self::TOTAL);
        }
    }

    private function trim(string $where, array $args, int $max): void
    {
        $over = (int) $this->db->one("SELECT COUNT(*) AS n FROM m2p_said $where", $args)['n'] - $max;
        if ($over > 0) {
            foreach ($this->db->all("SELECT id FROM m2p_said $where ORDER BY standing, id LIMIT $over", $args) as $r) {
                $this->db->run('DELETE FROM m2p_said WHERE id = ?', [$r['id']]);
            }
        }
    }

    /** What is said of each account and nobody has judged yet: those with most reports by accounts with standing first. */
    public function open(int $limit = 100): array
    {
        return $this->gathered('', [], $limit);
    }

    /** What is said of one account, still open. */
    public function about(string $account): ?array
    {
        return $this->gathered('WHERE account = ?', [$account], 1)[0] ?? null;
    }

    private function gathered(string $where, array $args, int $limit): array
    {
        $out = [];
        foreach ($this->db->all("SELECT account, COUNT(*) AS n, SUM(standing) AS s, MAX(at) AS at FROM m2p_said $where GROUP BY account ORDER BY SUM(standing) DESC, COUNT(*) DESC, MAX(at) DESC, account LIMIT $limit", $args) as $a) {
            $kinds = [];
            foreach ($this->db->all('SELECT kind, COUNT(*) AS n FROM m2p_said WHERE account = ? GROUP BY kind ORDER BY kind', [$a['account']]) as $k) {
                $kinds[$k['kind']] = (int) $k['n'];
            }
            $out[] = [
                'account' => $a['account'], 'total' => (int) $a['n'], 'standing' => (int) $a['s'], 'kinds' => $kinds, 'at' => (int) $a['at'],
                'latest' => array_map(static fn ($r) => ['by' => $r['reporter'], 'kind' => $r['kind'], 'detail' => $r['detail'], 'at' => (int) $r['at'], 'standing' => (bool) (int) $r['standing']],
                    $this->db->all('SELECT * FROM m2p_said WHERE account = ? ORDER BY at DESC, reporter LIMIT 5', [$a['account']])),
                'verdicts' => (int) $this->db->one("SELECT COUNT(*) AS n FROM m2p_verdicts WHERE account = ? AND status = 'stands'", [$a['account']])['n'],
            ];
        }
        return $out;
    }

    /** What an account says of others, still open, the oldest first (its data export). */
    public function by(string $account): array
    {
        return array_map(static fn ($r) => ['account' => $r['account'], 'kind' => $r['kind'], 'detail' => $r['detail'], 'at' => (int) $r['at']],
            $this->db->all('SELECT account, kind, detail, at FROM m2p_said WHERE reporter = ? ORDER BY id', [$account]));
    }

    /** The reports about an account were judged: they go. How many there were. */
    public function close(string $account): int
    {
        return $this->db->run('DELETE FROM m2p_said WHERE account = ?', [$account])->rowCount();
    }

    /**
     * Writes a verdict (new, or changed). It holds `points`, what it took from each key, and
     * `undone`, the receipts it undid, the newest first: to give them back if it is overturned.
     */
    public function put(\stdClass $v): void
    {
        $this->db->upsert('m2p_verdicts', ['id' => $v->id, 'account' => $v->account, 'at' => $v->at, 'status' => $v->status,
            'waiting' => isset($v->appeal) && !isset($v->answer) ? 1 : 0, 'body' => json_encode($v, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR)], ['id']);
        foreach ($this->db->all('SELECT id FROM m2p_verdicts WHERE account = ? ORDER BY at DESC, id LIMIT 100 OFFSET ' . self::VERDICTS, [$v->account]) as $old) {
            $this->db->run('DELETE FROM m2p_verdicts WHERE id = ?', [$old['id']]);
        }
    }

    /** A verdict, to change it inside a transaction. */
    public function verdict(string $id): ?\stdClass
    {
        $r = $this->db->one('SELECT body FROM m2p_verdicts WHERE id = ?' . $this->db->forUpdate(), [$id]);
        return $r ? json_decode($r['body'], false) : null;
    }

    /**
     * The verdicts, the newest first: of one account, or those with an appeal nobody answered.
     * @return list<\stdClass>
     */
    public function list(?string $account, bool $waiting, int $limit = 100): array
    {
        $where = implode(' AND ', array_filter([$account !== null ? 'account = ?' : '', $waiting ? 'waiting = 1' : '']));
        return array_map(static fn ($r) => json_decode($r['body'], false),
            $this->db->all('SELECT body FROM m2p_verdicts' . ($where ? " WHERE $where" : '') . " ORDER BY at DESC, id LIMIT $limit", $account !== null ? [$account] : []));
    }

    /** A verdict as the staff sees it; `$own`: as the player it is about does (not who decided). */
    public static function view(\stdClass $v, bool $own = false): \stdClass
    {
        $v = clone $v;
        unset($v->points);
        $v->undone = count($v->undone);
        if ($own) {
            $v->by = '';
            if (isset($v->answer)) {
                $v->answer = clone $v->answer;
                $v->answer->by = '';
            }
        }
        return $v;
    }

    public function erase(string $account): void
    {
        $this->db->run('DELETE FROM m2p_said WHERE reporter = ? OR account = ?', [$account, $account]);
        $this->db->run('DELETE FROM m2p_verdicts WHERE account = ?', [$account]);
    }

    /** How a device key is written in the signed list of who may not play (`GET /v1/bans`). */
    public static function banMark(string $key): string
    {
        return substr(hash('sha256', "m2p.ban|$key"), 0, 32);
    }
}
