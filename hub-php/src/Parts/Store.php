<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub\Parts;

use Mesh2Play\Hub\Fail;
use Mesh2Play\Hub\Iap;
use Mesh2Play\Hub\Payments;

/** Real-money store: checkout, webhooks, and in-app purchases. */
trait Store
{
    /** @return list<array{0:string,1:string,2:callable}> */
    private function storeRoutes(): array
    {
        return [
            ['GET', '/store', fn () => $this->storeList()],
            ['GET', '/store/orders', fn ($c) => $this->economy()->myOrders($this->authed($c)['id'])],
            ['POST', '/store/checkout', fn ($c) => $this->checkout($c)],
            ['POST', '/store/webhook/stripe', fn ($c) => $this->stripeWebhook($c)],
            ['POST', '/store/webhook/custom', fn ($c) => $this->customWebhook($c)],
            ['POST', '/store/iap', fn ($c) => $this->iap($c)],
            ['POST', '/store/webhook/apple', fn ($c) => $this->appleNotification($c)],
        ];
    }

    /** @return array<string, array<string, mixed>> */
    private function products(): array
    {
        $out = [];
        foreach ((array) ($this->cfg['store']['products'] ?? []) as $p) {
            $out[(string) $p['id']] = $p;
        }
        return $out;
    }

    private function storeList(): array
    {
        $st = (array) $this->cfg['store'];
        $providers = array_values(array_filter([!empty($st['stripe']['secret_key']) ? 'stripe' : null, !empty($st['webhook_secret']) ? 'custom' : null,
            !empty($st['iap']['apple']) ? 'apple' : null, !empty($st['iap']['google']) ? 'google' : null]));
        return ['products' => array_values($this->products()), 'providers' => $providers];
    }

    private function checkout(array $c): array
    {
        $a = $this->member($c);
        $b = $this->json($c);
        $pid = self::str($b->product ?? null, 64);
        $provider = $b->provider ?? null;
        if (!in_array($provider, ['stripe', 'custom'], true)) {
            throw new Fail(400, 'bad_request');
        }
        $product = $this->products()[$pid] ?? throw new Fail(404, 'not_found');
        $st = (array) $this->cfg['store'];
        if (($provider === 'stripe' && empty($st['stripe']['secret_key'])) || ($provider === 'custom' && empty($st['webhook_secret']))) {
            throw new Fail(400, 'provider_unavailable');
        }
        $order = $this->economy()->createOrder($a['id'], $product, $provider);
        if ($provider === 'custom') {
            return ['order' => $order, 'url' => null];
        }
        $url = Payments::stripeCheckout($st, $order, $product);
        if ($url === null) {
            $this->economy()->refund($order['id']); // never leave a payable order without a session
            throw new Fail(400, 'provider_unavailable');
        }
        return ['order' => $order, 'url' => $url];
    }

    private function stripeWebhook(array $c): array
    {
        $secret = (string) ($this->cfg['store']['stripe']['webhook_secret'] ?? '');
        if (!Payments::verifyStripe($c['headers']['stripe-signature'] ?? null, $c['raw'], $secret, intdiv($this->now(), 1000))) {
            throw new Fail(401, 'unauthorized');
        }
        $ev = json_decode($c['raw'], true);
        if (!is_array($ev)) {
            throw new Fail(400, 'bad_request'); // signed but not JSON: as in the Node hub
        }
        $obj = $ev['data']['object'] ?? [];
        $orderId = $obj['client_reference_id'] ?? ($obj['metadata']['order'] ?? null);
        $type = $ev['type'] ?? '';
        if (is_string($orderId) && ($type === 'checkout.session.async_payment_succeeded' || ($type === 'checkout.session.completed' && ($obj['payment_status'] ?? '') === 'paid'))) {
            $o = $this->economy()->order($orderId);
            if ($o && isset($obj['amount_total']) && ((int) $obj['amount_total'] !== (int) $o['amount'] || strtolower((string) ($obj['currency'] ?? $o['currency'])) !== $o['currency'])) {
                $this->flag($o['account'], 'order_amount_mismatch', $orderId); // defence in depth
            } else {
                $this->economy()->fulfil($orderId, $o ? ($this->products()[$o['product']] ?? null) : null);
            }
        }
        if (is_string($orderId) && $type === 'charge.refunded') {
            // Stripe sends charge.refunded for partial refunds too: only a full one refunds the order.
            if (($obj['refunded'] ?? true) === true) {
                $this->economy()->refund($orderId);
            } elseif ($o = $this->economy()->order($orderId)) {
                $this->flag($o['account'], 'order_partial_refund', $orderId);
            }
        }
        return ['received' => true];
    }

    private static function iapOrderId(string $provider, string $tx): string
    {
        return 'iap-' . substr(hash('sha256', $provider . '|' . $tx), 0, 32);
    }

    private function orderOut(array $o): array
    {
        return ['id' => $o['id'], 'account' => $o['account'], 'product' => $o['product'], 'provider' => $o['provider'], 'status' => $o['status'],
            'amount' => (int) $o['amount'], 'currency' => $o['currency'], 'created' => (int) $o['created']];
    }

