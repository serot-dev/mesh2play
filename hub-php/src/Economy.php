<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub;

/**
 * Ownership of currencies and items, kept as current state (indexed tables,
 * like a bank balance) next to the append-only ledger (the statement).
 * Same behaviour as `Economy` in @mesh2play/hub, verified by the conformance suite.
 *
 * Every operation runs in one transaction and every change is a conditional
 * UPDATE ("… WHERE amount >= ?", "… WHERE locked IS NULL"), so two requests
 * racing for the same gold or the same item can never both succeed.
 */
final class Economy
{
    public const CURRENCY = '/^[a-z][a-z0-9_]{0,31}$/D';
    public const KIND = '/^[\w.:-]{1,64}$/D';
    public const UID = '/^[\w.:-]{1,128}$/D';
    public const SLOT = '/^[\w.-]{1,32}$/D';
    /** Uid prefixes reserved for the hub (shop, orders, admin grants): receipts cannot use them. */
    public const RESERVED = '/^(shop|order|admin|gift):/';
    /** Largest amount in one operation: keeps every sum exact (same as the TypeScript hub). */
    public const MAX_AMOUNT = 1000000000000;
    /** Unpaid orders an account may open in a day. */
    private const MAX_PENDING_ORDERS = 50;
    /** Market ids, auction length and bid step: the same as the Node hub (ECONOMY_RULES). */
    public const MARKET = '/^[a-z0-9][a-z0-9_.:-]{0,31}$/D';
    public const AUCTION_MIN_MS = 1000;
    public const AUCTION_MAX_MS = 14 * 86400000;
    public const BID_STEP_BP = 500;
    public const MAX_ENTITLEMENT_DAYS = 36500;
    /** Receipts and sales an item remembers, to undo them (as in the Node hub): past this many sales, it is whoever has it's for good. */
    private const MAX_SRC = 16;
    private const MAX_SALES = 32;
    public const ENTITLEMENT = '/^[\w.-]{1,64}$/D';

    /** @var \Closure(): int */
    private \Closure $now;
    /** @var \Closure(): string */
    private \Closure $uuid;
    /** @var \Closure(string, string, string): void */
    private \Closure $flag;

    /** @param array<string, mixed> $cfg */
    public function __construct(private readonly Db $db, private readonly array $cfg, callable $now, callable $uuid, callable $flag)
    {
        $this->now = \Closure::fromCallable($now);
        $this->uuid = \Closure::fromCallable($uuid);
        $this->flag = \Closure::fromCallable($flag);
        // A broken economy configuration fails at once, not in the middle of a trade (as in the Node hub).
        foreach ($cfg['exchange'] ?? [] as $r) {
            $ok = is_string($r['from'] ?? null) && is_string($r['to'] ?? null) && preg_match(self::CURRENCY, $r['from']) && preg_match(self::CURRENCY, $r['to'])
                && $r['from'] !== $r['to'] && is_int($r['give'] ?? null) && is_int($r['get'] ?? null)
                && $r['give'] > 0 && $r['get'] > 0 && $r['give'] <= self::MAX_AMOUNT && $r['get'] <= self::MAX_AMOUNT;
            if (!$ok) {
                throw new \RuntimeException('Invalid exchange in config: ' . json_encode($r));
            }
        }
        // Rates that make money from nothing (a → b → a back with more) would be an endless money tap.
        $cur = [];
        foreach ($cfg['exchange'] ?? [] as $r) {
            $cur[$r['from']] = true;
            $cur[$r['to']] = true;
        }
        $cur = array_keys($cur);
        $best = [];
        foreach ($cur as $x) {
            foreach ($cur as $y) {
                $best[$x][$y] = $x === $y ? 1.0 : 0.0;
            }
        }
        foreach ($cfg['exchange'] ?? [] as $r) {
            $best[$r['from']][$r['to']] = max($best[$r['from']][$r['to']], $r['get'] / $r['give']);
        }
        foreach ($cur as $k) {
            foreach ($cur as $x) {
                foreach ($cur as $y) {
                    $best[$x][$y] = max($best[$x][$y], $best[$x][$k] * $best[$k][$y]);
                }
            }
        }
        foreach ($cur as $x) {
            if ($best[$x][$x] > 1 + 1e-9) {
                throw new \RuntimeException("Exchange rates make $x from nothing: following them in a circle ends with more than it started with");
            }
        }
        foreach ($cfg['markets'] ?? [] as $id => $m) {
            $int = static fn ($k, $max) => !isset($m[$k]) || (is_int($m[$k]) && $m[$k] >= 0 && $m[$k] <= $max);
            if (!preg_match(self::MARKET, (string) $id) || !is_array($m) || !$int('feeBp', 10000) || !$int('bidStepBp', 1000000)
                || !$int('auctionMinMs', self::AUCTION_MAX_MS * 100) || !$int('auctionMaxMs', self::AUCTION_MAX_MS * 100) || !$int('noteMax', 2000)) {
                throw new \RuntimeException("Invalid market \"$id\" in config");
            }
        }
    }

    /** @return array{earnable: bool, tradeable: bool} */
    private function currencyRule(string $c): array
    {
        $r = $this->cfg['currencies'][$c] ?? [];
        return ['earnable' => ($r['earnable'] ?? true) !== false, 'tradeable' => ($r['tradeable'] ?? true) !== false];
    }

    /** @return list<string> */
    private function kindsOf(array $uids): array
    {
        $out = [];
        foreach ($uids as $u) {
            $it = $this->item((string) $u);
            if ($it) {
                $out[] = $it['kind'];
            }
        }
        return $out;
    }

    /** Your `economy_policy` (see the Node hub's `policy`): a refusal becomes a 409 with your code. */
    private function ask(array $e): void
    {
        $p = $this->cfg['economy_policy'] ?? null;
        if (!is_callable($p)) {
            return;
        }
        $r = $p($e);
        if (is_string($r) && $r !== '') {
            self::fail(409, preg_match('/^[a-z][a-z0-9_]{0,31}$/D', $r) ? $r : 'forbidden');
        }
    }

    private function marketRule(string $id): ?array
    {
        $m = $this->cfg['markets'] ?? ['global' => []];
        return array_key_exists($id, $m) && is_array($m[$id]) ? $m[$id] : null;
    }

    /** What the game needs to show money and markets (as the Node hub's `GET /v1/economy`). */
    public function config(): array
    {
        // A map of maps: every level an object, even an empty one (`global: {}`), as in the Node hub.
        $map = static function (array $m): \stdClass {
            $o = new \stdClass();
            foreach ($m as $k => $v) {
                $o->$k = json_decode(json_encode((object) $v), false);
            }
            return $o;
        };
        return ['currencies' => $map($this->cfg['currencies'] ?? []), 'exchange' => array_values($this->cfg['exchange'] ?? []),
            'markets' => $map($this->cfg['markets'] ?? ['global' => []]), 'marketFeeBp' => (int) ($this->cfg['market_fee_bp'] ?? 0)];
    }

    private function now(): int
    {
        return ($this->now)();
    }

    private static function fail(int $status, string $code): never
    {
        throw new Fail($status, $code);
    }

    private function accountExists(string $id): bool
    {
        return (bool) $this->db->one('SELECT 1 FROM m2p_accounts WHERE id = ?', [$id]);
    }

    private function balance(string $account, string $name): int
    {
        return (int) ($this->db->one('SELECT amount FROM m2p_balances WHERE account = ? AND name = ?', [$account, $name])['amount'] ?? 0);
    }

    private function item(string $uid): ?array
    {
        return $this->db->one('SELECT * FROM m2p_items WHERE uid = ?', [$uid]);
    }

    /**
     * An item as it is now, read under a lock (inside a transaction): nobody buys, trades or uses it
     * up meanwhile. The trade or listing it is in is locked first, as those who accept or buy do, so
     * neither waits for the other in a circle.
     */
    private function itemNow(string $uid): ?array
    {
        $lock = $this->db->forUpdate();
        $was = $lock === '' ? null : ($this->item($uid)['locked'] ?? null);
        [$where, $ref] = $was === null ? ['', ''] : explode(':', $was, 2);
        if ($where === 'trade' || $where === 'market') {
            $this->db->one('SELECT id FROM ' . ($where === 'trade' ? 'm2p_trades' : 'm2p_listings') . " WHERE id = ?$lock", [$ref]);
        }
        $it = $this->db->one("SELECT * FROM m2p_items WHERE uid = ?$lock", [$uid]);
        if ($lock !== '' && $it && $it['locked'] !== $was && $it['locked'] !== null) {
            throw new Retry('item moved'); // into another trade or listing since
        }
        return $it;
    }

    /** @return list<array<string, mixed>> */
    private function placements(string $container): array
    {
        $row = $this->db->one('SELECT data FROM m2p_contents WHERE container = ?', [$container]);
        return $row ? (json_decode($row['data'], true) ?: []) : [];
    }

    private function itemView(array $it): array
    {
        return ['uid' => $it['uid'], 'owner' => $it['owner'], 'kind' => $it['kind'], 'attrs' => json_decode($it['attrs'], false), 'locked' => $it['locked']]
            + ((int) $it['held'] > $this->now() ? ['until' => (int) $it['held']] : []);
    }

    /** Owned, unlocked, not a furnished container and not on hold. */
    private function movable(string $account, string $uid): array
    {
        $it = $this->item($uid);
        if (!$it || $it['owner'] !== $account) {
            self::fail(404, 'not_found');
        }
        if ($it['locked'] !== null || $this->placements($uid)) {
            self::fail(409, 'item_locked');
        }
        if ((int) $it['held'] > $this->now()) {
            self::fail(409, 'on_hold');
        }
        return $it;
    }

    // ---- on hold, owed (as in the Node hub)

    /** How much of a currency is on hold: spent as any other, but it goes to no other player yet. */
    private function held(string $account, string $name): int
    {
        return (int) ($this->db->one('SELECT SUM(amount) AS n FROM m2p_holds WHERE account = ? AND name = ? AND until_ms > ?', [$account, $name, $this->now()])['n'] ?? 0);
    }

    private function hold(string $account, string $name, int $amount, int $until): void
    {
        if ($amount <= 0 || $until <= $this->now()) {
            return;
        }
        $this->db->upsert('m2p_holds', ['account' => $account, 'name' => $name, 'until_ms' => $until, 'amount' => 0], ['account', 'name', 'until_ms'], []);
        $this->db->run('UPDATE m2p_holds SET amount = amount + ? WHERE account = ? AND name = ? AND until_ms = ?', [$amount, $account, $name, $until]);
    }

    /** Takes `$amount` off what is on hold, the first to be free first. Returns until when the last of it was (0: none). */
    private function unhold(string $account, string $name, int $amount): int
    {
        if ($amount <= 0) {
            return 0;
        }
        $until = 0;
        foreach ($this->db->all('SELECT until_ms, amount FROM m2p_holds WHERE account = ? AND name = ? AND until_ms > ? ORDER BY until_ms' . $this->db->forUpdate(), [$account, $name, $this->now()]) as $h) {
            $k = min((int) $h['amount'], $amount);
            if ($k <= 0) {
                break;
            }
            $until = max($until, (int) $h['until_ms']);
            $amount -= $k;
            $at = [$account, $name, $h['until_ms']];
            if ($k === (int) $h['amount']) {
                $this->db->run('DELETE FROM m2p_holds WHERE account = ? AND name = ? AND until_ms = ?', $at);
            } else {
                $this->db->run('UPDATE m2p_holds SET amount = amount - ? WHERE account = ? AND name = ? AND until_ms = ?', [$k, ...$at]);
            }
        }
        return $until;
    }

