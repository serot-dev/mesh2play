<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub\Parts;

use Mesh2Play\Hub\Canonical;
use Mesh2Play\Hub\Fail;
use Mesh2Play\Hub\Witness;

/** Judging: who may sign a receipt, how much it is worth, and what is decided about it. */
trait Judging
{
    private const ECONOMY_KINDS = ['grant', 'consume', 'modify', 'transact'];

    // Room invites: one per pair (a new one replaces it), 10 minutes, only between friends
    // (so a block or an unfriend hides them at once). Same rules as the Node hub.
    /** The `sector` of a receipt for a committee's gift: its `checkpoint` says which, and it is kept once, whoever signs it (as the Node hub). */
    private const GIFT_SECTOR = -1;

    /** What a player may sign for others an hour, in times what one may be given (`committee_value_per_hour`). As the Node hub. */
    private const SIGNS = 20;

    /** Scores a player may be given an hour by players without standing, on `committee_boards`. As the Node hub. */
    private const SCORES = 100;

    /** @return list<array{0:string,1:string,2:callable}> */
    private function judgingRoutes(): array
    {
        return [
            ['POST', '/admin/trust', fn ($c) => $this->adminTrust($c)],
            ['GET', '/nodes/([0-9a-f]{64})', fn ($c, $k) => [$this->authed($c), $this->nodeView($k)][1]],
        ];
    }

    /** Marks a node key as operator-trusted (judge/auditor run by the game studio). */
    private function adminTrust(array $c): array
    {
        $who = $this->staff($c, 'trust');
        $b = $this->json($c);
        $key = self::match(self::HEX64, $b->key ?? null);
        if (!is_bool($b->trusted ?? null)) {
            throw new Fail(400, 'bad_request');
        }
        if ($b->trusted) {
            $this->db->upsert('m2p_trusted', ['pk' => $key], ['pk'], []);
        } else {
            $this->db->run('DELETE FROM m2p_trusted WHERE pk = ?', [$key]);
        }
        $this->staffLog($who, 'trust', $key, $b->trusted ? 'true' : 'false');
        return ['key' => $key, 'trusted' => $b->trusted];
    }

    private function trusted(string $key): bool
    {
        return (bool) $this->db->one('SELECT 1 FROM m2p_trusted WHERE pk = ?', [$key]);
    }

    /** A key may judge/audit if the operator trusts it or it earned enough reputation. */
    private function eligibleKey(string $key): bool
    {
        return $this->trusted($key) || $this->reputation($key) >= (int) $this->cfg['judge_min_reputation'];
    }

    /** Value an economy receipt really moves (the declared value can only raise it). */
    private function worth(\stdClass $r): int
    {
        if (!in_array($r->kind, self::ECONOMY_KINDS, true)) {
            return (int) $r->value;
        }
        $V = ((array) $this->cfg['economy_values']) + ['currencies' => [], 'currency' => 1, 'item' => 100, 'entitlement_day' => 10, 'permanent_entitlement' => 10000, 'modify' => 100];
        $d = $r->data;
        $v = 0;
        if (($d->add ?? null) instanceof \stdClass) {
            foreach (get_object_vars($d->add) as $c => $n) {
                $v += is_int($n) ? $n * (int) ($V['currencies'][$c] ?? $V['currency']) : 0;
            }
        }
        if ($r->kind !== 'consume' && is_array($d->items ?? null)) {
            $v += count($d->items) * (int) $V['item'];
        }
        if (($d->entitle ?? null) instanceof \stdClass) {
            foreach (get_object_vars($d->entitle) as $n) {
                $v += $n === 0 ? (int) $V['permanent_entitlement'] : (is_int($n) ? $n * (int) $V['entitlement_day'] : 0);
            }
        }
        if ($r->kind === 'modify' && is_array($d->items ?? null)) {
            $v += count($d->items) * (int) $V['modify'];
        }
        if (is_array($d->modify ?? null)) {
            $v += count($d->modify) * (int) $V['modify'];
        }
        return max((int) $r->value, $v);
    }

    /**
     * The account a player's key signs for when it vouches (a committee's receipt, a value it
     * keeps): one of its devices now (not one it retired), of an account that is no guest and not
     * banned. Null otherwise.
     */
    private function voucher(string $key): ?string
    {
        $acc = $this->db->one('SELECT a.id, a.guest, a.banned, a.banned_until FROM m2p_keys k JOIN m2p_accounts a ON a.id = k.account WHERE k.pk = ? AND k.retired IS NULL', [$key]);
        return $acc && !(int) $acc['guest'] && !$this->bannedRow($acc) ? (string) $acc['id'] : null;
    }

