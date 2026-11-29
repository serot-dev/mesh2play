<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub;

/**
 * In-app purchases verified by the hub itself (same rules as iap.ts):
 * App Store signed transactions (JWS with an x5c chain pinned to Apple Root
 * CA - G3) and Google Play purchases (Play Developer API, service account).
 */
final class Iap
{
    /** SHA-256 fingerprint of "Apple Root CA - G3" (published by Apple). */
    public const APPLE_ROOT_G3_SHA256 = '63343ABFB89A6A03EBB57E9B3F5FA7BE7C4F5C756F3017B3A8C488C3653E9179';
    private const OID_APPLE_LEAF = "\x06\x0a\x2a\x86\x48\x86\xf7\x63\x64\x06\x0b\x01"; // 1.2.840.113635.100.6.11.1
    private const OID_APPLE_WWDR = "\x06\x0a\x2a\x86\x48\x86\xf7\x63\x64\x06\x02\x01"; // 1.2.840.113635.100.6.2.1

    private static function b64url(string $s): string
    {
        return (string) base64_decode(strtr($s, '-_', '+/') . str_repeat('=', (4 - strlen($s) % 4) % 4), true);
    }

    /** Raw r||s (JWS) → DER (OpenSSL). */
    private static function derSignature(string $raw): string
    {
        $int = static function (string $x): string {
            $x = ltrim($x, "\x00");
            if ($x === '' || ord($x[0]) & 0x80) {
                $x = "\x00" . $x;
            }
            return "\x02" . chr(strlen($x)) . $x;
        };
        $seq = $int(substr($raw, 0, 32)) . $int(substr($raw, 32, 32));
        return "\x30" . chr(strlen($seq)) . $seq;
    }

    /** Verifies an App Store JWS and returns its payload; throws on anything wrong. */
    public static function verifyAppleJws(string $jws, array $rootFingerprints, int $nowMs): array
    {
        $parts = explode('.', $jws);
        if (count($parts) !== 3 || strlen($jws) > 64000) {
            throw new \RuntimeException('apple: malformed JWS');
        }
        $header = json_decode(self::b64url($parts[0]), true);
        $x5c = $header['x5c'] ?? null;
        if (($header['alg'] ?? '') !== 'ES256' || !is_array($x5c) || count($x5c) !== 3) {
            throw new \RuntimeException('apple: bad header');
        }
        $der = array_map(static fn ($c) => (string) base64_decode((string) $c, true), $x5c);
        $pem = array_map(static fn ($d) => "-----BEGIN CERTIFICATE-----\n" . chunk_split(base64_encode($d), 64, "\n") . "-----END CERTIFICATE-----\n", $der);
        [$leaf, $inter, $root] = array_map(static fn ($p) => openssl_x509_read($p) ?: throw new \RuntimeException('apple: bad certificate'), $pem);
        $pins = array_map(static fn ($f) => strtoupper(str_replace(':', '', (string) $f)), $rootFingerprints ?: [self::APPLE_ROOT_G3_SHA256]);
        if (!in_array(strtoupper((string) openssl_x509_fingerprint($root, 'sha256')), $pins, true)) {
            throw new \RuntimeException('apple: untrusted root');
        }
        $info = array_map(static fn ($c) => openssl_x509_parse($c), [$leaf, $inter, $root]);
        if (openssl_x509_verify($inter, openssl_pkey_get_public($root)) !== 1 || openssl_x509_verify($leaf, openssl_pkey_get_public($inter)) !== 1
            || $info[1]['issuer'] != $info[2]['subject'] || $info[0]['issuer'] != $info[1]['subject']) {
            throw new \RuntimeException('apple: broken chain');
        }
        if (!str_contains($der[0], self::OID_APPLE_LEAF) || !str_contains($der[1], self::OID_APPLE_WWDR)) {
            throw new \RuntimeException('apple: not an App Store signing chain');
        }
        $payload = json_decode(self::b64url($parts[1]), true);
        if (!is_array($payload)) {
            throw new \RuntimeException('apple: bad payload');
        }
        $at = intdiv(is_int($payload['signedDate'] ?? null) ? $payload['signedDate'] : $nowMs, 1000);
        foreach ($info as $i) {
            if ($at < $i['validFrom_time_t'] || $at > $i['validTo_time_t']) {
                throw new \RuntimeException('apple: certificate not valid at signing time');
            }
        }
        $sig = self::b64url($parts[2]);
        if (strlen($sig) !== 64 || openssl_verify($parts[0] . '.' . $parts[1], self::derSignature($sig), openssl_pkey_get_public($leaf), OPENSSL_ALGO_SHA256) !== 1) {
            throw new \RuntimeException('apple: bad signature');
        }
        return $payload;
    }

    /** @return array{provider:string, transactionId:string, storeProductId:string, account:?string, revoked:bool} */
    public static function verifyAppleTransaction(string $jws, array $apple, int $nowMs): array
    {
        $p = self::verifyAppleJws($jws, (array) ($apple['root_fingerprints'] ?? []), $nowMs);
        if (($p['bundleId'] ?? null) !== $apple['bundle_id']) {
            throw new \RuntimeException('apple: other app');
        }
        $env = $apple['environment'] ?? 'Production';
        if ($env !== 'any' && ($p['environment'] ?? null) !== $env) {
            throw new \RuntimeException('apple: wrong environment');
        }
        if (!is_string($p['transactionId'] ?? null) || !is_string($p['productId'] ?? null)) {
            throw new \RuntimeException('apple: incomplete transaction');
        }
        return ['provider' => 'apple', 'transactionId' => $p['transactionId'], 'storeProductId' => $p['productId'],
            'account' => is_string($p['appAccountToken'] ?? null) ? strtolower($p['appAccountToken']) : null, 'revoked' => isset($p['revocationDate'])];
    }

