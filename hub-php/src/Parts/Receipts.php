<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub\Parts;

use Mesh2Play\Hub\Canonical;
use Mesh2Play\Hub\Fail;
use Mesh2Play\Hub\Witness;

/** Receipts (Proof-of-Play): sent, audited, kept once; and the ledger of each player. */
trait Receipts
{
    /** @return list<array{0:string,1:string,2:callable}> */
    private function receiptsRoutes(): array
    {
        return [
            ['POST', '/receipts', fn ($c) => $this->receipts($c)],
            ['POST', '/admin/resolve', fn ($c) => $this->adminResolve($c)],
            ['GET', '/ledger', fn ($c) => $this->ledger($c)],
            ['POST', '/receipts/batch', fn ($c) => $this->receiptBatch($c)],
            ['GET', '/receipts/([0-9a-f]{64})', fn ($c, $id) => $this->receiptStatus($c, $id)],
            ['POST', '/audits', fn ($c) => $this->audit($c)],
        ];
    }

    /** Resolves a disputed or pending receipt by hand. */
    private function adminResolve(array $c): array
    {
        $who = $this->staff($c, 'resolve');
        $b = $this->json($c);
        $id = self::str($b->receiptId ?? null, 128);
        $to = $b->status ?? null;
        if (!in_array($to, ['final', 'rejected'], true)) {
            throw new Fail(400, 'bad_request');
        }
        $out = $this->db->tx(function () use ($id, $to) {
            $e = $this->db->one('SELECT * FROM m2p_receipts WHERE id = ?', [$id]) ?? throw new Fail(404, 'not_found');
            if (in_array($e['status'], ['final', 'undone'], true) || $this->db->run("UPDATE m2p_receipts SET status = ? WHERE id = ? AND status NOT IN ('final', 'undone')", [$to, $id])->rowCount() !== 1) {
                throw new Fail(409, 'conflict');
            }
            if ($to === 'final') {
                $this->finalize($id, json_decode($e['body'], false));
            }
            return ['id' => $id, 'status' => $to];
        });
        $this->staffLog($who, 'resolve', $id, $to);
        return $out;
    }

    /** A receipt's beneficiary: an account, or one of its device keys (a player as the mesh knows it): the account's. */
    private function beneficiary(\stdClass $r): string
    {
        return (string) ($this->db->one('SELECT id FROM m2p_accounts WHERE id = ? UNION SELECT account AS id FROM m2p_keys WHERE pk = ?', [(string) $r->player, (string) $r->player])['id'] ?? $r->player);
    }

    /** When what a receipt vouched for by players without standing gives is free (`committee_hold_seconds`): in steps, so an account has few of them. */
    private function heldUntil(): int
    {
        $ms = (int) round((float) $this->cfg['committee_hold_seconds'] * 1000);
        $step = max(1, intdiv($ms, 24));
        return $ms > 0 ? intdiv($this->now() + $ms + $step - 1, $step) * $step : 0;
    }

    private function finalize(string $id, \stdClass $r, bool $vouched = false): void
    {
        $this->db->run('UPDATE m2p_receipts SET status = ? WHERE id = ?', ['final', $id]);
        $owner = $this->beneficiary($r);
        $this->db->upsert('m2p_ledger', ['player' => $owner, 'receipt' => $id, 'at' => $this->now()], ['receipt'], []);
        $mine = clone $r;
        $mine->player = $owner;
        $this->economy()->applyReceipt($id, $mine, $vouched ? $this->heldUntil() : 0);
        $hook = $this->cfg['on_receipt_final'];
        if (is_callable($hook)) {
            try {
                $hook($r, $id, $this->db); // extension point for custom server-side mechanics
            } catch (\Throwable $e) {
                $this->flag((string) $r->player, 'hook_error', mb_substr($e->getMessage(), 0, 200));
            }
        }
        $this->scoreOf($id, $owner, $r);
    }

