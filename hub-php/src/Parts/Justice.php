<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub\Parts;

use Mesh2Play\Hub;
use Mesh2Play\Hub\Canonical;
use Mesh2Play\Hub\Fail;

/** Justice: reports, verdicts, appeals, and the signed list of who may not play. */
trait Justice
{
    private ?Hub\Justice $justice = null;

    /** @return list<array{0:string,1:string,2:callable}> */
    private function justiceRoutes(): array
    {
        return [
            ['GET', '/admin/reports', fn ($c) => $this->adminReports($c)],
            ['POST', '/admin/verdict', fn ($c) => $this->adminVerdict($c)],
            ['GET', '/admin/verdicts', fn ($c) => $this->adminVerdicts($c)],
            ['POST', '/admin/appeal', fn ($c) => $this->adminAppeal($c)],
            ['POST', '/reports', fn ($c) => $this->report($c)],
            ['POST', '/appeals', fn ($c) => $this->appeal($c)],
            ['GET', '/bans', fn ($c) => $this->bans($c)],
        ];
    }

    private function justice(): Hub\Justice
    {
        return $this->justice ??= new Hub\Justice($this->db, fn () => $this->now());
    }

    /**
     * What is said of a player: `agree` gives reputation, from accounts with standing (it is
     * conferred from the operator's trusted nodes outward, one opinion per account and node).
     * Anything against it takes nothing: it is kept for the staff, who judge.
     */
    private function report(array $c): array
    {
        $a = $this->member($c);
        $b = $this->json($c);
        $player = self::str($b->player ?? null, 64);
        $kind = $b->kind ?? null;
        if ($kind !== 'agree' && !in_array($kind, Hub\Justice::REPORTS, true)) {
            throw new Fail(400, 'bad_request');
        }
        $detail = self::optionalText($b->detail ?? null, Hub\Justice::DETAIL);
        $about = $this->db->one('SELECT id FROM m2p_accounts WHERE id = ? UNION SELECT account AS id FROM m2p_keys WHERE pk = ?', [$player, $player])['id'] ?? null;
        if ($about === $a['id']) {
            throw new Fail(403, 'forbidden'); // nobody rates themselves
        }
        $standing = false;
        foreach (array_column($this->db->all('SELECT pk FROM m2p_keys WHERE account = ? AND retired IS NULL', [$a['id']]), 'pk') as $k) {
            $standing = $standing || $this->eligibleKey($k);
        }
        if ($kind === 'agree') {
            self::match(self::HEX64, $player);
            // Only what counts is kept: any account could otherwise write a row for each key it makes up.
            $counts = $standing && $about !== null;
            $this->db->tx(function () use ($a, $player, $counts) {
                $this->db->lockRows('m2p_accounts', 'id', [$a['id']]);
                $had = $this->db->run('DELETE FROM m2p_reports WHERE reporter = ? AND node = ? AND value > 0', [$a['id'], $player])->rowCount() > 0;
                if ($counts) {
                    $this->db->upsert('m2p_reports', ['reporter' => $a['id'], 'node' => $player, 'value' => 1], ['reporter', 'node']);
                }
                if ($had !== $counts) {
                    $this->db->upsert('m2p_reputation', ['node' => $player, 'score' => 0], ['node'], []);
                    $this->db->run('UPDATE m2p_reputation SET score = CASE WHEN score + ? > 10000 THEN 10000 ELSE score + ? END WHERE node = ?', [$counts ? 1 : -1, $counts ? 1 : -1, $player]);
                }
            });
            return ['recorded' => $counts];
        }
        if ($about === null) {
            return ['recorded' => false];
        }
        $this->justice()->report($a['id'], $about, $kind, $detail, $standing);
        return ['recorded' => true];
    }