    /**
     * Signed by players without standing (a committee near a thing): by two accounts at least (as
     * `voucher` counts them, and not one that signed `SIGNS` times the limit this hour), and within
     * what the player may be given an hour (`committee_value_per_hour`; with a witness,
     * `witnessed_value_per_hour`; a score on `committee_boards`, `SCORES`, counted apart); past it,
     * the staff is told once. Counted when it is.
     */
    private function vouch(\stdClass $r, array $signers, ?string $witness = null, bool $edge = false): bool
    {
        // (An edge hub is the owner's own machine: what it saw has no limit.)
        $kind = (string) ($r->kind ?? '');
        $score = $kind === 'score';
        $cap = $edge ? PHP_INT_MAX : ($score ? self::SCORES : max((int) ($this->cfg['committee_value_per_hour'] ?? 0), $witness === null ? 0 : (int) ($this->cfg['witnessed_value_per_hour'] ?? 0)));
        // They only give (grant) or note (a quest step): never take, move or change what a player has, nor score, but on `committee_boards`.
        if ($cap <= 0 || in_array($kind, ['consume', 'modify', 'transact'], true)
            || ($score && !(is_string($r->data->board ?? null) && $this->boardIn($r->data->board, 'committee_boards')))) {
            return false;
        }
        $by = [];
        foreach ($signers as $k) {
            $acc = $this->voucher((string) $k);
            if ($acc !== null) {
                $by[$acc] = true;
            }
        }
        $player = $this->db->one('SELECT id FROM m2p_accounts WHERE id = ? UNION SELECT account AS id FROM m2p_keys WHERE pk = ?', [(string) $r->player, (string) $r->player]);
        // (A witness is one of the two: of a committee of two, when the other gets it.)
        if (count($by) + ($witness === null ? 0 : 1) < 2 || !$by || !$player) {
            return false;
        }
        if ($edge) {
            return true;
        }
        $key = fn (string $a) => $score ? self::scoreKey($a) : $a;
        $account = (string) $player['id'];
        $gets = $key($account);
        $by = array_map(fn ($a) => $key((string) $a), array_keys($by));
        $witness = $witness === null ? null : $key($witness);
        $hour = intdiv($this->now(), 3_600_000);
        $w = $score ? 1 : $this->worth($r);
        return $this->db->tx(function () use ($r, $by, $account, $gets, $witness, $hour, $w, $cap) {
            $who = array_values(array_unique([...$by, $gets, ...($witness === null ? [] : [$witness])]));
            foreach ($who as $a) {
                $this->db->upsert('m2p_vouched', ['account' => $a, 'hour' => $hour, 'value' => 0, 'signed' => 0, 'refused' => 0], ['account', 'hour'], []);
            }
            $this->db->lockRows('m2p_vouched', 'account', $who);
            $used = fn (string $a) => $this->db->one('SELECT value, signed, refused FROM m2p_vouched WHERE account = ? AND hour = ?', [$a, $hour]);
            $may = fn (string $a) => (int) $used($a)['signed'] + $w <= $cap * self::SIGNS;
            $signs = array_values(array_filter($by, $may));
            $row = $used($gets);
            if ((int) $row['value'] + $w > $cap || count($signs) + ($witness === null ? 0 : 1) < 2 || !$signs || ($witness !== null && !$may($witness))) {
                if (!(int) $row['refused']) {
                    $this->flag($account, 'gift_over_limit', "$w {$r->checkpoint}");
                }
                $this->db->run('UPDATE m2p_vouched SET refused = 1 WHERE account = ? AND hour = ?', [$gets, $hour]);
                return false;
            }
            $this->db->run('UPDATE m2p_vouched SET value = value + ? WHERE account = ? AND hour = ?', [$w, $gets, $hour]);
            foreach ([...$signs, ...($witness === null ? [] : [$witness])] as $a) {
                $this->db->run('UPDATE m2p_vouched SET signed = signed + ? WHERE account = ? AND hour = ?', [$w, $a, $hour]);
            }
            // Only this hour's counts are kept.
            $this->db->run('DELETE FROM m2p_vouched WHERE hour < ?', [$hour]);
            return true;
        });
    }

    /** Where an account's scores are counted in `m2p_vouched`, apart from its loot (its id without dashes, so it fits the column). */
    private static function scoreKey(string $account): string
    {
        return 's' . str_replace('-', '', $account);
    }