    /** What it has now, read under a lock (inside a transaction). */
    private function balanceNow(string $account, string $name): int
    {
        return (int) ($this->db->one('SELECT amount FROM m2p_balances WHERE account = ? AND name = ?' . $this->db->forUpdate(), [$account, $name])['amount'] ?? 0);
    }

    /** Spends: what is free first. Returns until when what it bought stays on hold (0: it does not), or null if it has not that much. */
    private function pay(string $account, string $name, int $amount): ?int
    {
        if (!$this->db->debit($account, $name, $amount)) {
            return null;
        }
        return $this->unhold($account, $name, $this->held($account, $name) - $this->balanceNow($account, $name));
    }

    /** What an account earns, or is paid by another: what it owes first. */
    private function earn(string $account, string $name, int $amount, int $until = 0): void
    {
        $owed = (int) ($this->db->one('SELECT amount FROM m2p_owed WHERE account = ? AND name = ?' . $this->db->forUpdate(), [$account, $name])['amount'] ?? 0);
        $due = min($amount, $owed);
        if ($due > 0) {
            if ($due === $owed) {
                $this->db->run('DELETE FROM m2p_owed WHERE account = ? AND name = ?', [$account, $name]);
            } else {
                $this->db->run('UPDATE m2p_owed SET amount = amount - ? WHERE account = ? AND name = ?', [$due, $account, $name]);
            }
        }
        $this->db->credit($account, $name, $amount - $due);
        $this->hold($account, $name, $amount - $due, $until);
    }

    /** Whether it has these amounts, none of it on hold: to give another player. */
    private function checkFree(string $account, array $currency): void
    {
        foreach ($currency as $c => $n) {
            $has = $this->balance($account, (string) $c);
            if ($has < $n) {
                self::fail(409, 'insufficient');
            }
            if ($has - $this->held($account, (string) $c) < $n) {
                self::fail(409, 'on_hold');
            }
        }
    }

    /** Whether crediting these amounts keeps every balance exact (≤ 2^53 − 1). */
    private function fits(string $account, array $add): bool
    {
        foreach ($add as [$c, $n]) {
            if ($this->balance($account, $c) + $n > Db::MAX_BALANCE) {
                return false;
            }
        }
        return true;
    }

    /** Conditional lock: fails if someone else changed the item meanwhile. */
    private function lock(string $uid, string $owner, string $tag): void
    {
        if ($this->db->run('UPDATE m2p_items SET locked = ? WHERE uid = ? AND owner = ? AND locked IS NULL', [$tag, $uid, $owner])->rowCount() !== 1) {
            self::fail(409, 'item_locked');
        }
    }

    private static function sortedObject(array $map): \stdClass
    {
        ksort($map, SORT_STRING);
        return (object) $map;
    }

    /** Expires old trade offers and refunds their escrow. */
    public function sweep(): void
    {
        // Closed trades and listings are kept 30 days, then dropped (as in the Node hub).
        if (random_int(0, 199) === 0) {
            $this->purgeClosed();
        }
        // In batches, so a large backlog is cleared without one huge query (openTrade also checks).
        for ($batch = 0; $batch < 20; $batch++) {
            $rows = $this->db->all("SELECT id FROM m2p_trades WHERE status = 'open' AND expires < ? LIMIT 100", [$this->now()]);
            foreach ($rows as $row) {
                $this->expireTrade($row['id']);
            }
            if (count($rows) < 100) {
                break;
            }
        }
        for ($batch = 0; $batch < 20; $batch++) {
            $rows = $this->db->all("SELECT id FROM m2p_listings WHERE status = 'open' AND ends > 0 AND ends <= ? LIMIT 100", [$this->now()]);
            foreach ($rows as $row) {
                try {
                    $this->db->tx(function () use ($row) {
                        $l = $this->db->one('SELECT * FROM m2p_listings WHERE id = ?', [$row['id']]);
                        if ($l && $l['status'] === 'open') {
                            $this->settle($l);
                        }
                    });
                } catch (Fail) {
                    // another request settled it first
                }
            }
            if (count($rows) < 100) {
                break;
            }
        }
    }

    /**
     * Drops trades and listings closed more than 30 days ago (an auction counts from its end, a
     * fixed-price listing from when it was listed), as the Node hub does. `sweep()` calls it now and
     * then.
     *
     * Each time is compared with a column, never with an expression: PDO sends the cutoff as text,
     * and SQLite only turns text into a number when it is compared with a column. Compared with
     * `CASE … END` it stayed text, which SQLite sorts after every number, so every closed listing
     * looked old and was dropped at once, even one sold a second before (a second buyer then got
     * `not_found` instead of `sold_out`).
     */
    public function purgeClosed(): void
    {
        $old = $this->now() - 30 * 86400000;
        $this->db->run("DELETE FROM m2p_trades WHERE status <> 'open' AND expires < ?", [$old]);
        $this->db->run(
            "DELETE FROM m2p_listings WHERE status <> 'open' AND ((ends > 0 AND ends < ?) OR (ends = 0 AND created < ?))",
            [$old, $old],
        );
        // What receipts changed, past what can be undone; and what is no longer on hold.
        $this->db->run('DELETE FROM m2p_undo WHERE at < ? AND done < 2', [$this->now() - $this->undoMs()]);
        $this->db->run('DELETE FROM m2p_used WHERE at < ?', [$this->now() - $this->undoMs()]);
        $this->db->run('DELETE FROM m2p_holds WHERE until_ms <= ?', [$this->now()]);
    }

    /** Ends an auction: the highest bid wins (its money was held since the bid); no bids → the item goes back. */
    private function settle(array $l): void
    {
        $id = $l['id'];
        if ($l['bidder'] !== null) {
            $this->sellTo($l, $l['bidder'], (int) $l['bid']);
            return;
        }
        if ($this->db->run("UPDATE m2p_listings SET status = 'expired' WHERE id = ? AND status = 'open'", [$id])->rowCount() === 1) {
            $this->db->run('UPDATE m2p_items SET locked = NULL WHERE uid = ? AND locked = ?', [$l['uid'], "market:$id"]);
        }
    }

    private function feeBp(array $l): int
    {
        $m = $this->marketRule((string) ($l['market'] ?? 'global'));
        return min(10000, max(0, (int) ($m['feeBp'] ?? $this->cfg['market_fee_bp'] ?? 0)));
    }

    /** Inside a transaction: the item to the buyer, the money (less the fee) to the seller. */
    private function sellTo(array $l, string $buyer, int $amount): void
    {
        $id = $l['id'];
        if ($this->db->run("UPDATE m2p_listings SET status = 'sold', buyer = ? WHERE id = ? AND status = 'open'", [$buyer, $id])->rowCount() !== 1) {
            self::fail(409, 'sold_out');
        }
        $fee = intdiv($amount * $this->feeBp($l), 10000); // exact in 64-bit (amount ≤ 10^12)
        $this->earn($l['seller'], $l['currency'], $amount - $fee);
        $this->markSold($l['uid'], $l['seller'], $buyer, ['currency' => [$l['currency'] => $amount - $fee]], 1, $fee);
        $this->db->run('UPDATE m2p_items SET owner = ?, locked = NULL WHERE uid = ? AND locked = ?', [$buyer, $l['uid'], "market:$id"]);
    }

    private function expireTrade(string $id): void
    {
        $this->db->tx(function () use ($id) {
            $t = $this->db->one('SELECT * FROM m2p_trades WHERE id = ?', [$id]);
            if ($t && $this->db->run("UPDATE m2p_trades SET status = 'expired' WHERE id = ? AND status = 'open'", [$t['id']])->rowCount() === 1) {
                $this->release($t);
            }
        });
    }

    // ----------------------------------------------------------------- receipts

    /** @return list<array{0:string,1:int}>|null */
    private static function amounts(mixed $v, string $key = self::CURRENCY, int $max = self::MAX_AMOUNT): ?array
    {
        if ($v === null) {
            return [];
        }
        if (!$v instanceof \stdClass) {
            return null;
        }
        $out = [];
        foreach (get_object_vars($v) as $k => $n) {
            if (!preg_match($key, (string) $k) || !is_int($n) || $n < 0 || $n > $max || count(get_object_vars($v)) > 32) {
                return null;
            }
            $out[] = [(string) $k, $n];
        }
        return $out;
    }

    /** Validated grant (receipt data, product or admin grant), or null. */
    private function parseGrant(mixed $d, string $uidPrefix): ?array
    {
        if (!$d instanceof \stdClass) {
            return null;
        }
        $add = self::amounts($d->add ?? null);
        $entitle = self::amounts($d->entitle ?? null, self::ENTITLEMENT, self::MAX_ENTITLEMENT_DAYS);
        $list = property_exists($d, 'items') ? $d->items : [];
        if ($add === null || $entitle === null || !is_array($list)) {
            return null;
        }
        $items = [];
        foreach ($list as $i => $x) {
            if (!$x instanceof \stdClass) {
                return null;
            }
            if (property_exists($x, 'uid') && is_string($x->uid) && preg_match(self::RESERVED, $x->uid)) {
                return null;
            }
            $uid = property_exists($x, 'uid') ? $x->uid : "$uidPrefix:$i";
            $attrs = property_exists($x, 'attrs') ? $x->attrs : new \stdClass();
            $kind = $x->kind ?? null;
            if (!is_string($uid) || !preg_match(self::UID, $uid) || !is_string($kind) || !preg_match(self::KIND, $kind)
                || !$attrs instanceof \stdClass || strlen(Canonical::encode($attrs)) > 2048) {
                return null;
            }
            $items[] = [$uid, $kind, $attrs];
        }
        return ['add' => $add, 'items' => $items, 'entitle' => $entitle];
    }