    /**
     * Appeals: signed with a device key of the account, as a banned player cannot sign in. It answers
     * with the verdicts about it and why; with `verdict` and `text`, that one is appealed first (once).
     */
    private function appeal(array $c): array
    {
        $b = $this->json($c);
        $key = self::match(self::HEX64, $b->key ?? null);
        $at = self::int($b->at ?? null);
        $sig = self::str($b->sig ?? null, 256);
        $verdict = property_exists($b, 'verdict') ? self::str($b->verdict, 32) : null;
        $text = property_exists($b, 'text') ? self::cleanText($b->text, Hub\Justice::TEXT) : null;
        if (($verdict === null) !== ($text === null)) {
            throw new Fail(400, 'bad_request');
        }
        $id = $this->db->one('SELECT account FROM m2p_keys WHERE pk = ?', [$key])['account'] ?? null;
        $signed = (object) ['t' => 'm2p.appeal', 'at' => $at, 'verdict' => $verdict ?? '', 'text' => $verdict === null ? '' : $b->text];
        if ($id === null || abs($this->now() - $at) > Hub\Justice::SIGNED_MS || !Canonical::verify($key, $signed, $sig)) {
            throw new Fail(401, 'unauthorized');
        }
        if ($verdict !== null) {
            $this->db->tx(function () use ($id, $verdict, $text) {
                $v = $this->justice()->verdict($verdict);
                if (!$v || $v->account !== $id) {
                    throw new Fail(404, 'not_found');
                }
                if (isset($v->appeal) || $v->status !== 'stands') {
                    throw new Fail(409, 'conflict');
                }
                $v->appeal = (object) ['text' => $text, 'at' => $this->now()];
                $this->justice()->put($v);
            });
        }
        return ['verdicts' => array_map(static fn ($v) => Hub\Justice::view($v, true), $this->justice()->list($id, false))];
    }

    /**
     * Who may not play, signed: players pass it on, so it reaches those who cannot ask the hub.
     * Marks, not keys: it tells nothing to whoever does not know a key already. `have`: the time
     * of the list the client has; the names are left out while they are the same.
     */
    private function bans(array $c): array
    {
        $have = self::qInt($c['query'], 'have', 0);
        $t = $this->now();
        $was = json_decode((string) ($this->db->one("SELECT v FROM m2p_kv WHERE k = 'bans'")['v'] ?? ''), false);
        // (Read from the database: the status kept in memory may be two seconds old.)
        $changed = (int) self::statusOf((string) ($this->db->one("SELECT v FROM m2p_kv WHERE k = 'status'")['v'] ?? ''))['bans'];
        if (!$was || $changed > $was->at || $t - $was->at >= Hub\Justice::BANS_MS) {
            $rows = $this->db->all('SELECT k.pk, a.banned_until FROM m2p_accounts a JOIN m2p_keys k ON k.account = a.id AND k.retired IS NULL WHERE a.banned = 1 AND (a.banned_until = 0 OR a.banned_until > ?) ORDER BY a.banned_at DESC, a.id, k.pk LIMIT ' . Hub\Justice::BANS, [$t]);
            $list = array_map(static fn ($r) => [Hub\Justice::banMark($r['pk']), (int) $r['banned_until']], $rows);
            sort($list);
            $at = max($t, $changed, ($was->at ?? 0) + 1);
            $sig = bin2hex(sodium_crypto_sign_detached(Canonical::encode((object) ['t' => 'm2p.bans', 'at' => $at, 'bans' => $list]), sodium_crypto_sign_secretkey($this->hubKeyPair())));
            $was = (object) ['at' => $at, 'bans' => $list, 'sig' => $sig, 'since' => $was && $was->bans == $list ? $was->since : $at];
            $this->db->upsert('m2p_kv', ['k' => 'bans', 'v' => json_encode($was)], ['k']);
        }
        return $have >= $was->since && $have <= $was->at ? ['at' => $was->at, 'sig' => $was->sig] : ['at' => $was->at, 'bans' => $was->bans, 'sig' => $was->sig];
    }

