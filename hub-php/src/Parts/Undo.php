<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub\Parts;

use Mesh2Play\Hub\Canonical;
use Mesh2Play\Hub\Fail;
use Mesh2Play\Hub\Previewed;

/** Undoing final receipts with all they caused, and giving them back. */
trait Undo
{
    /** @return list<array{0:string,1:string,2:callable}> */
    private function undoRoutes(): array
    {
        return [
            ['POST', '/admin/undo', fn ($c) => $this->adminUndo($c)],
            ['POST', '/admin/restore', fn ($c) => $this->adminRestore($c)],
        ];
    }

    /** @return list<string> receipt ids: 1 to 100 of them */
    private static function receiptIds(mixed $ids): array
    {
        if (!is_array($ids) || !$ids || count($ids) > 100 || array_filter($ids, static fn ($i) => !is_string($i) || !preg_match(self::HEX64, $i))) {
            throw new Fail(400, 'bad_request');
        }
        return array_values(array_unique($ids));
    }

    /**
     * The receipts to undo: those listed, or every one an account got since a time (a hundred, the
     * newest first), and which cannot be. @return array{0: list<array{0: string, 1: string}>, 1: array}
     */
    private function toUndo(array $who, ?array $ids, ?string $account, ?int $since): array
    {
        $oldest = $this->now() - $this->economy()->undoMs();
        $out = ['undone' => [], 'items' => [], 'refunds' => [], 'kept' => [], 'money' => [], 'boards' => [], 'lost' => [], 'skipped' => [], 'more' => false];
        $wanted = [];
        if ($account !== null) {
            $this->staffTarget($who, $account);
            $rows = $this->db->all("SELECT l.receipt FROM m2p_ledger l JOIN m2p_receipts r ON r.id = l.receipt WHERE l.player = ? AND l.at >= ? AND r.status = 'final' AND r.audits >= 0 ORDER BY l.seq DESC LIMIT 101", [$account, max($since, $oldest)]);
            $out['more'] = count($rows) > 100;
            foreach (array_slice($rows, 0, 100) as $r) {
                $wanted[] = [$r['receipt'], $account];
            }
            return [$wanted, $out];
        }
        $seqs = [];
        foreach ($ids as $id) {
            $e = $this->db->one('SELECT r.status, r.audits, r.body, l.player, l.seq, l.at FROM m2p_receipts r LEFT JOIN m2p_ledger l ON l.receipt = r.id WHERE r.id = ?', [$id]);
            $reason = !$e || (int) $e['audits'] < 0 ? 'not_found' : ($e['body'] === '{"archived":true}' ? 'too_old' : ($e['status'] === 'undone' ? 'undone'
                : ($e['status'] !== 'final' || $e['seq'] === null ? 'not_final' : ((int) $e['at'] < $oldest ? 'too_old' : null))));
            if ($reason !== null) {
                $out['skipped'][] = ['id' => $id, 'reason' => $reason];
                continue;
            }
            if ($this->db->one('SELECT 1 FROM m2p_accounts WHERE id = ?', [$e['player']])) {
                $this->staffTarget($who, $e['player']);
            }
            $wanted[] = [$id, $e['player']];
            $seqs[] = -(int) $e['seq'];
        }
        array_multisort($seqs, $wanted);
        return [$wanted, $out];
    }