    /**
     * Applies a validated grant. Returns the duplicate uid (and changes nothing) if an item already
     * exists. `$src`: the receipt it comes from (what the account owes is taken first), on hold `$until`;
     * `$gone`: what the same receipt used up, by uid.
     */
    private function applyGrant(string $account, array $g, ?string $src = null, int $until = 0, array $gone = []): ?string
    {
        $seen = [];
        foreach ($g['items'] as [$uid]) {
            if ($this->item($uid) || isset($seen[$uid])) {
                return $uid;
            }
            $seen[$uid] = true;
        }
        foreach ($g['add'] as [$c, $n]) {
            if ($src !== null) {
                $this->earn($account, $c, $n, $until);
            } else {
                $this->db->credit($account, $c, $n);
            }
        }
        foreach ($g['items'] as [$uid, $kind, $attrs]) {
            // Used up before, and here again (dropped, and picked up): the same item, with all that happened to it.
            $was = $src !== null ? ($gone[$uid] ?? $this->usedUp($uid)) : null;
            $by = $src !== null && $this->undoMs() > 0 ? [...($was->src ?? []), $src] : null;
            if ($by !== null && count($by) > self::MAX_SRC) {
                $by = [$by[0], ...array_slice($by, 1 - self::MAX_SRC)];
            }
            $this->db->upsert('m2p_items', ['uid' => $uid, 'owner' => $account, 'kind' => $kind, 'attrs' => Canonical::encode($attrs), 'locked' => null, 'created' => $this->now(), 'held' => $until,
                'src' => $by === null ? null : json_encode($by), 'sold' => ($was->sold ?? null) === null ? null : json_encode($was->sold)], ['uid'], []);
        }
        foreach ($g['entitle'] as [$id, $days]) {
            $cur = $this->db->one('SELECT expires FROM m2p_entitlements WHERE account = ? AND id = ?', [$account, $id]);
            $permanent = $days === 0 || ($cur && $cur['expires'] === null);
            $expires = $permanent ? null : min(max($cur ? (int) $cur['expires'] : 0, $this->now()) + $days * 86400000, 8640000000000000);
            $this->db->upsert('m2p_entitlements', ['account' => $account, 'id' => $id, 'expires' => $expires], ['account', 'id']);
        }
        return null;
    }

    /**
     * Applies a final economy receipt, all-or-nothing:
     * grant (add, items, entitle) · consume (remove, items = uids) · modify (items = [{uid, attrs}])
     * · transact (remove, destroy, modify, add, items, entitle — crafting, paid upgrades, NPC trades).
     * `$until`: what it gives is on hold until then.
     */
    public function applyReceipt(string $id, \stdClass $r, int $until = 0): void
    {
        if (!in_array($r->kind, ['grant', 'consume', 'modify', 'transact'], true)) {
            return;
        }
        $player = (string) $r->player;
        if (!$this->accountExists($player)) {
            ($this->flag)($player, 'economy_unknown_player', $id);
            return;
        }
        $problem = $this->db->tx(fn () => $this->transact($player, $id, self::planOf($r), $until));
        if ($problem !== null) {
            ($this->flag)($player, $problem, $id);
        }
    }

    private static function planOf(\stdClass $r): array
    {
        $d = $r->data;
        $k = $r->kind;
        $grant = null;
        if ($k === 'grant' || $k === 'transact') {
            $grant = new \stdClass();
            foreach (['add', 'items', 'entitle'] as $f) {
                if (property_exists($d, $f)) {
                    $grant->{$f} = $d->{$f};
                }
            }
        }
        return [
            'remove' => $k === 'consume' || $k === 'transact' ? ($d->remove ?? null) : null,
            'destroy' => $k === 'consume' ? ($d->items ?? null) : ($k === 'transact' ? ($d->destroy ?? null) : null),
            'modify' => $k === 'modify' ? ($d->items ?? null) : ($k === 'transact' ? ($d->modify ?? null) : null),
            'grant' => $grant,
        ];
    }

    /** Validates everything, then applies. Returns a flag name if nothing was applied. */
    private function transact(string $player, string $id, array $p, int $until = 0, bool $again = false): ?string
    {
        $remove = self::amounts($p['remove']);
        $destroy = $p['destroy'] ?? [];
        $mods = $p['modify'] ?? [];
        $g = $p['grant'] !== null ? $this->parseGrant($p['grant'], $id) : ['add' => [], 'items' => [], 'entitle' => []];
        if ($remove === null || !is_array($destroy) || array_filter($destroy, static fn ($u) => !is_string($u)) || !is_array($mods) || $g === null) {
            return 'economy_bad_receipt';
        }
        $destroy = array_values(array_unique($destroy));
        if ($again) {
            // Given back after it was undone: an item somebody has by now stays there.
            $g['items'] = array_values(array_filter($g['items'], fn ($it) => !$this->item($it[0]) || in_array($it[0], $destroy, true)));
        }
        foreach ($remove as [$c, $n]) {
            if ($this->balance($player, $c) < $n) {
                return 'economy_insufficient';
            }
        }
        foreach ($destroy as $u) {
            $it = $this->item($u);
            if (!$it || $it['owner'] !== $player || $it['locked'] !== null || $this->placements($u)) {
                return 'economy_item_unavailable';
            }
        }
        $changes = [];
        foreach ($mods as $x) {
            if (!$x instanceof \stdClass || !($x->attrs ?? null) instanceof \stdClass) {
                return 'economy_bad_receipt';
            }
            $it = is_string($x->uid ?? null) ? $this->item($x->uid) : null;
            if (!$it || $it['owner'] !== $player || in_array($it['uid'], $destroy, true) || ($it['locked'] !== null && !str_starts_with($it['locked'], 'in:'))) {
                return 'economy_item_unavailable';
            }
            $next = json_decode($it['attrs'], false);
            foreach (get_object_vars($x->attrs) as $key => $v) {
                if ($v === null) {
                    unset($next->{$key});
                } else {
                    $next->{$key} = $v;
                }
            }
            $enc = Canonical::encode($next);
            if (strlen($enc) > 2048) {
                return 'economy_bad_receipt';
            }
            $changes[] = [$it['uid'], $enc, json_decode($it['attrs'], false), $next];
        }
        $seen = [];
        foreach ($g['items'] as [$uid]) {
            if (($this->item($uid) && !in_array($uid, $destroy, true)) || isset($seen[$uid])) {
                return 'economy_duplicate_item';
            }
            $seen[$uid] = true;
        }
        if (!$this->fits($player, $g['add'])) {
            return 'economy_overflow';
        }
        foreach ($g['add'] as [$c]) {
            if (!$this->currencyRule($c)['earnable']) {
                return 'economy_not_earnable';
            }
        }
        // Apply: pay first, then create. What comes of something on hold is on hold as long.
        foreach ($remove as [$c, $n]) {
            $was = $this->pay($player, $c, $n);
            if ($was === null) {
                throw new Retry('balance changed'); // lost a race: start over on fresh data
            }
            $until = max($until, $was);
        }
        $gone = [];
        foreach ($destroy as $u) {
            $it = $this->item($u);
            $until = max($until, (int) $it['held']);
            $gone[] = ['uid' => $u, 'owner' => $it['owner'], 'kind' => $it['kind'], 'attrs' => json_decode($it['attrs'], false), 'until' => (int) $it['held'], 'src' => $it['src'] === null ? null : json_decode($it['src'], false), 'sold' => $it['sold'] === null ? null : json_decode($it['sold'], false)];
            $this->remove($u);
            if ($it['src'] !== null && $this->undoMs() > 0) {
                $this->db->upsert('m2p_used', ['uid' => $u, 'receipt' => $id, 'at' => $this->now()], ['uid']);
            }
        }
        $mod = [];
        foreach ($changes as [$uid, $enc, $old, $next]) {
            [$was, $set] = [new \stdClass(), new \stdClass()];
            foreach (array_keys(get_object_vars($old) + get_object_vars($next)) as $k) {
                $k = (string) $k;
                if (self::same($old->{$k} ?? null, $next->{$k} ?? null)) {
                    continue;
                }
                if (property_exists($old, $k)) {
                    $was->{$k} = $old->{$k};
                }
                if (property_exists($next, $k)) {
                    $set->{$k} = $next->{$k};
                }
            }
            $mod[] = ['uid' => $uid, 'was' => $was, 'set' => $set];
            $this->db->run('UPDATE m2p_items SET attrs = ? WHERE uid = ?', [$enc, $uid]);
        }
        $ent = [];
        foreach ($g['entitle'] as [$e, $days]) {
            $had = $this->db->one('SELECT expires FROM m2p_entitlements WHERE account = ? AND id = ?', [$player, $e]);
            $ent[] = [$e, $days, $had ? ($had['expires'] === null ? null : (int) $had['expires']) : 0];
        }
        $this->applyGrant($player, $g, $id, $until, array_map(static fn ($x) => (object) $x, array_column($gone, null, 'uid')));
        $some = static fn (array $l) => array_values(array_filter($l, static fn ($x) => $x[1] > 0));
        $this->note($id, $player, array_filter(['add' => $some($g['add']), 'paid' => $some($remove), 'made' => array_column($g['items'], 0), 'gone' => $gone, 'mod' => $mod, 'ent' => $ent]));
        return null;
    }

    private static function same(mixed $a, mixed $b): bool
    {
        return Canonical::encode($a) === Canonical::encode($b);
    }

    private function remove(string $uid): void
    {
        $this->db->run('DELETE FROM m2p_items WHERE uid = ?', [$uid]);
        $this->db->run('DELETE FROM m2p_contents WHERE container = ?', [$uid]);
    }

    /** How long what a receipt changed is kept, to undo it (ms; 0: never). */
    public function undoMs(): int
    {
        return (int) round((float) ($this->cfg['undo_days'] ?? 30) * 86400000);
    }

    /** Keeps what a receipt changed (a leaderboard's score: `$board`), to undo it. */
    public function note(string $id, string $account, array $what, ?array $board = null): void
    {
        if ($this->undoMs() <= 0 || (!$what && !$board)) {
            return;
        }
        $this->db->upsert('m2p_undo', ['receipt' => $id, 'account' => $account, 'at' => $this->now(), 'done' => 0, 'data' => '{}'], ['receipt'], []);
        if ($what) {
            $this->db->run('UPDATE m2p_undo SET data = ? WHERE receipt = ?', [Canonical::encode(json_decode(json_encode($what, JSON_PRESERVE_ZERO_FRACTION | JSON_UNESCAPED_UNICODE), false)), $id]);
        }
        if ($board) {
            $this->db->run('UPDATE m2p_undo SET board = ?, who = ?, score = ?, was = ? WHERE receipt = ?', [$board['name'], $board['player'], $board['score'], $board['was'], $id]);
        }
    }

    // ------------------------------------------------------------------ undoing

