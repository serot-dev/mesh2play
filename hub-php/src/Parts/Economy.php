<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub\Parts;

use Mesh2Play\Hub;
use Mesh2Play\Hub\Fail;

/** Economy: holdings, shop, trades, market and containers. */
trait Economy
{
    private ?Hub\Economy $economy = null;

    /** @return list<array{0:string,1:string,2:callable}> */
    private function economyRoutes(): array
    {
        return [
            ['GET', '/assets', fn ($c) => $this->eco($c, fn ($e, $a) => $this->assetsView($e, $a, $c['query']))],
            ['GET', '/shop', fn ($c) => $this->eco($c, fn ($e) => $e->shop(isset($c['query']['category']) ? self::str($c['query']['category'], 64) : null, isset($c['query']['currency']) ? self::str($c['query']['currency'], 32) : null))],
            ['POST', '/shop/buy', fn ($c) => $this->ecoWrite($c, fn ($e, $a) => $e->buy($a['id'], self::str($this->json($c)->sku ?? null, 128, 1)))],
            ['GET', '/trades', fn ($c) => $this->eco($c, fn ($e, $a) => $e->myTrades($a['id']))],
            // A player you blocked (or who blocked you) cannot send you offers: it looks like an unknown account.
            ['POST', '/trades', fn ($c) => $this->ecoWrite($c, fn ($e, $a) => $e->offer($a['id'], $this->json($c), fn (string $x, string $y) => $this->anyBlocked([$x], [$y])))],
            ['POST', '/trades/([\w-]{1,36})/accept', fn ($c, $id) => $this->ecoWrite($c, fn ($e, $a) => $e->accept($a['id'], $id))],
            ['POST', '/trades/([\w-]{1,36})/cancel', fn ($c, $id) => $this->eco($c, fn ($e, $a) => $e->cancelTrade($a['id'], $id))],
            ['GET', '/market', fn ($c) => $this->eco($c, fn ($e, $a) => $e->market(
                isset($c['query']['kind']) ? self::str($c['query']['kind'], 64) : null,
                self::qInt($c['query'], 'limit', 50) ?: 50,
                isset($c['query']['after']) ? self::str($c['query']['after'], 64) : null,
                isset($c['query']['category']) ? self::str($c['query']['category'], 64) : null,
                isset($c['query']['currency']) ? self::str($c['query']['currency'], 32) : null,
                array_key_exists('minPrice', $c['query']) ? self::qInt($c['query'], 'minPrice', 0) : null,
                array_key_exists('maxPrice', $c['query']) ? self::qInt($c['query'], 'maxPrice', 0) : null,
                isset($c['query']['market']) ? self::str($c['query']['market'], 32) : null,
                isset($c['query']['type']) ? self::match('/^(fixed|auction)$/D', $c['query']['type']) : null,
                $a['id'],
            ))],
            ['POST', '/market', fn ($c) => $this->ecoWrite($c, function ($e, $a) use ($c) {
                $b = $this->json($c);
                $note = $b->note ?? '';
                if (!is_string($note)) {
                    throw new Fail(400, 'bad_request');
                }
                return $e->list($a['id'], $b, $note === '' ? '' : self::cleanText(self::str($note, 8000), 2000));
            })],
            ['GET', '/market/([\w-]{1,36})', fn ($c, $id) => $this->eco($c, fn ($e, $a) => $e->listing($id, $a['id']))],
            ['POST', '/market/([\w-]{1,36})/bid', fn ($c, $id) => $this->ecoWrite($c, function ($e, $a) use ($c, $id) {
                $amount = $this->json($c)->amount ?? null;
                if (!is_int($amount) && !is_float($amount)) {
                    throw new Fail(400, 'bad_request'); // the body first, as in the Node hub
                }
                return $e->bid($a['id'], $id, $amount);
            })],
            ['GET', '/economy', fn () => $this->economy()->config()],
            ['POST', '/exchange', fn ($c) => $this->ecoWrite($c, function ($e, $a) use ($c) {
                $b = $this->json($c);
                $from = self::str($b->from ?? null, 32);
                $to = self::str($b->to ?? null, 32);
                if (!is_int($b->amount ?? null) && !is_float($b->amount ?? null)) {
                    throw new Fail(400, 'bad_request');
                }
                return $e->exchange($a['id'], $from, $to, $b->amount);
            })],
            ['POST', '/market/([\w-]{1,36})/buy', fn ($c, $id) => $this->ecoWrite($c, fn ($e, $a) => $e->buyListing($a['id'], $id))],
            ['POST', '/market/([\w-]{1,36})/cancel', fn ($c, $id) => $this->eco($c, fn ($e, $a) => $e->cancelListing($a['id'], $id))],
            ['GET', '/assets/([^/]{1,200})/contents', fn ($c, $uid) => $this->eco($c, function ($e, $a) use ($uid) {
                // What is inside someone else's container is part of their holdings: hidden when the game hides them.
                $r = $e->contents($uid);
                if ($r['owner'] !== $a['id'] && ($this->cfg['public_holdings'] ?? 'items') === 'none') {
                    throw new Fail(404, 'not_found');
                }
                return $r;
            })],
            ['PUT', '/assets/([^/]{1,200})/contents', fn ($c, $uid) => $this->ecoWrite($c, fn ($e, $a) => $e->setContents($a['id'], $uid, $this->json($c)))],
            ['POST', '/admin/grant', fn ($c) => $this->adminGrant($c)],
        ];
    }

    private function adminGrant(array $c): array
    {
        $who = $this->staff($c, 'grant');
        $b = $this->json($c);
        $out = $this->economy()->adminGrant(self::str($b->accountId ?? null, 36), $b->grant ?? null);
        $this->staffLog($who, 'grant', (string) $b->accountId, $b->grant);
        return $out;
    }

    private function economy(): Hub\Economy
    {
        return $this->economy ??= new Hub\Economy($this->db, $this->cfg, fn () => $this->now(), fn () => $this->uuid(), fn ($a, $k, $d) => $this->flag($a, $k, $d));
    }

    /** Economy routes: authenticate, expire old trade offers, then run. */
    private function eco(array $c, callable $fn): array
    {
        $a = $this->authed($c);
        $this->economy()->sweep();
        return $fn($this->economy(), $a);
    }

    /** The economy's writes: not for guests (what they would earn is not kept). */
    private function ecoWrite(array $c, callable $fn): array
    {
        $a = $this->member($c);
        $this->economy()->sweep();
        return $fn($this->economy(), $a);
    }

    /** Holdings: all of your own; of someone else, what `public_holdings` allows ('items' by default). */
    private function assetsView(Hub\Economy $e, array $a, array $q): array
    {
        $account = self::str($q['account'] ?? $a['id'], 36);
        $view = (string) ($this->cfg['public_holdings'] ?? 'items');
        if ($account !== $a['id'] && $view === 'none') {
            throw new Fail(403, 'forbidden');
        }
        $r = $e->assets($account, isset($q['after']) ? self::str($q['after'], 128) : null, self::qInt($q, 'limit', 1000) ?: 1000);
        if ($account !== $a['id'] && $view !== 'all') {
            $r['balances'] = new \stdClass();
            $r['entitlements'] = new \stdClass();
            unset($r['held'], $r['owed']);
        }
        return $r;
    }
}