    /** Bans an account (until a time, or until lifted) or lifts it. */
    private function setBan(array $who, string $id, bool $banned, int $until = 0): void
    {
        $this->db->run('UPDATE m2p_accounts SET banned = ?, banned_until = ?, banned_at = ? WHERE id = ?', [$banned ? 1 : 0, $banned ? $until : 0, $banned ? $this->now() : 0, $id]);
        if ($banned) {
            $this->kickAccount($id); // sessions, edge tickets and seats
        } else {
            $this->db->run('UPDATE m2p_accounts SET sv = sv + 1 WHERE id = ?', [$id]);
        }
        // Said in the status, so the players hear of it in seconds (and not from a list made this same millisecond).
        $this->changeStatus(function (array $s) {
            $list = json_decode((string) ($this->db->one("SELECT v FROM m2p_kv WHERE k = 'bans'")['v'] ?? ''), false);
            $s['bans'] = max($this->now(), ($list->at ?? 0) + 1);
            return $s;
        });
        $this->staffLog($who, $banned ? 'ban' : 'unban', $id, $until ? (string) $until : '');
    }

    private function adminReports(array $c): array
    {
        $this->staff($c, 'judge');
        return ['accounts' => $this->justice()->open()];
    }

    /**
     * What the staff decides about an account: `clean` (its reports go), or what it did, which it
     * reads (`reason`). Its reports go too; one for cheating takes its keys' reputation. With `until`
     * it is banned (0: until lifted), with `undo` what it won is undone (`receipts`, or all `since`).
     */
    private function adminVerdict(array $c): array
    {
        $who = $this->staff($c, 'judge');
        $b = $this->json($c);
        $kind = $b->kind ?? null;
        if ($kind !== 'clean' && !in_array($kind, Hub\Justice::KINDS, true)) {
            throw new Fail(400, 'bad_request');
        }
        $until = property_exists($b, 'until') ? self::int($b->until) : null;
        $undo = property_exists($b, 'undo') ? ($b->undo instanceof \stdClass ? $b->undo : throw new Fail(400, 'bad_request')) : null;
        $a = $this->staffTarget($who, $b->account ?? null);
        if ($kind === 'clean') {
            if ($until !== null || $undo) {
                throw new Fail(400, 'bad_request');
            }
            $closed = $this->justice()->close($a['id']);
            $this->staffLog($who, 'verdict', $a['id'], 'clean');
            return ['closed' => $closed];
        }
        $reason = self::cleanText($b->reason ?? null, Hub\Justice::DETAIL);
        if (($until !== null && ($until < 0 || ($until && $until <= $this->now()))) || ($undo && property_exists($undo, 'receipts') === property_exists($undo, 'since'))) {
            throw new Fail(400, 'bad_request');
        }
        if ($until !== null) {
            $this->staff($c, 'ban');
        }
        $wanted = $report = null;
        if ($undo) {
            $this->staff($c, 'undo');
            if (property_exists($undo, 'since')) {
                $since = self::int($undo->since);
                if ($since < 0) {
                    throw new Fail(400, 'bad_request');
                }
                [$wanted, $report] = $this->toUndo($who, null, $a['id'], $since);
            } else {
                [$wanted, $report] = $this->toUndo($who, self::receiptIds($undo->receipts), null, null);
                if (array_filter($wanted, static fn ($w) => $w[1] !== $a['id'])) {
                    throw new Fail(400, 'bad_request');
                }
            }
        }
        [$v, $closed, $report] = $this->db->tx(function () use ($who, $a, $kind, $reason, $until, $wanted, $report) {
            $done = $report === null ? null : $this->undoAll($wanted, false, $report);
            $points = [];
            foreach ($kind === 'cheating' ? $this->db->all('SELECT pk FROM m2p_keys WHERE account = ? AND retired IS NULL ORDER BY added, pk', [$a['id']]) : [] as ['pk' => $k]) {
                $this->db->upsert('m2p_reputation', ['node' => $k, 'score' => 0], ['node'], []);
                $this->db->run('UPDATE m2p_reputation SET score = score - ? WHERE node = ?', [Hub\Justice::POINTS, $k]);
                $points[] = [$k, Hub\Justice::POINTS];
            }
            if ($until !== null) {
                $this->setBan($who, $a['id'], true, $until);
            }
            $v = (object) (['id' => bin2hex(random_bytes(16)), 'account' => $a['id'], 'kind' => $kind, 'reason' => $reason, 'by' => $who['actor'], 'at' => $this->now()]
                + ($until !== null ? ['until' => $until] : []) + ['undone' => array_column($done['undone'] ?? [], 'id'), 'status' => 'stands', 'points' => $points]);
            $this->justice()->put($v);
            $closed = $this->justice()->close($a['id']);
            $this->staffLog($who, 'verdict', $a['id'], "$kind: $reason");
            return [$v, $closed, $done];
        });
        $this->receiptHooks('on_receipt_undone', $report['undone'] ?? []);
        return ['verdict' => Hub\Justice::view($v), 'closed' => $closed] + ($report ? ['undo' => $report] : []);
    }