    /**
     * Undoes what a receipt changed, inside a transaction (the same as the Node hub's
     * `undoReceipt`, which says how). `$out`: the report. False when it was undone already.
     */
    public function undoReceipt(string $id, string $account, bool $take, array &$out): bool
    {
        $row = $this->db->one('SELECT account, done, data FROM m2p_undo WHERE receipt = ?' . $this->db->forUpdate(), [$id]);
        if ($row && (int) $row['done']) {
            return false;
        }
        $u = $row ? json_decode($row['data'], false) : new \stdClass();
        $who = $row ? (string) $row['account'] : $account;
        if ($row) {
            $this->db->run('UPDATE m2p_undo SET done = 1 WHERE receipt = ?', [$id]);
        }
        foreach (array_reverse($u->made ?? []) as $uid) {
            $this->takeBack($id, $uid, $take, $out);
        }
        foreach (array_reverse($u->mod ?? []) as $m) {
            $it = $this->itemNow($m->uid);
            if (!$it || $it['owner'] !== $who) {
                $out['lost'][] = $m->uid;
                continue;
            }
            if ($it['locked'] !== null && !str_starts_with($it['locked'], 'in:')) {
                $this->detach($it);
            }
            $attrs = json_decode($it['attrs'], false);
            foreach (array_keys(get_object_vars($m->was) + get_object_vars($m->set)) as $k) {
                $k = (string) $k;
                if (!self::same($attrs->{$k} ?? null, $m->set->{$k} ?? null)) {
                    continue; // changed again since
                }
                if (property_exists($m->was, $k)) {
                    $attrs->{$k} = $m->was->{$k};
                } else {
                    unset($attrs->{$k});
                }
            }
            $this->db->run('UPDATE m2p_items SET attrs = ? WHERE uid = ?', [Canonical::encode($attrs), $m->uid]);
        }
        foreach ($u->gone ?? [] as $g) {
            if ($this->itemNow($g->uid)) {
                $out['lost'][] = $g->uid;
            } else {
                $this->db->upsert('m2p_items', ['uid' => $g->uid, 'owner' => $who, 'kind' => $g->kind, 'attrs' => Canonical::encode($g->attrs), 'locked' => null, 'created' => $this->now(),
                    'held' => $g->until, 'src' => $g->src === null ? null : json_encode($g->src), 'sold' => $g->sold === null ? null : json_encode($g->sold)], ['uid'], []);
            }
            $this->db->run('DELETE FROM m2p_used WHERE uid = ? AND receipt = ?', [$g->uid, $id]);
        }
        foreach ($u->paid ?? [] as [$c, $n]) {
            $this->db->credit($who, $c, min($n, Db::MAX_BALANCE - $this->balanceNow($who, $c)));
        }
        foreach ($u->add ?? [] as [$c, $n]) {
            $this->charge($who, $c, $n, $out);
        }
        foreach (array_reverse($u->ent ?? []) as [$e, $days, $was]) {
            $this->disentitle($who, $e, $days, $was);
        }
        $out['undone'][] = ['id' => $id, 'account' => $who];
        return true;
    }

    /**
     * Gives back what was undone by mistake, inside a transaction (the same as the Node hub's
     * `restoreReceipt`, which says how). False, and nothing changes, if what it took is no longer there.
     */
    public function restoreReceipt(string $id, \stdClass $r): bool
    {
        $was = $this->db->one('SELECT * FROM m2p_undo WHERE receipt = ?' . $this->db->forUpdate(), [$id]);
        $this->db->run('DELETE FROM m2p_undo WHERE receipt = ?', [$id]);
        if (in_array($r->kind, ['grant', 'consume', 'modify', 'transact'], true) && $this->transact((string) $r->player, $id, self::planOf($r), 0, true) !== null) {
            if ($was) {
                $this->db->upsert('m2p_undo', $was, ['receipt'], []);
            }
            return false;
        }
        foreach ($was ? (json_decode($was['data'], false)->kept ?? []) : [] as $k) {
            foreach (get_object_vars($k->currency) as $c => $n) {
                $this->earn($k->by, (string) $c, min($n, Db::MAX_BALANCE - $this->balanceNow($k->by, (string) $c)));
            }
            foreach ($k->items as $g) {
                if (!$this->itemNow($g->uid)) {
                    $this->db->upsert('m2p_items', ['uid' => $g->uid, 'owner' => $k->by, 'kind' => $g->kind, 'attrs' => Canonical::encode($g->attrs), 'locked' => null, 'created' => $this->now(),
                        'held' => $g->until, 'src' => $g->src === null ? null : json_encode($g->src), 'sold' => null], ['uid'], []);
                }
            }
        }
        return true;
    }

    /** An item another receipt used up (a craft, a drop), as it was then, with that receipt (`by`). */
    private function usedUp(string $uid): ?\stdClass
    {
        $by = $this->db->one('SELECT receipt FROM m2p_used WHERE uid = ?', [$uid])['receipt'] ?? null;
        $row = $by === null ? null : $this->db->one('SELECT data FROM m2p_undo WHERE receipt = ?', [$by]);
        foreach ($row ? (json_decode($row['data'], false)->gone ?? []) : [] as $x) {
            if ($x->uid === $uid) {
                $x->by = $by;
                return $x;
            }
        }
        return null;
    }

    private function takeBack(string $id, string $uid, bool $take, array &$out): void
    {
        $it = $this->itemNow($uid);
        if (!$it) {
            // Used up by another receipt (a craft): undone with it, unless whoever used it had paid for it and cannot be paid back.
            $g = $this->usedUp($uid);
            if (!$g || !in_array($id, $g->src ?? [], true)) {
                $out['lost'][] = $uid;
                return;
            }
            if ($g->sold !== null && !$take && !$this->canUnsell($g->sold)) {
                $this->keepSold($id, $uid, $g->kind, $g->owner, $g->sold, $out);
                return;
            }
            $this->undoReceipt($g->by, $g->owner, $take, $out);
            $it = $this->itemNow($uid);
        }
        if (!$it || $it['src'] === null || !in_array($id, json_decode($it['src'], true), true)) {
            $out['lost'][] = $uid; // gone, or another of the same name made since
            return;
        }
        $sold = $it['sold'] === null ? [] : json_decode($it['sold'], false);
        if ($sold && !$take && !$this->canUnsell($sold)) {
            $this->keepSold($id, $uid, $it['kind'], $it['owner'], $sold, $out);
            $this->db->run('UPDATE m2p_items SET src = NULL, sold = NULL WHERE uid = ?', [$uid]);
            return;
        }
        $out['items'][] = ['uid' => $uid, 'kind' => $it['kind'], 'owner' => $it['owner']];
        $this->detach($it);
        $this->remove($uid);
        foreach (array_reverse($sold) as $sale) {
            $this->unsell($sale, $out);
        }
    }

    /** Whether every one of these sales can be undone whole, the last first: whoever was paid still has it all. */
    private function canUnsell(array $sales): bool
    {
        $now = $moved = [];
        $has = function (string $a, string $c) use (&$now): int {
            return $now["$a|$c"] ??= $this->balanceNow($a, $c);
        };
        foreach (array_reverse($sales) as $s) {
            if ($s->part ?? false) {
                return false;
            }
            foreach (get_object_vars($s->currency) as $c => $n) {
                $c = (string) $c;
                $left = $has($s->by, $c) - $n;
                if ($left < 0) {
                    return false;
                }
                $now["{$s->by}|$c"] = $left;
                $back = $has($s->to, $c) + $n + ($s->fee->{$c} ?? 0);
                if ($back > Db::MAX_BALANCE) {
                    return false;
                }
                $now["{$s->to}|$c"] = $back;
            }
            foreach ($s->items as $x) {
                $j = $this->itemNow($x);
                if (!$j || $j['owner'] !== $s->by || $j['sold'] !== null || isset($moved[$x])) {
                    return false;
                }
                $moved[$x] = true;
            }
        }
        return true;
    }

    /** What was paid goes back to whoever paid, as far as whoever got it still has it; the market's fee too, if all of it does. */
    private function unsell(\stdClass $s, array &$out): void
    {
        foreach (get_object_vars($s->currency) as $c => $n) {
            $c = (string) $c;
            $amount = min($n, $this->balanceNow($s->by, $c));
            $back = $amount === $n ? ($s->fee->{$c} ?? 0) : 0;
            if ($this->balanceNow($s->to, $c) + $amount + $back > Db::MAX_BALANCE) {
                continue;
            }
            $this->unhold($s->by, $c, $amount);
            if (!$this->db->debit($s->by, $c, $amount)) {
                throw new Retry('balance changed');
            }
            $this->db->credit($s->to, $c, $amount + $back);
            if ($amount + $back > 0) {
                $out['refunds'][] = ['from' => $s->by, 'to' => $s->to, 'currency' => $c, 'amount' => $amount, 'fee' => $back];
            }
        }
        foreach ($s->items as $x) {
            $j = $this->itemNow($x);
            if ($j && $j['owner'] === $s->by && $j['sold'] === null) {
                $this->detach($j);
                $this->db->run('UPDATE m2p_items SET owner = ? WHERE uid = ?', [$s->to, $x]);
            }
        }
    }

    /** An item somebody paid for stays with whoever has it: its first seller loses what it got for it instead. */
    private function keepSold(string $id, string $uid, string $kind, string $owner, array $sales, array &$out): void
    {
        $sold = $sales[0];
        $lost = [];
        $out['kept'][] = ['uid' => $uid, 'kind' => $kind, 'owner' => $owner, 'seller' => $sold->by, 'paid' => ['currency' => $sold->currency, 'items' => $sold->items]];
        foreach (get_object_vars($sold->currency) as $c => $n) {
            $this->charge($sold->by, (string) $c, $n, $out);
        }
        foreach ($sold->items as $x) {
            $j = $this->itemNow($x);
            if ($j && $j['owner'] === $sold->by && $j['sold'] === null) {
                $out['items'][] = ['uid' => $x, 'kind' => $j['kind'], 'owner' => $sold->by];
                $lost[] = ['uid' => $x, 'kind' => $j['kind'], 'attrs' => json_decode($j['attrs'], false), 'until' => (int) $j['held'], 'src' => $j['src'] === null ? null : json_decode($j['src'], false)];
                $this->detach($j);
                $this->remove($x);
            }
        }
        // What the seller lost, to give it back if the receipt is (`restoreReceipt`). `done` 2: not dropped after `undo_days`.
        $row = $this->db->one('SELECT data FROM m2p_undo WHERE receipt = ?', [$id]);
        if ($row) {
            $u = json_decode($row['data'], false);
            $u->kept = [...($u->kept ?? []), ['uid' => $uid, 'by' => $sold->by, 'currency' => $sold->currency, 'items' => $lost]];
            $this->db->run('UPDATE m2p_undo SET done = 2, data = ? WHERE receipt = ?', [Canonical::encode(json_decode(json_encode($u, JSON_PRESERVE_ZERO_FRACTION | JSON_UNESCAPED_UNICODE), false)), $id]);
        }
    }

    /** Takes an amount from an account: what it has, and the rest it owes. */
    private function charge(string $account, string $name, int $amount, array &$out): void
    {
        $taken = min($amount, $this->balanceNow($account, $name));
        $due = $amount - $taken;
        $this->unhold($account, $name, $taken);
        if (!$this->db->debit($account, $name, $taken)) {
            throw new Retry('balance changed');
        }
        if ($due > 0) {
            $this->db->upsert('m2p_owed', ['account' => $account, 'name' => $name, 'amount' => 0], ['account', 'name'], []);
            $this->db->run('UPDATE m2p_owed SET amount = CASE WHEN amount > ? THEN ? ELSE amount + ? END WHERE account = ? AND name = ?', [Db::MAX_BALANCE - $due, Db::MAX_BALANCE, $due, $account, $name]);
        }
        $this->took($out, $account, $name, $taken, $due);
    }

    private function took(array &$out, string $account, string $currency, int $taken, int $owed): void
    {
        foreach ($out['money'] as &$row) {
            if ($row['account'] === $account && $row['currency'] === $currency) {
                $row['taken'] += $taken;
                $row['owed'] += $owed;
                return;
            }
        }
        unset($row);
        $out['money'][] = ['account' => $account, 'currency' => $currency, 'taken' => $taken, 'owed' => $owed];
    }