    /** Redeems a purchase verified by its store, exactly once, for the account it was made for. */
    private function iap(array $c): array
    {
        $a = $this->member($c);
        $b = $this->json($c, 81920);
        $iap = (array) ($this->cfg['store']['iap'] ?? []);
        $provider = $b->provider ?? null;
        try {
            if ($provider === 'apple') {
                if (empty($iap['apple'])) {
                    throw new Fail(400, 'provider_unavailable');
                }
                $p = Iap::verifyAppleTransaction(self::str($b->transaction ?? null, 64000), $iap['apple'], $this->now());
            } elseif ($provider === 'google') {
                if (empty($iap['google'])) {
                    throw new Fail(400, 'provider_unavailable');
                }
                $sku = self::str($b->product ?? null, 150);
                $match = array_values(array_filter($this->products(), static fn ($x) => ($x['google'] ?? null) === $sku));
                if (!$match) {
                    throw new Fail(404, 'not_found');
                }
                $p = Iap::verifyGoogle($this->db, $iap['google'], $sku, self::str($b->token ?? null, 2048), $match[0]['google_type'] ?? 'product', $this->now());
            } else {
                throw new Fail(400, 'bad_request');
            }
        } catch (\RuntimeException $e) {
            $this->flag($a['id'], 'iap_invalid', substr($e->getMessage(), 0, 200));
            throw new Fail(400, 'invalid_purchase');
        }
        $product = array_values(array_filter($this->products(), static fn ($x) => ($x[$p['provider']] ?? null) === $p['storeProductId']))[0] ?? throw new Fail(404, 'not_found');
        // The purchase must name this account, or one player could redeem another's receipt.
        if (($iap['require_account_link'] ?? true) && $p['account'] !== strtolower($a['id'])) {
            throw new Fail(403, 'forbidden');
        }
        $id = self::iapOrderId($p['provider'], $p['transactionId']);
        $eco = $this->economy();
        $existing = $eco->order($id);
        if ($existing && $existing['account'] !== $a['id']) {
            throw new Fail(403, 'forbidden');
        }
        if ($p['revoked']) {
            if ($existing) {
                $eco->refund($id);
            }
            throw new Fail(409, 'invalid_purchase');
        }
        if (!$existing) {
            try {
                $eco->createOrder($a['id'], $product, $p['provider'], $id);
            } catch (\PDOException) {
                // A parallel request created it first: fall through and use theirs.
            }
        }
        $o = $eco->order($id) ?? throw new Fail(409, 'conflict');
        if ($o['account'] !== $a['id']) {
            throw new Fail(403, 'forbidden');
        }
        if ($o['status'] === 'pending') {
            $eco->fulfil($id, $product);
        }
        return $this->orderOut($eco->order($id));
    }

    /** App Store Server Notifications V2: refunds and revocations (signed by Apple). */
    private function appleNotification(array $c): array
    {
        $apple = $this->cfg['store']['iap']['apple'] ?? null;
        if (!$apple) {
            throw new Fail(404, 'not_found');
        }
        $b = $this->json($c, 81920);
        try {
            $n = Iap::verifyAppleJws(self::str($b->signedPayload ?? null, 64000), (array) ($apple['root_fingerprints'] ?? []), $this->now());
            $data = $n['data'] ?? [];
            if (($data['bundleId'] ?? null) !== $apple['bundle_id'] || !is_string($data['signedTransactionInfo'] ?? null)) {
                return ['received' => true];
            }
            $tx = Iap::verifyAppleTransaction($data['signedTransactionInfo'], ['environment' => 'any'] + $apple, $this->now());
        } catch (\RuntimeException) {
            throw new Fail(401, 'unauthorized');
        }
        if (in_array($n['notificationType'] ?? '', ['REFUND', 'REVOKE'], true)) {
            $id = self::iapOrderId('apple', $tx['transactionId']);
            if ($this->economy()->order($id)) {
                $this->economy()->refund($id);
            }
        }
        return ['received' => true];
    }

    private function customWebhook(array $c): array
    {
        $secret = (string) ($this->cfg['store']['webhook_secret'] ?? '');
        if (!Payments::verifyCustom((string) ($c['headers']['x-mesh2play-signature'] ?? ''), $c['raw'], $secret)) {
            throw new Fail(401, 'unauthorized');
        }
        $b = $this->json($c);
        $orderId = $b->order ?? null;
        $status = $b->status ?? null;
        if (!is_string($orderId) || !in_array($status, ['paid', 'refunded'], true)) {
            throw new Fail(400, 'bad_request');
        }
        $o = $this->economy()->order($orderId) ?? throw new Fail(404, 'not_found');
        if ($status === 'paid') {
            $this->economy()->fulfil($orderId, $this->products()[$o['product']] ?? null);
        } else {
            $this->economy()->refund($orderId);
        }
        $o = $this->economy()->order($orderId);
        return ['id' => $o['id'], 'account' => $o['account'], 'product' => $o['product'], 'provider' => $o['provider'], 'status' => $o['status'],
            'amount' => (int) $o['amount'], 'currency' => $o['currency'], 'created' => (int) $o['created']];
    }
}