    private function receipts(array $c): array
    {
        $this->authed($c);
        $list = $this->json($c)->receipts ?? null;
        if (!is_array($list) || count($list) > 50) {
            throw new Fail(400, 'bad_request');
        }
        $results = [];
        foreach ($list as $sub) {
            $r = $sub->receipt ?? null;
            $members = $sub->members ?? null;
            $sigs = $sub->signatures ?? null;
            if (!$r instanceof \stdClass || !is_array($members) || !is_array($sigs) || !$members || count($members) > 9 || count($sigs) > 9
                || !is_string($r->kind ?? null) || !is_string($r->player ?? null) || !($r->data ?? null) instanceof \stdClass
                || !is_int($r->sector ?? null) || !is_int($r->tick ?? null) || !is_string($r->checkpoint ?? null) || !is_int($r->value ?? null)
                || strlen($r->kind) > 32 || strlen($r->player) > 128 || strlen($r->checkpoint) > 128 || !self::safeNumbers([$r->sector, $r->tick, $r->value, $r->data])) {
                throw new Fail(400, 'bad_request');
            }
            $w = $sub->witness ?? null;
            if ($w !== null || property_exists($sub, 'witness')) {
                self::match(self::HEX64, $w->node ?? null);
                self::str($w->sig ?? null, 256);
                Witness::draw($w->draw ?? null) ?? throw new Fail(400, 'bad_request');
            }
            $receipt = (object) ['checkpoint' => $r->checkpoint, 'data' => $r->data, 'kind' => $r->kind, 'player' => $r->player, 'sector' => $r->sector, 'tick' => $r->tick, 'value' => $r->value];
            $id = Canonical::sha256($receipt);
            if ($existing = $this->db->one('SELECT status FROM m2p_receipts WHERE id = ?', [$id])) {
                $results[] = ['id' => $id, 'status' => $existing['status']];
                continue;
            }
            $signers = [];
            foreach ($sigs as $s) {
                $node = $s->node ?? null;
                if (is_string($node) && in_array($node, $members, true) && is_string($s->sig ?? null) && Canonical::verify($node, $receipt, $s->sig)) {
                    $signers[$node] = true;
                }
            }
            $witness = $this->witnessOf($receipt, $members, $w);
            $quorum = count($signers) >= intdiv(count($members), 2) + 1;
            $edge = $witness !== null && isset($this->edges()[$w->node]);
            $results[] = ['id' => $id, 'status' => $this->record($id, $receipt, $members, $this->decide($id, $receipt, $quorum, $members, array_keys($signers), $witness, $edge))];
        }
        return ['results' => $results];
    }

    /** Integers beyond ±(2^53−1) are rounded by JavaScript: refuse them so every hub and client hashes the same bytes. */
    private static function safeNumbers(mixed $v, int $depth = 0): bool
    {
        if ($depth > 16) {
            return false;
        }
        if (is_int($v)) {
            return abs($v) <= 9007199254740991;
        }
        if (is_float($v)) {
            return is_finite($v) && (floor($v) !== $v || abs($v) <= 9007199254740991);
        }
        if (is_array($v) || $v instanceof \stdClass) {
            foreach ((array) $v as $x) {
                if (!self::safeNumbers($x, $depth + 1)) {
                    return false;
                }
            }
        }
        return true;
    }

    /** Validates one receipt object and returns it with only the canonical fields. */
    private static function receiptOf(mixed $r): \stdClass
    {
        if (!$r instanceof \stdClass || !is_string($r->kind ?? null) || strlen($r->kind) > 32 || !is_string($r->player ?? null) || strlen($r->player) > 128
            || !($r->data ?? null) instanceof \stdClass || !is_int($r->sector ?? null) || !is_int($r->tick ?? null)
            || !is_string($r->checkpoint ?? null) || strlen($r->checkpoint) > 128 || !is_int($r->value ?? null)
            || !self::safeNumbers([$r->sector, $r->tick, $r->value, $r->data])) {
            throw new Fail(400, 'bad_request');
        }
        return (object) ['checkpoint' => $r->checkpoint, 'data' => $r->data, 'kind' => $r->kind, 'player' => $r->player, 'sector' => $r->sector, 'tick' => $r->tick, 'value' => $r->value];
    }