    private function disentitle(string $account, string $id, int $days, ?int $was): void
    {
        $row = $this->db->one('SELECT expires FROM m2p_entitlements WHERE account = ? AND id = ?', [$account, $id]);
        if (!$row || $was === null) {
            return;
        }
        // For good only thanks to this one: as before it. Else its days less.
        $next = $row['expires'] === null ? ($days === 0 ? $was : null) : (int) $row['expires'] - $days * 86400000;
        if ($next !== null && $next <= $this->now()) {
            $this->db->run('DELETE FROM m2p_entitlements WHERE account = ? AND id = ?', [$account, $id]);
        } else {
            $this->db->run('UPDATE m2p_entitlements SET expires = ? WHERE account = ? AND id = ?', [$next, $account, $id]);
        }
    }

    /** Out of whatever holds it: a trade (cancelled), the market (cancelled, the bid given back), a container. What it contains is out of it too. */
    private function detach(array $it): void
    {
        [$where, $ref] = $it['locked'] === null ? ['', ''] : explode(':', $it['locked'], 2);
        if ($where === 'trade') {
            $t = $this->db->one('SELECT * FROM m2p_trades WHERE id = ?', [$ref]);
            if (!$t || $this->db->run("UPDATE m2p_trades SET status = 'cancelled' WHERE id = ? AND status = 'open'", [$ref])->rowCount() !== 1) {
                throw new Retry('trade closed'); // accepted a moment ago: start over on fresh data
            }
            $this->release($t);
        } elseif ($where === 'market') {
            $l = $this->db->one('SELECT * FROM m2p_listings WHERE id = ?' . $this->db->forUpdate(), [$ref]);
            if (!$l || $this->db->run("UPDATE m2p_listings SET status = 'cancelled' WHERE id = ? AND status = 'open'", [$ref])->rowCount() !== 1) {
                throw new Retry('listing closed'); // sold a moment ago
            }
            if ($l['bidder'] !== null) {
                $this->earn($l['bidder'], $l['currency'], (int) $l['bid']);
            }
        } elseif ($where === 'in') {
            $rest = array_values(array_filter($this->placements($ref), static fn ($e) => $e['uid'] !== $it['uid']));
            $this->db->run('UPDATE m2p_contents SET version = version + 1, data = ? WHERE container = ?', [json_encode($rest), $ref]);
        }
        $this->db->run('UPDATE m2p_items SET locked = NULL WHERE uid = ?', [$it['uid']]);
        $this->db->run('UPDATE m2p_items SET locked = NULL WHERE locked = ?', ['in:' . $it['uid']]);
    }

    /** Remembers that something made by a receipt was paid for. `$given`: how many things went for that price (each its part of it). */
    private function markSold(string $uid, string $by, string $to, array $paid, int $given, int $fee = 0): void
    {
        [$items, $currency] = [$paid['items'] ?? [], $paid['currency'] ?? []];
        $it = $this->item($uid);
        if (!$it || $it['src'] === null || (!$items && !$currency)) {
            return;
        }
        $sales = $it['sold'] === null ? [] : json_decode($it['sold'], false);
        if (count($sales) >= self::MAX_SALES) {
            $this->db->run('UPDATE m2p_items SET src = NULL, sold = NULL WHERE uid = ?', [$uid]);
            return;
        }
        $share = array_filter(array_map(static fn ($n) => intdiv((int) $n, $given), $currency));
        $sales[] = ['by' => $by, 'to' => $to, 'currency' => (object) $share, 'items' => $given === 1 ? array_values($items) : []]
            + ($fee > 0 ? ['fee' => (object) [array_key_first($currency) => $fee]] : []) + ($given > 1 ? ['part' => true] : []);
        $this->db->run('UPDATE m2p_items SET sold = ? WHERE uid = ?', [json_encode($sales), $uid]);
    }

    /** Admin compensation / support grant (logged as a flag). */
    public function adminGrant(string $account, mixed $data): array
    {
        if (!$this->accountExists($account)) {
            self::fail(404, 'not_found');
        }
        $this->give($account, $data, 'admin');
        ($this->flag)($account, 'admin_grant', mb_substr(Canonical::encode($data), 0, 500));
        return $this->assets($account);
    }

    /** How many items it has. */
    public function itemsOf(string $account): int
    {
        return (int) $this->db->one('SELECT COUNT(*) AS n FROM m2p_items WHERE owner = ?', [$account])['n'];
    }

    /** Gives an account what the operator decided (support, or a publication's gift). `$why`: how its items' uids begin. */
    public function give(string $account, mixed $data, string $why): void
    {
        $g = $this->parseGrant($data, "$why:" . ($this->uuid)());
        if ($g === null) {
            self::fail(400, 'bad_request');
        }
        $this->db->tx(function () use ($account, $g) {
            if ($this->applyGrant($account, $g) !== null) {
                self::fail(409, 'conflict');
            }
        });
    }

    /** Whether that can be given to many: it is something, and no item says its uid (each player gets its own). */
    public function mayGive(mixed $data): bool
    {
        $g = $this->parseGrant($data, 'gift:0');
        return $g !== null && $g['add'] + $g['items'] + $g['entitle'] && !array_filter($g['items'], static fn ($x) => !str_starts_with($x[0], 'gift:0:'));
    }

    // ------------------------------------------------------------------ reading

    public function assets(string $account, ?string $after = null, int $limit = 1000): array
    {
        $limit = min(1000, max(1, $limit));
        $balances = [];
        foreach ($this->db->all('SELECT name, amount FROM m2p_balances WHERE account = ? AND amount > 0', [$account]) as $b) {
            $balances[$b['name']] = (int) $b['amount'];
        }
        $items = $after !== null && $after !== ''
            ? $this->db->all('SELECT * FROM m2p_items WHERE owner = ? AND uid > ?', [$account, $after])
            : $this->db->all('SELECT * FROM m2p_items WHERE owner = ?', [$account]);
        usort($items, static fn ($a, $b) => strcmp($a['uid'], $b['uid']));
        $more = count($items) > $limit;
        $items = array_slice($items, 0, $limit);
        $next = $more ? $items[count($items) - 1]['uid'] : null;
        $ents = [];
        foreach ($this->db->all('SELECT id, expires FROM m2p_entitlements WHERE account = ? AND (expires IS NULL OR expires > ?)', [$account, $this->now()]) as $e) {
            $ents[$e['id']] = $e['expires'] === null ? null : (int) $e['expires'];
        }
        [$held, $owed] = [[], []];
        foreach ($this->db->all('SELECT name, SUM(amount) AS n, MAX(until_ms) AS u FROM m2p_holds WHERE account = ? AND until_ms > ? AND amount > 0 GROUP BY name', [$account, $this->now()]) as $h) {
            $held[$h['name']] = (object) ['amount' => (int) $h['n'], 'until' => (int) $h['u']];
        }
        foreach ($this->db->all('SELECT name, amount FROM m2p_owed WHERE account = ? AND amount > 0', [$account]) as $o) {
            $owed[$o['name']] = (int) $o['amount'];
        }
        return ['account' => $account, 'next' => $next, 'balances' => self::sortedObject($balances), 'items' => array_map(fn ($i) => $this->itemView($i), $items), 'entitlements' => self::sortedObject($ents)]
            + ($held ? ['held' => self::sortedObject($held)] : []) + ($owed ? ['owed' => self::sortedObject($owed)] : []);
    }

    // --------------------------------------------------------------------- shop

    /** @return list<array<string, mixed>> */
    private function catalog(): array
    {
        return array_values((array) ($this->cfg['catalog'] ?? []));
    }

    /** Categories are the start of a kind: `weapon` holds `weapon` and every `weapon.*` (as in the Node hub). */
    public static function inCategory(string $kind, ?string $category): bool
    {
        return $category === null || $category === '' || $kind === $category || str_starts_with($kind, $category . '.');
    }

    public function shop(?string $category = null, ?string $currency = null): array
    {
        $out = [];
        foreach ($this->catalog() as $e) {
            if (!self::inCategory($e['kind'], $category) || ($currency !== null && $currency !== '' && $e['price']['currency'] !== $currency)) {
                continue;
            }
            $out[] = $e + ['available' => empty($e['unique']) || !$this->item('shop:' . $e['sku'])];
        }
        return ['entries' => $out];
    }

    /** Refuses a purchase or trade that would take `$account` past `max_items` (see the Node hub's `maxItems`). */
    private function room(string $account, int $incoming, int $outgoing = 0): void
    {
        $max = (int) ($this->cfg['max_items'] ?? 100000);
        if ($max > 0 && $incoming > $outgoing
            && (int) $this->db->one('SELECT COUNT(*) AS n FROM m2p_items WHERE owner = ?', [$account])['n'] + $incoming - $outgoing > $max) {
            self::fail(409, 'limit_reached');
        }
    }

    public function buy(string $account, string $sku): array
    {
        $e = null;
        foreach ($this->catalog() as $c) {
            if (($c['sku'] ?? null) === $sku) {
                $e = $c;
            }
        }
        if (!$e) {
            self::fail(404, 'not_found');
        }
        $unique = !empty($e['unique']);
        if ($unique && $this->item("shop:$sku")) {
            self::fail(409, 'sold_out');
        }
        [$currency, $amount] = [(string) $e['price']['currency'], (int) $e['price']['amount']];
        if ($this->balance($account, $currency) < $amount) {
            self::fail(409, 'insufficient');
        }
        $this->room($account, 1);
        $this->ask(['action' => 'shop', 'account' => $account, 'ref' => $sku, 'kind' => (string) $e['kind'], 'currency' => $currency, 'amount' => $amount]);
        return $this->db->tx(function () use ($account, $e, $unique, $sku, $currency, $amount) {
            $until = $this->pay($account, $currency, $amount) ?? self::fail(409, 'insufficient');
            $uid = $unique ? "shop:$sku" : "shop:$sku:" . ($this->uuid)();
            $attrs = Canonical::encode(json_decode(json_encode((object) ($e['attrs'] ?? [])), false));
            try {
                // A unique item's uid is its sku: the primary key lets only the first buyer in.
                $this->db->run('INSERT INTO m2p_items (uid, owner, kind, attrs, locked, created, held) VALUES (?, ?, ?, ?, NULL, ?, ?)', [$uid, $account, (string) $e['kind'], $attrs, $this->now(), $until]);
            } catch (\PDOException) {
                self::fail(409, 'sold_out');
            }
            return $this->itemView($this->item($uid));
        });
    }

    // ------------------------------------------------------------------- trades

    /** Normalised bundle (only `items` and `currency`, validated) or 400. */
    private static function bundle(mixed $b): array
    {
        if (!$b instanceof \stdClass) {
            self::fail(400, 'bad_request');
        }
        $out = [];
        if (property_exists($b, 'items')) {
            if (!is_array($b->items) || count($b->items) > 50) {
                self::fail(400, 'bad_request');
            }
            foreach ($b->items as $u) {
                if (!is_string($u) || !preg_match(self::UID, $u)) {
                    self::fail(400, 'bad_request');
                }
            }
            if (count(array_unique($b->items)) !== count($b->items)) {
                self::fail(400, 'bad_request');
            }
            $out['items'] = array_values($b->items);
        }
        if (property_exists($b, 'currency')) {
            if (!$b->currency instanceof \stdClass) {
                self::fail(400, 'bad_request');
            }
            $cur = [];
            foreach (get_object_vars($b->currency) as $k => $n) {
                if (!preg_match(self::CURRENCY, (string) $k) || !is_int($n) || $n <= 0 || $n > self::MAX_AMOUNT) {
                    self::fail(400, 'bad_request');
                }
                $cur[(string) $k] = $n;
            }
            $out['currency'] = $cur;
        }
        return $out;
    }