    private function adminVerdicts(array $c): array
    {
        $this->staff($c, 'judge');
        $account = $c['query']['account'] ?? null;
        return ['verdicts' => array_map(static fn ($v) => Hub\Justice::view($v), $this->justice()->list(is_string($account) && $account !== '' ? $account : null, ($c['query']['appealed'] ?? null) === '1'))];
    }

    /**
     * Answers an appeal. Overturned (with no appeal too, if it was wrong): the ban is lifted, and its
     * reputation and what was undone are given back, a hundred receipts at a time (`more`: ask again).
     */
    private function adminAppeal(array $c): array
    {
        $who = $this->staff($c, 'judge');
        $b = $this->json($c);
        $id = self::str($b->verdict ?? null, 32);
        $upheld = $b->upheld ?? null;
        if (!is_bool($upheld)) {
            throw new Fail(400, 'bad_request');
        }
        $text = self::optionalText($b->text ?? null, Hub\Justice::TEXT);
        [$v, $given] = $this->db->tx(function () use ($who, $id, $upheld, $text) {
            $v = $this->justice()->verdict($id) ?? throw new Fail(404, 'not_found');
            $a = $this->staffTarget($who, $v->account);
            $more = $v->status === 'overturned' && !$upheld && $v->undone;
            if (!$more && (isset($v->answer) || ($upheld && !isset($v->appeal)))) {
                throw new Fail(409, 'conflict');
            }
            $given = ['restored' => [], 'skipped' => []];
            if (!$upheld) {
                // (The newest were undone first: they are the last to be given back.)
                $given = $this->restoreAll($who, array_slice($v->undone, -100));
                $v->undone = array_slice($v->undone, 0, -100);
            }
            if (!$more) {
                $v->answer = (object) ['upheld' => $upheld, 'text' => $text, 'by' => $who['actor'], 'at' => $this->now()];
                if (!$upheld) {
                    $v->status = 'overturned';
                    foreach ($v->points as [$k, $n]) {
                        $this->db->run('UPDATE m2p_reputation SET score = CASE WHEN score + ? > 10000 THEN 10000 ELSE score + ? END WHERE node = ?', [$n, $n, $k]);
                    }
                }
                $this->justice()->put($v);
                if (!$upheld && isset($v->until) && $this->isBanned($a)) {
                    // The ban goes, or lasts what the other verdicts that stand say.
                    $others = [];
                    foreach ($this->justice()->list($a['id'], false) as $x) {
                        if ($x->status === 'stands' && isset($x->until) && ($x->until === 0 || $x->until > $this->now())) {
                            $others[] = $x->until;
                        }
                    }
                    $this->setBan($who, $a['id'], (bool) $others, !$others || in_array(0, $others, true) ? 0 : max($others));
                }
                $this->staffLog($who, 'appeal', $a['id'], ($upheld ? 'upheld' : 'overturned') . ': ' . $v->id);
            } else {
                $this->justice()->put($v);
            }
            return [$v, $given];
        });
        $this->receiptHooks('on_receipt_final', $given['restored']);
        return ['verdict' => Hub\Justice::view($v)] + $given + ['more' => $v->status === 'overturned' && (bool) $v->undone];
    }
}