    private static function http(string $method, string $url, array $headers, string $body = ''): array
    {
        return Http::json($method, $url, $headers, $body);
    }

    /** Google OAuth access token for the service account (cached in m2p_kv). */
    private static function googleToken(Db $db, array $g, int $nowMs): string
    {
        $cached = json_decode((string) ($db->one("SELECT v FROM m2p_kv WHERE k = 'google_token'")['v'] ?? ''), true);
        if (is_array($cached) && ($cached['exp'] ?? 0) > $nowMs + 60000) {
            return (string) $cached['token'];
        }
        $tokenUrl = $g['token_url'] ?? 'https://oauth2.googleapis.com/token';
        $enc = static fn ($v) => rtrim(strtr(base64_encode(json_encode($v)), '+/', '-_'), '=');
        $iat = intdiv($nowMs, 1000);
        $unsigned = $enc(['alg' => 'RS256', 'typ' => 'JWT']) . '.' . $enc(['iss' => $g['service_account']['client_email'], 'scope' => 'https://www.googleapis.com/auth/androidpublisher', 'aud' => $tokenUrl, 'iat' => $iat, 'exp' => $iat + 3600]);
        if (!openssl_sign($unsigned, $sig, (string) $g['service_account']['private_key'], OPENSSL_ALGO_SHA256)) {
            throw new \RuntimeException('google: bad service account key');
        }
        $jwt = $unsigned . '.' . rtrim(strtr(base64_encode($sig), '+/', '-_'), '=');
        [$status, $j] = self::http('POST', $tokenUrl, ['Content-Type: application/x-www-form-urlencoded'], 'grant_type=' . rawurlencode('urn:ietf:params:oauth:grant-type:jwt-bearer') . '&assertion=' . $jwt);
        if ($status !== 200 || !is_string($j['access_token'] ?? null)) {
            throw new \RuntimeException('google: no access token');
        }
        $db->upsert('m2p_kv', ['k' => 'google_token', 'v' => json_encode(['token' => $j['access_token'], 'exp' => $nowMs + (int) ($j['expires_in'] ?? 3600) * 1000])], ['k']);
        return $j['access_token'];
    }

    /** Verifies (and acknowledges) a Google Play purchase. */
    public static function verifyGoogle(Db $db, array $g, string $productId, string $token, string $kind, int $nowMs): array
    {
        if (!preg_match('/^[\w.-]{1,150}$/D', $productId) || !preg_match('/^[\w.:-]{10,2048}$/D', $token)) {
            throw new \RuntimeException('google: bad input');
        }
        $auth = ['Authorization: Bearer ' . self::googleToken($db, $g, $nowMs), 'Content-Type: application/json'];
        $base = rtrim($g['api_base'] ?? 'https://androidpublisher.googleapis.com', '/') . '/androidpublisher/v3/applications/' . rawurlencode($g['package_name']) . '/purchases/';
        if ($kind === 'product') {
            $url = $base . 'products/' . rawurlencode($productId) . '/tokens/' . rawurlencode($token);
            [$status, $p] = self::http('GET', $url, $auth);
            if ($status !== 200 || !in_array($p['purchaseState'] ?? null, [0, 1], true)) {
                throw new \RuntimeException('google: not purchased');
            }
            if ($p['purchaseState'] === 0 && ($p['acknowledgementState'] ?? 0) !== 1) {
                self::http('POST', $url . ':acknowledge', $auth, '{}'); // or Google refunds it after 3 days
            }
            return ['provider' => 'google', 'transactionId' => (string) ($p['orderId'] ?? 'token:' . $token), 'storeProductId' => $productId,
                'account' => isset($p['obfuscatedExternalAccountId']) ? strtolower((string) $p['obfuscatedExternalAccountId']) : null, 'revoked' => $p['purchaseState'] === 1];
        }
        [$status, $s] = self::http('GET', $base . 'subscriptionsv2/tokens/' . rawurlencode($token), $auth);
        if ($status !== 200 || !in_array($productId, array_column((array) ($s['lineItems'] ?? []), 'productId'), true)) {
            throw new \RuntimeException('google: subscription not found');
        }
        $state = $s['subscriptionState'] ?? '';
        $active = in_array($state, ['SUBSCRIPTION_STATE_ACTIVE', 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD'], true);
        if ($active && ($s['acknowledgementState'] ?? '') !== 'ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED') {
            self::http('POST', $base . 'subscriptions/' . rawurlencode($productId) . '/tokens/' . rawurlencode($token) . ':acknowledge', $auth, '{}');
        }
        if (!$active && $state !== 'SUBSCRIPTION_STATE_CANCELED') {
            throw new \RuntimeException('google: subscription not active');
        }
        return ['provider' => 'google', 'transactionId' => (string) ($s['latestOrderId'] ?? 'token:' . $token), 'storeProductId' => $productId,
            'account' => isset($s['externalAccountIdentifiers']['obfuscatedExternalAccountId']) ? strtolower((string) $s['externalAccountIdentifiers']['obfuscatedExternalAccountId']) : null, 'revoked' => false];
    }
}