    private static function bundleOut(array $b): \stdClass
    {
        $o = new \stdClass();
        if (isset($b['items'])) {
            $o->items = $b['items'];
        }
        if (isset($b['currency'])) {
            $o->currency = self::sortedObject($b['currency']);
        }
        return $o;
    }

    private static function tradeView(array $t): array
    {
        return ['id' => $t['id'], 'from' => $t['from_acc'], 'to' => $t['to_acc'], 'give' => self::bundleOut(json_decode($t['give'], true)),
            'get' => self::bundleOut(json_decode($t['want'], true)), 'status' => $t['status'], 'expires' => (int) $t['expires']];
    }

    /** `$blocked($from, $to)`: either side blocked the other (the offer then looks like one to an unknown account). */
    public function offer(string $from, \stdClass $body, ?\Closure $blocked = null): array
    {
        $to = $body->to ?? null;
        if (!is_string($to) || strlen($to) > 36) {
            self::fail(400, 'bad_request');
        }
        $ttl = $body->ttlMs ?? null;
        if ($ttl !== null && (!is_int($ttl) || $ttl <= 0)) {
            self::fail(400, 'bad_request');
        }
        $give = self::bundle($body->give ?? null);
        $get = self::bundle($body->get ?? null);
        foreach ([...array_keys($give['currency'] ?? []), ...array_keys($get['currency'] ?? [])] as $c) {
            if (!$this->currencyRule((string) $c)['tradeable']) {
                self::fail(409, 'not_accepted');
            }
        }
        $empty = static fn (array $b) => empty($b['items']) && empty($b['currency']);
        if ($empty($give) && $empty($get)) {
            self::fail(400, 'bad_request'); // nothing for nothing
        }
        if ($to === $from || !$this->accountExists($to) || ($blocked && $blocked($from, $to))) {
            self::fail(404, 'not_found');
        }
        foreach ($give['items'] ?? [] as $u) {
            $this->movable($from, $u);
        }
        $this->checkFree($from, $give['currency'] ?? []);
        $this->ask(['action' => 'offer', 'account' => $from, 'to' => $to, 'give' => self::bundleOut($give), 'get' => self::bundleOut($get),
            'kinds' => $this->kindsOf([...($give['items'] ?? []), ...($get['items'] ?? [])])]);
        $maxT = (int) ($this->cfg['max_open_trades'] ?? 50);
        if ($maxT > 0 && (int) $this->db->one("SELECT COUNT(*) AS n FROM m2p_trades WHERE from_acc = ? AND status = 'open' AND expires > ?", [$from, $this->now()])['n'] >= $maxT) {
            self::fail(409, 'limit_reached');
        }
        $id = ($this->uuid)();
        $expires = $this->now() + min($ttl ?? (int) ($this->cfg['trade_ttl_ms'] ?? 600000), 86400000);
        return $this->db->tx(function () use ($id, $from, $to, $give, $get, $expires) {
            foreach ($give['items'] ?? [] as $u) {
                $this->lock($u, $from, "trade:$id");
            }
            foreach ($give['currency'] ?? [] as $c => $n) {
                if (!$this->db->debitFree($from, $c, $n, $this->now())) {
                    self::fail(409, 'insufficient');
                }
            }
            $this->db->run("INSERT INTO m2p_trades (id, from_acc, to_acc, give, want, status, expires) VALUES (?, ?, ?, ?, ?, 'open', ?)",
                [$id, $from, $to, json_encode($give), json_encode($get), $expires]);
            return self::tradeView($this->db->one('SELECT * FROM m2p_trades WHERE id = ?', [$id]));
        });
    }

    private function release(array $t): void
    {
        $give = json_decode($t['give'], true);
        foreach ($give['items'] ?? [] as $u) {
            $this->db->run('UPDATE m2p_items SET locked = NULL WHERE uid = ? AND locked = ?', [$u, 'trade:' . $t['id']]);
        }
        foreach ($give['currency'] ?? [] as $c => $n) {
            $this->earn($t['from_acc'], (string) $c, (int) $n);
        }
    }

    private function openTrade(string $id): array
    {
        $t = $this->db->one('SELECT * FROM m2p_trades WHERE id = ?', [$id]);
        if (!$t) {
            self::fail(404, 'not_found');
        }
        if ($t['status'] === 'open' && (int) $t['expires'] < $this->now()) {
            $this->expireTrade($id); // expired since the last sweep
            self::fail(409, 'expired');
        }
        if ($t['status'] === 'expired') {
            self::fail(409, 'expired');
        }
        if ($t['status'] !== 'open') {
            self::fail(409, 'conflict');
        }
        return $t;
    }

    public function accept(string $account, string $id): array
    {
        $t = $this->openTrade($id);
        if ($t['to_acc'] !== $account) {
            self::fail(403, 'forbidden');
        }
        $give = json_decode($t['give'], true);
        $get = json_decode($t['want'], true);
        foreach ($get['items'] ?? [] as $u) {
            $this->movable($account, $u);
        }
        $this->checkFree($account, $get['currency'] ?? []);
        [$gives, $gets] = [count($give['items'] ?? []), count($get['items'] ?? [])];
        $this->room($account, $gives, $gets);
        $this->room($t['from_acc'], $gets, $gives);
        $this->ask(['action' => 'accept', 'account' => $account, 'to' => $t['from_acc'], 'ref' => $id, 'give' => self::bundleOut($get), 'get' => self::bundleOut($give),
            'kinds' => $this->kindsOf([...($give['items'] ?? []), ...($get['items'] ?? [])])]);
        return $this->db->tx(function () use ($t, $id, $account, $give, $get) {
            if ($this->db->run("UPDATE m2p_trades SET status = 'done' WHERE id = ? AND status = 'open'", [$id])->rowCount() !== 1) {
                self::fail(409, 'conflict');
            }
            $all = static fn (array $b) => count($b['items'] ?? []) + count($b['currency'] ?? []);
            foreach ($get['items'] ?? [] as $u) {
                $this->markSold($u, $account, $t['from_acc'], $give, $all($get));
                if ($this->db->run('UPDATE m2p_items SET owner = ? WHERE uid = ? AND owner = ? AND locked IS NULL', [$t['from_acc'], $u, $account])->rowCount() !== 1) {
                    self::fail(409, 'item_locked');
                }
            }
            foreach ($get['currency'] ?? [] as $c => $n) {
                if (!$this->db->debitFree($account, (string) $c, $n, $this->now())) {
                    self::fail(409, 'insufficient');
                }
                $this->earn($t['from_acc'], (string) $c, $n);
            }
            foreach ($give['items'] ?? [] as $u) {
                $this->markSold($u, $t['from_acc'], $account, $get, $all($give));
                $this->db->run('UPDATE m2p_items SET owner = ?, locked = NULL WHERE uid = ? AND locked = ?', [$account, $u, "trade:$id"]);
            }
            foreach ($give['currency'] ?? [] as $c => $n) {
                $this->earn($account, (string) $c, $n);
            }
            return self::tradeView($this->db->one('SELECT * FROM m2p_trades WHERE id = ?', [$id]));
        });
    }

    public function cancelTrade(string $account, string $id): array
    {
        $t = $this->openTrade($id);
        if ($t['from_acc'] !== $account && $t['to_acc'] !== $account) {
            self::fail(403, 'forbidden');
        }
        return $this->db->tx(function () use ($t, $id) {
            if ($this->db->run("UPDATE m2p_trades SET status = 'cancelled' WHERE id = ? AND status = 'open'", [$id])->rowCount() !== 1) {
                self::fail(409, 'conflict');
            }
            $this->release($t);
            return self::tradeView($this->db->one('SELECT * FROM m2p_trades WHERE id = ?', [$id]));
        });
    }

    public function myTrades(string $account): array
    {
        $rows = $this->db->all("SELECT * FROM m2p_trades WHERE status = 'open' AND (from_acc = ? OR to_acc = ?) ORDER BY expires, id", [$account, $account]);
        return ['trades' => array_map([self::class, 'tradeView'], $rows)];
    }

    // ------------------------------------------------------------------- market

    private function minBid(array $l): int
    {
        $bid = (int) $l['bid'];
        $step = (int) ($this->marketRule((string) ($l['market'] ?? 'global'))['bidStepBp'] ?? self::BID_STEP_BP);
        return $bid > 0 ? $bid + max(1, intdiv($bid * $step, 10000)) : (int) $l['price'];
    }

    /** The bidder's account is shown only to the bidder and the seller (as in the Node hub). */
    private function listingView(array $l, ?string $viewer = null): array
    {
        $it = $this->item($l['uid']);
        $ends = (int) ($l['ends'] ?? 0);
        return ['id' => $l['id'], 'seller' => $l['seller'], 'uid' => $l['uid'], 'kind' => $l['kind'],
            'attrs' => $it ? json_decode($it['attrs'], false) : new \stdClass(),
            'price' => ['currency' => $l['currency'], 'amount' => (int) $l['price']], 'status' => $l['status'], 'buyer' => $l['buyer'],
            'market' => (string) ($l['market'] ?? 'global'), 'note' => (string) ($l['note'] ?? ''),
            'auction' => $ends ? ['endsAt' => $ends, 'bid' => (int) $l['bid'] ?: null, 'bidder' => $viewer !== null && ($viewer === $l['bidder'] || $viewer === $l['seller']) ? $l['bidder'] : null, 'buyout' => (int) $l['buyout'] ?: null, 'minBid' => $this->minBid($l)] : null];
    }