    /**
     * The account of the witness that signed a receipt, if the hub drew it for that thing: no guest,
     * and none of the committee's nor the one that gets it (it is then as if it had not signed).
     */
    private function witnessOf(\stdClass $r, array $members, ?\stdClass $w): ?string
    {
        if ($w === null || ((int) ($this->cfg['witnessed_value_per_hour'] ?? 0) <= 0 && !isset($this->edges()[$w->node]))) {
            return null;
        }
        $d = $w->draw;
        $now = $this->now();
        if (!str_starts_with($r->checkpoint, $d->thing . '|') || !in_array($w->node, $d->by, true) || $now < $d->at - 60000 || $now > $d->until + Witness::LATE_MS) {
            return null;
        }
        $acc = $this->voucher($w->node);
        if ($acc === null || $this->beneficiary($r) === $acc) {
            return null;
        }
        foreach ($members as $m) {
            if (($this->db->one('SELECT account FROM m2p_keys WHERE pk = ?', [$m])['account'] ?? null) === $acc) {
                return null;
            }
        }
        $key = bin2hex(sodium_crypto_sign_publickey($this->hubKeyPair()));
        return Canonical::verify($key, Witness::signed($d), $d->sig) && Canonical::verify($w->node, $r, $w->sig) ? $acc : null;
    }

    /** Whether a gift is this receipt's to give: the first that comes for it, for good. */
    private function give(string $gift, string $id): bool
    {
        return $this->db->tx(function () use ($gift, $id) {
            $this->db->upsert('m2p_given', ['k' => $gift, 'receipt' => $id], ['k'], []);
            // (A current read: under MariaDB's repeatable read a plain SELECT may not see the row another submission just committed.)
            $lock = $this->db->driver === 'sqlite' ? '' : ' FOR UPDATE';
            return ($this->db->one("SELECT receipt FROM m2p_given WHERE k = ?$lock", [$gift])['receipt'] ?? null) === $id;
        });
    }

    /**
     * Status of a receipt: judges must be distinct, standing accounts that do not benefit from it. And
     * whether only players without standing vouch for it.
     * @return array{0: string, 1: bool}
     */
    private function decide(string $id, \stdClass $r, bool $quorumOk, array $members, array $signers = [], ?string $witness = null, bool $edge = false): array
    {
        // (Only the hub writes that a receipt was undone, or given back.)
        if (!$quorumOk || in_array($r->kind, ['undo', 'restore'], true)) {
            return ['rejected', false];
        }
        // Nothing a guest earns is kept: its results never count (nor reach a leaderboard).
        if (is_string($r->player ?? null) && $this->db->one('SELECT 1 FROM m2p_accounts WHERE guest = 1 AND (id = ? OR id IN (SELECT account FROM m2p_keys WHERE pk = ?))', [$r->player, $r->player])) {
            return ['rejected', false];
        }
        $owners = [];
        $eligible = 0;
        foreach ($members as $m) {
            $row = is_string($m) ? $this->db->one('SELECT k.account, a.banned, a.banned_until FROM m2p_keys k JOIN m2p_accounts a ON a.id = k.account WHERE k.pk = ?', [$m]) : null;
            if (!$row || $this->bannedRow($row) || isset($owners[$row['account']])) {
                return ['rejected', false]; // unknown, banned, or one account filling several seats
            }
            $owners[$row['account']] = true;
            $eligible += $this->eligibleKey($m) ? 1 : 0;
        }
        // Its beneficiary's account: one of its device keys is that account too.
        $player = (string) ($this->db->one('SELECT id FROM m2p_accounts WHERE id = ? UNION SELECT account AS id FROM m2p_keys WHERE pk = ?', [(string) $r->player, (string) $r->player])['id'] ?? $r->player);
        if (isset($owners[$player])) {
            return ['rejected', false]; // self-judging
        }
        // Judges without standing (fresh Sybil accounts) cannot mint, but the players of a committee
        // may within what a player may be given with them an hour (`committee_value_per_hour`).
        $standing = $eligible >= intdiv(count($members), 2) + 1;
        // A committee's gift is given once, to one player: another committee for the same thing (cut
        // from that one, or two players that agree) cannot give it to somebody else.
        $gift = !$standing || (int) $r->sector === self::GIFT_SECTOR ? hash('sha256', $r->kind . '|' . $r->checkpoint) : null;
        if ($gift !== null && !$this->give($gift, $id)) {
            return ['rejected', false];
        }
        if (!$standing && !$this->vouch($r, $signers, $witness, $edge)) {
            $this->db->run('DELETE FROM m2p_given WHERE k = ? AND receipt = ?', [$gift, $id]);
            return ['rejected', false];
        }
        return [$this->worth($r) >= (int) $this->cfg['audit_above_value'] && !$edge ? 'pending_audit' : 'final', !$standing && $witness === null];
    }

    private function nodeView(string $k): array
    {
        return ['key' => $k, 'reputation' => $this->reputation($k), 'canJudge' => $this->eligibleKey($k)];
    }

    private function reputation(string $k): int
    {
        return (int) ($this->db->one('SELECT score FROM m2p_reputation WHERE node = ?', [$k])['score'] ?? 0);
    }
}
