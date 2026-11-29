<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub;

/** Payment providers for the real-money store (Stripe and a generic signed webhook). */
final class Payments
{
    /** Verifies a `Stripe-Signature` header (`t=…,v1=…`) within `$tolerance` seconds. */
    public static function verifyStripe(?string $header, string $raw, string $secret, int $nowSec, int $tolerance = 300): bool
    {
        if (!$header || $secret === '') {
            return false;
        }
        $t = null;
        $sigs = [];
        foreach (explode(',', $header) as $part) {
            $kv = explode('=', trim($part), 2);
            if (count($kv) !== 2) {
                continue;
            }
            if ($kv[0] === 't') {
                $t = $kv[1];
            } elseif ($kv[0] === 'v1') {
                $sigs[] = $kv[1];
            }
        }
        if ($t === null || !ctype_digit($t) || abs($nowSec - (int) $t) > $tolerance || !$sigs) {
            return false;
        }
        $expected = hash_hmac('sha256', "$t.$raw", $secret);
        foreach ($sigs as $s) {
            if (hash_equals($expected, $s)) {
                return true;
            }
        }
        return false;
    }

    /** Generic webhook: hex HMAC-SHA256 of the raw body. */
    public static function verifyCustom(string $sig, string $raw, string $secret): bool
    {
        return $secret !== '' && hash_equals(hash_hmac('sha256', $raw, $secret), $sig);
    }

    /**
     * Creates a Stripe Checkout Session and returns its URL (null on failure).
     * @param array<string, mixed> $store  the `store` config
     * @param array<string, mixed> $order  the order row
     * @param array<string, mixed> $product the product config
     */
    public static function stripeCheckout(array $store, array $order, array $product): ?string
    {
        $s = $store['stripe'];
        $fill = static fn (?string $u, string $fallback) => str_replace('{order}', $order['id'], $u ?? $fallback);
        $form = http_build_query([
            'mode' => 'payment',
            'success_url' => $fill($store['success_url'] ?? null, 'https://example.com/paid?order={order}'),
            'cancel_url' => $fill($store['cancel_url'] ?? null, 'https://example.com/cancelled?order={order}'),
            'client_reference_id' => $order['id'],
            'metadata' => ['order' => $order['id']],
            'payment_intent_data' => ['metadata' => ['order' => $order['id']]],
            'line_items' => [[
                'quantity' => 1,
                'price_data' => ['currency' => $product['price']['currency'], 'unit_amount' => (int) $product['price']['amount'], 'product_data' => ['name' => $product['name']]],
            ]],
        ]);
        [$status, $json] = Http::json('POST', rtrim((string) ($s['api_base'] ?? 'https://api.stripe.com'), '/') . '/v1/checkout/sessions',
            ['Authorization: Bearer ' . $s['secret_key'], 'Content-Type: application/x-www-form-urlencoded', 'Idempotency-Key: ' . $order['id']], $form, 15);
        return $status >= 200 && $status < 300 && is_array($json) && is_string($json['url'] ?? null) ? $json['url'] : null;
    }
}