    /** A fixed price or an auction, on one market, with an optional note (cleaned by the caller). */
    public function list(string $account, \stdClass $body, string $note = ''): array
    {
        $uid = $body->uid ?? null;
        $price = $body->price ?? null;
        if (!is_string($uid) || !preg_match(self::UID, $uid) || !$price instanceof \stdClass || !is_string($price->currency ?? null)
            || !preg_match(self::CURRENCY, $price->currency) || !is_int($price->amount ?? null) || $price->amount <= 0 || $price->amount > self::MAX_AMOUNT) {
            self::fail(400, 'bad_request');
        }
        $market = $body->market ?? 'global';
        if (!is_string($market) || !preg_match(self::MARKET, $market)) {
            self::fail(400, 'bad_request');
        }
        $m = $this->marketRule($market) ?? self::fail(404, 'not_found');
        $a = $body->auction ?? null;
        if ($a !== null) {
            $ok = $a instanceof \stdClass && is_int($a->ms ?? null) && $a->ms >= (int) ($m['auctionMinMs'] ?? self::AUCTION_MIN_MS) && $a->ms <= (int) ($m['auctionMaxMs'] ?? self::AUCTION_MAX_MS)
                && (!property_exists($a, 'buyout') || (is_int($a->buyout) && $a->buyout > $price->amount && $a->buyout <= self::MAX_AMOUNT));
            if (!$ok) {
                self::fail(400, 'bad_request');
            }
        }
        if (mb_strlen($note) > (int) ($m['noteMax'] ?? 200)) {
            self::fail(400, 'bad_request');
        }
        if (!$this->currencyRule($price->currency)['tradeable'] || (isset($m['currencies']) && !in_array($price->currency, $m['currencies'], true))
            || ($a !== null && ($m['auctions'] ?? true) === false)) {
            self::fail(409, 'not_accepted');
        }
        $it = $this->movable($account, $uid);
        $maxL = (int) ($this->cfg['max_open_listings'] ?? 500);
        if ($maxL > 0 && (int) $this->db->one("SELECT COUNT(*) AS n FROM m2p_listings WHERE seller = ? AND status = 'open'", [$account])['n'] >= $maxL) {
            self::fail(409, 'limit_reached');
        }
        $this->ask(['action' => 'list', 'account' => $account, 'market' => $market, 'ref' => $uid, 'kind' => $it['kind'], 'currency' => $price->currency, 'amount' => $price->amount, 'auction' => $a !== null]);
        $id = ($this->uuid)();
        $ends = $a !== null ? $this->now() + $a->ms : 0;
        $buyout = $a !== null ? (int) ($a->buyout ?? 0) : 0;
        return $this->db->tx(function () use ($id, $account, $uid, $it, $price, $market, $note, $ends, $buyout) {
            $this->lock($uid, $account, "market:$id");
            $this->db->run("INSERT INTO m2p_listings (id, seller, uid, kind, currency, price, status, buyer, created, market, note, ends, bid, bidder, buyout) VALUES (?, ?, ?, ?, ?, ?, 'open', NULL, ?, ?, ?, ?, 0, NULL, ?)",
                [$id, $account, $uid, $it['kind'], $price->currency, $price->amount, $this->now(), $market, $note, $ends, $buyout]);
            return $this->listingView($this->db->one('SELECT * FROM m2p_listings WHERE id = ?', [$id]), $account);
        });
    }

    /** Open listings, oldest first, a page at a time (`after` = the previous page's `next`). Same as the Node hub. */
    public function market(?string $kind, int $limit, ?string $after = null, ?string $category = null, ?string $currency = null, ?int $minPrice = null, ?int $maxPrice = null, ?string $market = null, ?string $type = null, ?string $viewer = null): array
    {
        $limit = min(200, max(1, $limit));
        $where = "status = 'open'";
        $args = [];
        if ($market !== null && $market !== '') {
            $where .= ' AND market = ?';
            $args[] = $market;
        }
        if ($type !== null && $type !== '') {
            $where .= $type === 'auction' ? ' AND ends > 0' : ' AND ends = 0';
        }
        if ($kind !== null && $kind !== '') {
            $where .= ' AND kind = ?';
            $args[] = $kind;
        }
        if ($category !== null && $category !== '') {
            // No LIKE: `_` is a wildcard there and a valid character in kinds.
            $where .= ' AND (kind = ? OR SUBSTR(kind, 1, ?) = ?)';
            array_push($args, $category, strlen($category) + 1, $category . '.');
        }
        if ($currency !== null && $currency !== '') {
            $where .= ' AND currency = ?';
            $args[] = $currency;
        }
        if ($minPrice !== null) {
            $where .= ' AND price >= ?';
            $args[] = $minPrice;
        }
        if ($maxPrice !== null) {
            $where .= ' AND price <= ?';
            $args[] = $maxPrice;
        }
        if ($after !== null && $after !== '') {
            $from = $this->db->one('SELECT created, id FROM m2p_listings WHERE id = ?', [$after]) ?? self::fail(400, 'bad_request');
            $where .= ' AND (created > ? OR (created = ? AND id > ?))';
            array_push($args, (int) $from['created'], (int) $from['created'], $from['id']);
        }
        $n = $limit + 1;
        $rows = $this->db->all("SELECT * FROM m2p_listings WHERE $where ORDER BY created, id LIMIT $n", $args);
        $next = count($rows) > $limit ? $rows[$limit - 1]['id'] : null;
        return ['listings' => array_map(fn ($l) => $this->listingView($l, $viewer), array_slice($rows, 0, $limit)), 'next' => $next];
    }

    public function listing(string $id, ?string $viewer = null): array
    {
        return $this->listingView($this->db->one('SELECT * FROM m2p_listings WHERE id = ?', [$id]) ?? self::fail(404, 'not_found'), $viewer);
    }

    public function buyListing(string $account, string $id): array
    {
        $l = $this->db->one('SELECT * FROM m2p_listings WHERE id = ?', [$id]);
        if (!$l) {
            self::fail(404, 'not_found');
        }
        if ($l['status'] !== 'open') {
            self::fail(409, 'sold_out');
        }
        if ((int) $l['ends'] > 0) {
            if ((int) $l['buyout'] === 0) {
                self::fail(409, 'conflict'); // an auction without a buyout is only won by bidding
            }
            return $this->bid($account, $id, (int) $l['buyout']);
        }
        if ($l['seller'] === $account) {
            self::fail(409, 'conflict');
        }
        $amount = (int) $l['price'];
        $this->checkFree($account, [$l['currency'] => $amount]);
        $this->room($account, 1);
        $this->ask(['action' => 'buy_listing', 'account' => $account, 'market' => (string) $l['market'], 'ref' => $id, 'kind' => $l['kind'], 'currency' => $l['currency'], 'amount' => $amount]);
        return $this->db->tx(function () use ($l, $id, $account, $amount) {
            if (!$this->db->debitFree($account, $l['currency'], $amount, $this->now())) {
                self::fail(409, 'insufficient');
            }
            $this->sellTo($l, $account, $amount);
            return $this->listingView($this->db->one('SELECT * FROM m2p_listings WHERE id = ?', [$id]), $account);
        });
    }

    /** Bids on an auction (the same rules as the Node hub's `bid`). */
    public function bid(string $account, string $id, mixed $amount): array
    {
        $l = $this->db->one('SELECT * FROM m2p_listings WHERE id = ?', [$id]) ?? self::fail(404, 'not_found');
        if ($l['status'] !== 'open') {
            self::fail(409, 'sold_out');
        }
        if ((int) $l['ends'] === 0 || $l['seller'] === $account) {
            self::fail(409, 'conflict');
        }
        if (($this->now)() >= (int) $l['ends']) {
            self::fail(409, 'expired'); // past its end, not yet settled: too late (as in the Node hub)
        }
        if (!is_int($amount) || $amount <= 0 || $amount > self::MAX_AMOUNT) {
            self::fail(400, 'bad_request');
        }
        $buyout = (int) $l['buyout'];
        $pay = $buyout && $amount >= $buyout ? $buyout : $amount;
        if ($pay < $this->minBid($l)) {
            self::fail(409, 'too_low');
        }
        $c = $l['currency'];
        $prev = (int) $l['bid'];
        $back = $l['bidder'] === $account ? $prev : 0;
        if ($this->balance($account, $c) + $back < $pay) {
            self::fail(409, 'insufficient');
        }
        if ($this->balance($account, $c) - $this->held($account, $c) + $back < $pay) {
            self::fail(409, 'on_hold');
        }
        if (!$this->fits($l['seller'], [[$c, $pay]])) {
            self::fail(409, 'conflict');
        }
        if ($l['bidder'] !== $account) {
            $this->room($account, 1);
        }
        $this->ask(['action' => 'bid', 'account' => $account, 'market' => (string) $l['market'], 'ref' => $id, 'kind' => $l['kind'], 'currency' => $c, 'amount' => $pay, 'auction' => true]);
        return $this->db->tx(function () use ($l, $id, $account, $pay, $prev, $c, $buyout) {
            // Compare-and-swap on the last bid, and still before the end: a bid racing the bell loses.
            if ($this->db->run("UPDATE m2p_listings SET bid = ?, bidder = ? WHERE id = ? AND status = 'open' AND bid = ? AND ends > ?", [$pay, $account, $id, $prev, ($this->now)()])->rowCount() !== 1) {
                self::fail(409, 'too_low');
            }
            if ($l['bidder'] === $account) {
                $this->db->credit($account, $c, $prev);
            } elseif ($l['bidder'] !== null) {
                $this->earn($l['bidder'], $c, $prev); // the last bidder gets their money back
            }
            if (!$this->db->debitFree($account, $c, $pay, $this->now())) {
                self::fail(409, 'insufficient');
            }
            if ($buyout && $pay >= $buyout) {
                $this->sellTo($l, $account, $pay);
            }
            return $this->listingView($this->db->one('SELECT * FROM m2p_listings WHERE id = ?', [$id]), $account);
        });
    }

    public function cancelListing(string $account, string $id): array
    {
        $l = $this->db->one('SELECT * FROM m2p_listings WHERE id = ?', [$id]);
        if (!$l) {
            self::fail(404, 'not_found');
        }
        if ($l['seller'] !== $account) {
            self::fail(403, 'forbidden');
        }
        if ($l['status'] !== 'open' || $l['bidder'] !== null) {
            self::fail(409, 'conflict'); // an auction with bids runs to the end
        }
        return $this->db->tx(function () use ($l, $id, $account) {
            if ($this->db->run("UPDATE m2p_listings SET status = 'cancelled' WHERE id = ? AND status = 'open' AND bidder IS NULL", [$id])->rowCount() !== 1) {
                self::fail(409, 'conflict');
            }
            $this->db->run('UPDATE m2p_items SET locked = NULL WHERE uid = ? AND locked = ?', [$l['uid'], "market:$id"]);
            return $this->listingView($this->db->one('SELECT * FROM m2p_listings WHERE id = ?', [$id]), $account);
        });
    }

    /** Exchanges at a configured rate (as the Node hub's `exchange`). */
    public function exchange(string $account, mixed $from, mixed $to, mixed $amount): array
    {
        $r = null;
        foreach ($this->cfg['exchange'] ?? [] as $x) {
            if (($x['from'] ?? null) === $from && ($x['to'] ?? null) === $to) {
                $r = $x;
                break;
            }
        }
        if ($r === null) {
            self::fail(404, 'not_found');
        }
        [$give, $get] = [(int) $r['give'], (int) $r['get']];
        if (!is_int($amount) || $amount <= 0 || $amount > self::MAX_AMOUNT || $amount % $give !== 0) {
            self::fail(400, 'bad_request');
        }
        $out = intdiv($amount, $give) * $get;
        if ($out > self::MAX_AMOUNT) {
            self::fail(400, 'bad_request');
        }
        if ($this->balance($account, $from) < $amount) {
            self::fail(409, 'insufficient');
        }
        if (!$this->fits($account, [[$to, $out]])) {
            self::fail(409, 'conflict');
        }
        $this->ask(['action' => 'exchange', 'account' => $account, 'currency' => $from, 'amount' => $amount, 'into' => $to]);
        return $this->db->tx(function () use ($account, $from, $to, $amount, $out) {
            $until = $this->pay($account, $from, $amount) ?? self::fail(409, 'insufficient');
            $this->db->credit($account, $to, $out);
            $this->hold($account, $to, $out, $until);
            return ['balances' => [$from => $this->balance($account, $from), $to => $this->balance($account, $to)]];
        });
    }

    // ----------------------------------------------------------------- contents

    private static function entryOut(array $p): array
    {
        $out = ['uid' => $p['uid']];
        foreach (['slot', 'x', 'y', 'z', 'rot'] as $k) {
            if (array_key_exists($k, $p)) {
                $out[$k] = $p[$k];
            }
        }
        return $out;
    }