    /**
     * Undoes final receipts and all they caused: those listed, or every one an account got since a
     * time (a hundred at a time, the newest first). `preview` says what it would do; with `verdict`,
     * they are given back if that verdict is overturned.
     */
    private function adminUndo(array $c): array
    {
        $who = $this->staff($c, 'undo');
        $b = $this->json($c);
        [$ids, $account, $since, $take, $preview, $verdict] = [$b->receipts ?? null, $b->account ?? null, $b->since ?? null, $b->take ?? false, $b->preview ?? false, $b->verdict ?? null];
        if (($ids === null) === ($account === null) || ($account === null) !== ($since === null) || !is_bool($take) || !is_bool($preview)
            || ($since !== null && (!is_int($since) || $since < 0 || $since > 9007199254740991))) {
            throw new Fail(400, 'bad_request');
        }
        $ids = $ids === null ? null : self::receiptIds($ids);
        if ($verdict !== null) {
            $v = $this->justice()->verdict(self::str($verdict, 32)) ?? throw new Fail(404, 'not_found');
            if ($v->status !== 'stands') {
                throw new Fail(409, 'conflict');
            }
        }
        [$wanted, $out] = $this->toUndo($who, $ids, $account, $since);
        if ($verdict !== null && array_filter($wanted, static fn ($w) => $w[1] !== $v->account)) {
            throw new Fail(400, 'bad_request');
        }
        try {
            $this->db->tx(function () use ($wanted, $take, $preview, $verdict, &$out) {
                $done = $this->undoAll($wanted, $take, $out);
                if ($preview) {
                    $out = $done;
                    throw new Previewed(); // nothing of it stays
                }
                if ($verdict !== null) {
                    $v = $this->justice()->verdict($verdict);
                    if (!$v || $v->status !== 'stands') {
                        throw new Fail(409, 'conflict');
                    }
                    array_push($v->undone, ...array_column($done['undone'], 'id'));
                    $this->justice()->put($v);
                }
                $out = $done;
            });
        } catch (Previewed) {
            return $out;
        }
        $this->receiptHooks('on_receipt_undone', $out['undone']);
        if ($out['undone']) {
            $this->staffLog($who, 'undo', $account ?? $out['undone'][0]['account'], count($out['undone']) . ' receipts' . ($take ? ', sold items too' : ''));
        }
        return $out;
    }

    /** Tells your own mechanics (`on_receipt_final`, `on_receipt_undone`) of these receipts. */
    private function receiptHooks(string $name, array $list): void
    {
        $hook = $this->cfg[$name];
        foreach (is_callable($hook) ? $list : [] as ['id' => $id, 'account' => $a]) {
            try {
                $hook(json_decode($this->db->one('SELECT body FROM m2p_receipts WHERE id = ?', [$id])['body'], false), $id, $this->db);
            } catch (\Throwable $e) {
                $this->flag($a, 'hook_error', mb_substr($e->getMessage(), 0, 200));
            }
        }
    }

    /** Gives back what was undone by mistake: each receipt gives again what it gave, as if it came now. */
    private function adminRestore(array $c): array
    {
        $who = $this->staff($c, 'undo');
        $ids = self::receiptIds($this->json($c)->receipts ?? null);
        $out = $this->db->tx(fn () => $this->restoreAll($who, $ids));
        $this->receiptHooks('on_receipt_final', $out['restored']);
        if ($out['restored']) {
            $this->staffLog($who, 'restore', $out['restored'][0]['account'], count($out['restored']) . ' receipts');
        }
        return $out;
    }

    /**
     * Inside a transaction: undone receipts, the oldest first: each gives again what it gave
     * (`Economy::restoreReceipt`), score too, and says so in the ledger.
     */
    private function restoreAll(array $who, array $ids): array
    {
        $out = ['restored' => [], 'skipped' => []];
        $wanted = $seqs = [];
        $this->db->lockRows('m2p_receipts', 'id', $ids); // (always in the same order: two at once wait in turn)
        foreach ($ids as $id) {
            $e = $this->db->one('SELECT r.status, r.audits, r.body, l.player, l.seq FROM m2p_receipts r LEFT JOIN m2p_ledger l ON l.receipt = r.id WHERE r.id = ?' . ($this->db->driver === 'mysql' ? ' FOR UPDATE' : ''), [$id]);
            $reason = !$e || (int) $e['audits'] < 0 ? 'not_found' : ($e['body'] === '{"archived":true}' ? 'too_old' : ($e['status'] !== 'undone' || $e['seq'] === null ? 'not_undone' : null));
            if ($reason === null && !$this->db->one('SELECT 1 FROM m2p_accounts WHERE id = ?', [$e['player']])) {
                $reason = 'not_found'; // its account was erased
            }
            if ($reason !== null) {
                $out['skipped'][] = ['id' => $id, 'reason' => $reason];
                continue;
            }
            $this->staffTarget($who, $e['player']);
            $wanted[] = [$id, $e['player'], json_decode($e['body'], false)];
            $seqs[] = (int) $e['seq'];
        }
        array_multisort($seqs, SORT_NUMERIC, array_keys($wanted), $wanted);
        foreach ($wanted as [$id, $account, $r]) {
            $mine = clone $r;
            $mine->player = $account;
            if (!$this->economy()->restoreReceipt($id, $mine)) {
                $out['skipped'][] = ['id' => $id, 'reason' => 'unavailable'];
                continue;
            }
            $this->scoreOf($id, $account, $r);
            $this->db->run("UPDATE m2p_receipts SET status = 'final' WHERE id = ?", [$id]);
            $this->hubLine('restore', $id, $account);
            $out['restored'][] = ['id' => $id, 'account' => $account];
        }
        return $out;
    }