    /** Merkle root identical to MerkleTree in @mesh2play/proof (0x00 leaves, 0x01 nodes, odd promoted). */
    public static function merkleRoot(array $values): string
    {
        $level = array_map(static fn ($v) => hash('sha256', "\x00" . Canonical::encode($v), true), $values);
        while (count($level) > 1) {
            $next = [];
            for ($i = 0; $i < count($level); $i += 2) {
                $next[] = isset($level[$i + 1]) ? hash('sha256', "\x01" . $level[$i] . $level[$i + 1], true) : $level[$i];
            }
            $level = $next;
        }
        return $level ? bin2hex($level[0]) : '';
    }

    /**
     * Keeps a receipt that was not rejected, and applies it if it is final. A
     * rejected one leaves nothing: anybody could fill the hub with them, or block the good submission
     * of the same one. Returns its status: another submission's, if that one came first.
     *
     * @param array{0: string, 1: bool} $decided what `decide` said
     */
    private function record(string $id, \stdClass $r, array $members, array $decided): string
    {
        [$status, $vouched] = $decided;
        if ($status === 'rejected') {
            return $status;
        }
        $first = $this->db->tx(function () use ($id, $r, $members, $status) {
            $this->db->upsert('m2p_receipts', ['id' => $id, 'body' => Canonical::encode($r), 'status' => 'new', 'members' => json_encode($members), 'audits' => 0, 'created' => $this->now()], ['id'], []);
            return $this->db->run("UPDATE m2p_receipts SET status = ? WHERE id = ? AND status = 'new'", [$status, $id])->rowCount() === 1;
        });
        if (!$first) {
            // (A current read: under MariaDB's repeatable read a plain SELECT may not see the row the other one just committed.)
            return (string) $this->db->one('SELECT status FROM m2p_receipts WHERE id = ?' . $this->db->forUpdate(), [$id])['status'];
        }
        if ($status === 'final') {
            $this->finalize($id, $r, $vouched);
        }
        return $status;
    }

    private function receiptBatch(array $c): array
    {
        $this->authed($c);
        $b = $this->json($c);
        $list = $b->receipts ?? null;
        $members = $b->members ?? null;
        $sigs = $b->signatures ?? null;
        if (!is_array($list) || !$list || count($list) > 500 || !is_array($members) || !$members || count($members) > 9
            || !is_array($sigs) || count($sigs) > 9) {
            throw new Fail(400, 'bad_request');
        }
        foreach ($members as $m) {
            self::match(self::HEX64, $m);
        }
        $receipts = array_map([self::class, 'receiptOf'], $list);
        $root = self::merkleRoot($receipts);
        $header = (object) ['count' => count($receipts), 'root' => $root, 't' => 'mesh2play-batch'];
        $signers = [];
        foreach ($sigs as $s) {
            $node = $s->node ?? null;
            if (is_string($node) && in_array($node, $members, true) && is_string($s->sig ?? null) && Canonical::verify($node, $header, $s->sig)) {
                $signers[$node] = true;
            }
        }
        $ok = count($signers) >= intdiv(count($members), 2) + 1;
        return $this->db->tx(function () use ($receipts, $ok, $members, $root, $signers) {
            $results = [];
            foreach ($receipts as $r) {
                $id = Canonical::sha256($r);
                $existing = $this->db->one('SELECT status FROM m2p_receipts WHERE id = ?', [$id]);
                $results[] = ['id' => $id, 'status' => $existing['status'] ?? $this->record($id, $r, $members, $this->decide($id, $r, $ok, $members, array_keys($signers)))];
            }
            return ['root' => $root, 'results' => $results];
        });
    }