    public function contents(string $container): array
    {
        $it = $this->item($container);
        if (!$it) {
            self::fail(404, 'not_found');
        }
        $row = $this->db->one('SELECT version, data FROM m2p_contents WHERE container = ?', [$container]);
        return ['container' => $container, 'owner' => $it['owner'], 'version' => (int) ($row['version'] ?? 0),
            'entries' => array_map([self::class, 'entryOut'], $row ? (json_decode($row['data'], true) ?: []) : [])];
    }

    /** Puts owned items inside / onto an owned container (house, car, mount, base, chest). */
    public function setContents(string $account, string $container, \stdClass $body): array
    {
        $version = $body->version ?? null;
        $list = $body->entries ?? null;
        if (!is_int($version) || $version < 0 || !is_array($list) || count($list) > 500) {
            self::fail(400, 'bad_request');
        }
        $entries = [];
        foreach ($list as $p) {
            if (!$p instanceof \stdClass || !is_string($p->uid ?? null) || !preg_match(self::UID, $p->uid)) {
                self::fail(400, 'bad_request');
            }
            $e = ['uid' => $p->uid];
            foreach (['x', 'y', 'z', 'rot'] as $k) {
                if (property_exists($p, $k)) {
                    if (!is_int($p->{$k})) {
                        self::fail(400, 'bad_request');
                    }
                    $e[$k] = $p->{$k};
                }
            }
            if (property_exists($p, 'slot')) {
                if (!is_string($p->slot)) {
                    self::fail(400, 'bad_request');
                }
                $e['slot'] = $p->slot;
            }
            $entries[] = $e;
        }
        $c = $this->item($container);
        if (!$c || $c['owner'] !== $account) {
            self::fail(404, 'not_found');
        }
        if ($c['locked'] !== null) {
            self::fail(409, 'item_locked');
        }
        $cur = $this->contents($container);
        if ($cur['version'] !== $version) {
            self::fail(409, 'conflict');
        }
        $slots = array_column(array_filter($entries, static fn ($e) => isset($e['slot'])), 'slot');
        if (count(array_unique(array_column($entries, 'uid'))) !== count($entries) || count(array_unique($slots)) !== count($slots)) {
            self::fail(400, 'bad_request');
        }
        $tag = "in:$container";
        foreach ($entries as $e) {
            foreach (['x', 'y', 'z'] as $k) {
                if (isset($e[$k]) && abs($e[$k]) > 1000000) {
                    self::fail(400, 'bad_request');
                }
            }
            if ((isset($e['slot']) && !preg_match(self::SLOT, $e['slot'])) || (isset($e['rot']) && ($e['rot'] < 0 || $e['rot'] > 359))) {
                self::fail(400, 'bad_request');
            }
            $it = $this->item($e['uid']);
            if (!$it || $it['owner'] !== $account || $e['uid'] === $container) {
                self::fail(404, 'not_found');
            }
            if (($it['locked'] !== null && $it['locked'] !== $tag) || $this->placements($e['uid'])) {
                self::fail(409, 'item_locked');
            }
        }
        return $this->db->tx(function () use ($account, $container, $version, $entries, $cur, $tag) {
            if ($this->db->run('UPDATE m2p_items SET owner = owner WHERE uid = ? AND owner = ? AND locked IS NULL', [$container, $account])->rowCount() !== 1) {
                self::fail(409, 'item_locked');
            }
            $keep = array_flip(array_column($entries, 'uid'));
            foreach ($cur['entries'] as $old) {
                if (!isset($keep[$old['uid']])) {
                    $this->db->run('UPDATE m2p_items SET locked = NULL WHERE uid = ? AND locked = ?', [$old['uid'], $tag]);
                }
            }
            foreach ($entries as $e) {
                if ($this->db->run('UPDATE m2p_items SET locked = ? WHERE uid = ? AND owner = ? AND (locked IS NULL OR locked = ?)', [$tag, $e['uid'], $account, $tag])->rowCount() !== 1) {
                    self::fail(409, 'item_locked');
                }
            }
            $data = json_encode($entries);
            if ($version === 0 && !$this->db->one('SELECT 1 FROM m2p_contents WHERE container = ?', [$container])) {
                try {
                    $this->db->run('INSERT INTO m2p_contents (container, version, data) VALUES (?, 1, ?)', [$container, $data]);
                } catch (\PDOException) {
                    self::fail(409, 'conflict');
                }
            } elseif ($this->db->run('UPDATE m2p_contents SET version = ?, data = ? WHERE container = ? AND version = ?', [$version + 1, $data, $container, $version])->rowCount() !== 1) {
                self::fail(409, 'conflict');
            }
            return $this->contents($container);
        });
    }

    // -------------------------------------------------------------------- store

    private static function orderView(array $o): array
    {
        return ['id' => $o['id'], 'account' => $o['account'], 'product' => $o['product'], 'provider' => $o['provider'], 'status' => $o['status'],
            'amount' => (int) $o['amount'], 'currency' => $o['currency'], 'created' => (int) $o['created']];
    }

    public function order(string $id): ?array
    {
        return $this->db->one('SELECT * FROM m2p_orders WHERE id = ?', [$id]);
    }

    public function createOrder(string $account, array $product, string $provider, ?string $id = null): array
    {
        if ($id === null) {
            if (isset($product['limit']) && (int) $this->db->one("SELECT COUNT(*) AS n FROM m2p_orders WHERE account = ? AND product = ? AND status = 'fulfilled'", [$account, $product['id']])['n'] >= (int) $product['limit']) {
                self::fail(409, 'limit_reached');
            }
            // (Nobody opens so many to pay them: they would only fill the hub.)
            if ((int) $this->db->one("SELECT COUNT(*) AS n FROM m2p_orders WHERE account = ? AND status = 'pending' AND created > ?", [$account, $this->now() - 86400000])['n'] >= self::MAX_PENDING_ORDERS) {
                self::fail(409, 'limit_reached');
            }
            $id = ($this->uuid)();
        }
        $this->db->run("INSERT INTO m2p_orders (id, account, product, provider, status, amount, currency, created) VALUES (?, ?, ?, ?, 'pending', ?, ?, ?)",
            [$id, $account, $product['id'], $provider, (int) $product['price']['amount'], (string) $product['price']['currency'], $this->now()]);
        return self::orderView($this->order($id));
    }

    public function myOrders(string $account): array
    {
        return ['orders' => array_map([self::class, 'orderView'], $this->db->all('SELECT * FROM m2p_orders WHERE account = ? ORDER BY created, id', [$account]))];
    }

    /** Marks a pending order fulfilled and applies its grants, exactly once. */
    public function fulfil(string $id, ?array $product): bool
    {
        $o = $this->order($id);
        if (!$o || $o['status'] !== 'pending' || !$product) {
            return false;
        }
        if (isset($product['limit'])) {
            $n = (int) $this->db->one("SELECT COUNT(*) AS n FROM m2p_orders WHERE account = ? AND product = ? AND status = 'fulfilled'", [$o['account'], $product['id']])['n'];
            if ($n >= (int) $product['limit']) {
                // Several checkouts were opened before paying: the limit is enforced again here.
                $this->db->run("UPDATE m2p_orders SET status = 'over_limit' WHERE id = ? AND status = 'pending'", [$id]);
                ($this->flag)($o['account'], 'order_over_limit', $id);
                return false;
            }
        }
        $g = $this->parseGrant(json_decode(json_encode($product['grants'] ?? new \stdClass()), false), "order:$id");
        if ($g === null) {
            ($this->flag)($o['account'], 'order_unfulfillable', $id);
            return false;
        }
        try {
            return (bool) $this->db->tx(function () use ($o, $id, $g) {
                if ($this->db->run("UPDATE m2p_orders SET status = 'fulfilled' WHERE id = ? AND status = 'pending'", [$id])->rowCount() !== 1) {
                    return false; // a concurrent webhook won the race
                }
                if ($this->applyGrant($o['account'], $g) !== null) {
                    throw new \RuntimeException('duplicate'); // roll back the status change
                }
                return true;
            });
        } catch (\RuntimeException) {
            ($this->flag)($o['account'], 'order_unfulfillable', $id);
            return false;
        }
    }

    /** Records a refund; value is not taken back automatically (flag `order_refunded`). */
    public function refund(string $id): bool
    {
        $o = $this->order($id);
        if (!$o || $this->db->run("UPDATE m2p_orders SET status = 'refunded' WHERE id = ? AND status <> 'refunded'", [$id])->rowCount() !== 1) {
            return false;
        }
        ($this->flag)($o['account'], 'order_refunded', $id);
        return true;
    }

    /** GDPR erasure: cancels open offers/listings (refunding escrow) and deletes holdings. */
    public function eraseAccount(string $account): void
    {
        foreach ($this->db->all("SELECT * FROM m2p_trades WHERE status = 'open' AND (from_acc = ? OR to_acc = ?)", [$account, $account]) as $t) {
            if ($this->db->run("UPDATE m2p_trades SET status = 'cancelled' WHERE id = ? AND status = 'open'", [$t['id']])->rowCount() === 1) {
                $this->release($t);
            }
        }
        foreach ($this->db->all("SELECT * FROM m2p_listings WHERE seller = ? AND status = 'open' AND bidder IS NOT NULL", [$account]) as $l) {
            $this->earn($l['bidder'], $l['currency'], (int) $l['bid']); // their bid comes back
        }
        $this->db->run("UPDATE m2p_listings SET status = 'cancelled' WHERE seller = ? AND status = 'open'", [$account]);
        // The erased bidder's money goes with their account; the auction goes on.
        $this->db->run("UPDATE m2p_listings SET bid = 0, bidder = NULL WHERE bidder = ? AND status = 'open'", [$account]);
        $this->db->run('DELETE FROM m2p_contents WHERE container IN (SELECT uid FROM m2p_items WHERE owner = ?)', [$account]);
        $this->db->run('DELETE FROM m2p_items WHERE owner = ?', [$account]);
        $this->db->run('DELETE FROM m2p_balances WHERE account = ?', [$account]);
        $this->db->run('DELETE FROM m2p_entitlements WHERE account = ?', [$account]);
        $this->db->run('DELETE FROM m2p_holds WHERE account = ?', [$account]);
        $this->db->run('DELETE FROM m2p_owed WHERE account = ?', [$account]);
        $this->db->run('DELETE FROM m2p_undo WHERE account = ?', [$account]);
    }

    /** Data export (GDPR): holdings, orders, trades. */
    public function exportAccount(string $account): array
    {
        $trades = $this->db->all('SELECT * FROM m2p_trades WHERE from_acc = ? OR to_acc = ? ORDER BY expires, id', [$account, $account]);
        $assets = $this->assets($account);
        for ($next = $assets['next']; $next !== null; $next = $page['next']) { // every page: the export must be complete
            $page = $this->assets($account, $next);
            $assets['items'] = array_merge($assets['items'], $page['items']);
        }
        $assets['next'] = null;
        return ['assets' => $assets, 'orders' => $this->myOrders($account)['orders'], 'trades' => array_map([self::class, 'tradeView'], $trades)];
    }
}