    /** The hub's own ledger line: a receipt (`data.receipt`) was undone, or given back (`restore`); `tick`, how many times before. */
    private function hubLine(string $kind, string $receipt, string $player): void
    {
        for ($tick = 0; ; $tick++) {
            $line = (object) ['checkpoint' => '', 'data' => (object) ['receipt' => $receipt], 'kind' => $kind, 'player' => $player, 'sector' => 0, 'tick' => $tick, 'value' => 0];
            $id = Canonical::sha256($line);
            if ($this->db->one('SELECT 1 FROM m2p_receipts WHERE id = ?', [$id])) {
                continue;
            }
            // (`audits` -1: a line of the hub's own, no receipt of anybody's.)
            $this->db->upsert('m2p_receipts', ['id' => $id, 'body' => Canonical::encode($line), 'status' => 'final', 'members' => '[]', 'audits' => -1, 'created' => $this->now()], ['id']);
            $this->db->upsert('m2p_ledger', ['player' => $player, 'receipt' => $id, 'at' => $this->now()], ['receipt'], []);
            return;
        }
    }

    /** Inside a transaction: each receipt with all it caused, the leaderboards without their scores, and a line in the ledger for each. */
    private function undoAll(array $wanted, bool $take, array $out): array
    {
        $this->db->lockRows('m2p_undo', 'receipt', array_column($wanted, 0));
        foreach ($wanted as [$id, $account]) {
            if (!in_array($id, array_column($out['undone'], 'id'), true)) {
                $this->economy()->undoReceipt($id, $account, $take, $out);
            }
        }
        $touched = [];
        foreach ($out['undone'] as ['id' => $id]) {
            $b = $this->db->one('SELECT board, who FROM m2p_undo WHERE receipt = ? AND board IS NOT NULL', [$id]);
            if ($b) {
                $touched[$b['board'] . '|' . $b['who']] = [$b['board'], $b['who']];
            }
        }
        foreach ($touched as [$board, $player]) {
            $rows = $this->db->all('SELECT n, done, score, was FROM m2p_undo WHERE board = ? AND who = ? ORDER BY n' . $this->db->forUpdate(), [$board, $player]);
            $v = $rows[0]['was'] === null ? null : (int) $rows[0]['was'];
            foreach ($rows as $r) {
                $this->db->run('UPDATE m2p_undo SET was = ? WHERE n = ?', [$v, $r['n']]);
                if (!(int) $r['done']) {
                    $v = $this->scored($board, $v, (int) $r['score']);
                }
            }
            $this->putScore($board, $player, $v);
            $out['boards'][] = ['board' => $board, 'player' => $player, 'score' => $v];
        }
        foreach ($out['undone'] as ['id' => $id, 'account' => $account]) {
            if ($this->db->run("UPDATE m2p_receipts SET status = 'undone' WHERE id = ? AND status = 'final'", [$id])->rowCount() !== 1) {
                continue;
            }
            $this->hubLine('undo', $id, $account);
        }
        return $out;
    }
}