    /** Final receipts credited to a player, in order (source of truth for valuable state). */
    private function ledger(array $c): array
    {
        $a = $this->authed($c);
        $q = $c['query'];
        $player = self::str($q['player'] ?? $a['id'], 128);
        // Another player's ledger shows everything they earned and bought: private unless the game opts in.
        // Judges and auditors (trusted keys or enough reputation) may read it: they rebuild a player's state from it.
        $mine = array_column($this->db->all('SELECT pk FROM m2p_keys WHERE account = ? AND retired IS NULL', [$a['id']]), 'pk');
        if ($player !== $a['id'] && !$this->cfg['public_ledger'] && !in_array($player, $mine, true) && !array_filter($mine, fn ($k) => $this->eligibleKey($k))) {
            throw new Fail(403, 'forbidden');
        }
        $after = max(0, self::qInt($q, 'after', 0));
        $limit = min(500, max(1, self::qInt($q, 'limit', 100)));
        $rows = $this->db->all("SELECT l.seq, l.receipt, r.body FROM m2p_ledger l JOIN m2p_receipts r ON r.id = l.receipt WHERE l.player = ? AND l.seq > ? ORDER BY l.seq LIMIT $limit", [$player, $after]);
        $entries = array_map(static fn ($r) => ['seq' => (int) $r['seq'], 'id' => $r['receipt'], 'receipt' => json_decode($r['body'], false)], $rows);
        $out = ['entries' => $entries, 'cursor' => $rows ? (int) end($rows)['seq'] : $after];
        $archived = (int) ($this->db->one("SELECT v FROM m2p_kv WHERE k = 'ledger_archived_before'")['v'] ?? 0);
        return $archived ? $out + ['archivedBefore' => $archived] : $out;
    }

    private function receiptStatus(array $c, string $id): array
    {
        $this->authed($c);
        $e = $this->db->one('SELECT status FROM m2p_receipts WHERE id = ?', [$id]) ?? throw new Fail(404, 'not_found');
        return ['id' => $id, 'status' => $e['status']];
    }

    private function audit(array $c): array
    {
        $a = $this->member($c);
        $b = $this->json($c);
        $id = self::str($b->receiptId ?? null, 128);
        $computed = self::str($b->computed ?? null, 128);
        return $this->db->tx(function () use ($a, $id, $computed) {
            $e = $this->db->one('SELECT * FROM m2p_receipts WHERE id = ?', [$id]) ?? throw new Fail(404, 'not_found');
            $r = json_decode($e['body'], false);
            foreach (json_decode($e['members'], true) as $m) {
                if ($this->db->one('SELECT 1 FROM m2p_keys WHERE pk = ? AND account = ?', [$m, $a['id']])) {
                    throw new Fail(403, 'forbidden'); // no self-auditing
                }
            }
            if ((string) $r->player === $a['id']) {
                throw new Fail(403, 'forbidden'); // nor auditing what benefits you
            }
            $standing = false;
            foreach (array_column($this->db->all('SELECT pk FROM m2p_keys WHERE account = ? AND retired IS NULL', [$a['id']]), 'pk') as $k) {
                $standing = $standing || ($this->cfg['trusted_auditors_only'] ? $this->trusted($k) : $this->eligibleKey($k));
            }
            if (!$standing) {
                throw new Fail(403, 'forbidden');
            }
            $status = $e['status'];
            $first = $this->db->one('SELECT 1 FROM m2p_audit_votes WHERE receipt = ? AND account = ?', [$id, $a['id']]) === null;
            if ($status === 'pending_audit' && $first) {
                $agree = hash_equals($r->checkpoint, $computed) ? 1 : 0;
                $this->db->run('INSERT INTO m2p_audit_votes (receipt, account, agree) VALUES (?, ?, ?)', [$id, $a['id'], $agree]); // one answer per account
                if (!$agree) {
                    $this->flag($a['id'], 'audit_mismatch', $id);
                }
                // Each dissent must be outvoted: one hostile auditor delays a receipt, it cannot kill or pass it.
                $v = $this->db->one('SELECT SUM(agree) AS yes, COUNT(*) AS n FROM m2p_audit_votes WHERE receipt = ?', [$id]);
                $net = (int) $v['yes'] - ((int) $v['n'] - (int) $v['yes']);
                $need = (int) $this->cfg['required_audits'];
                if ($net >= $need && $this->db->run("UPDATE m2p_receipts SET status = 'final', audits = ? WHERE id = ? AND status = 'pending_audit'", [(int) $v['yes'], $id])->rowCount() === 1) {
                    $this->finalize($id, $r);
                    $status = 'final';
                } elseif (-$net >= $need + 1) {
                    $this->db->run("UPDATE m2p_receipts SET status = 'disputed' WHERE id = ? AND status = 'pending_audit'", [$id]);
                    $this->flag((string) $r->player, 'disputed_receipt', $id);
                    $status = 'disputed';
                }
            }
            return ['id' => $id, 'status' => $status];
        });
    }
}
