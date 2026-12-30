<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub;

/** Minimal RS256 verification for Google ID tokens (no Composer needed). */
final class Jwt
{
    private static function b64d(string $s): string
    {
        return (string) base64_decode(strtr($s, '-_', '+/') . str_repeat('=', (4 - strlen($s) % 4) % 4), true);
    }

    /** Google's signing keys, cached on disk for one hour. @return array<string, string> kid => PEM */
    public static function jwks(string $url, string $dir): array
    {
        $file = rtrim($dir, '/') . '/m2p-jwks-' . md5($url) . '.json';
        $raw = is_file($file) && filemtime($file) > time() - 3600 ? (string) file_get_contents($file) : '';
        if ($raw === '') {
            [$status, $raw] = Http::request('GET', $url, [], '', 5);
            if ($status === 200 && $raw !== '') {
                @file_put_contents($file, $raw, LOCK_EX);
            }
        }
        $out = [];
        foreach ((json_decode($raw, true)['keys'] ?? []) as $k) {
            if (($k['kty'] ?? '') === 'RSA' && isset($k['kid'], $k['n'], $k['e'])) {
                $out[$k['kid']] = self::pem(self::b64d($k['n']), self::b64d($k['e']));
            }
        }
        return $out;
    }

    /** @param array<string, string> $keys @return array<string, mixed>|null */
    public static function verifyRs256(string $jwt, array $keys): ?array
    {
        $p = explode('.', $jwt);
        if (count($p) !== 3) {
            return null;
        }
        $h = json_decode(self::b64d($p[0]), true);
        if (!is_array($h) || ($h['alg'] ?? '') !== 'RS256' || !is_string($h['kid'] ?? null) || !isset($keys[$h['kid']])) {
            return null;
        }
        if (openssl_verify($p[0] . '.' . $p[1], self::b64d($p[2]), $keys[$h['kid']], OPENSSL_ALGO_SHA256) !== 1) {
            return null;
        }
        $c = json_decode(self::b64d($p[1]), true);
        return is_array($c) ? $c : null;
    }

    /** Builds a PEM public key from RSA modulus/exponent (DER by hand). */
    private static function pem(string $n, string $e): string
    {
        $len = static function (int $l): string {
            if ($l < 128) {
                return chr($l);
            }
            $b = ltrim(pack('N', $l), "\0");
            return chr(0x80 | strlen($b)) . $b;
        };
        $int = static fn (string $x) => "\x02" . $len(strlen($x = (ord($x[0]) > 127 ? "\0" . $x : $x))) . $x;
        $rsa = "\x30" . $len(strlen($body = $int($n) . $int($e))) . $body;
        $bits = "\x03" . $len(strlen($rsa) + 1) . "\0" . $rsa;
        $algo = "\x30\x0d\x06\x09\x2a\x86\x48\x86\xf7\x0d\x01\x01\x01\x05\x00";
        $spki = "\x30" . $len(strlen($algo . $bits)) . $algo . $bits;
        return "-----BEGIN PUBLIC KEY-----\n" . chunk_split(base64_encode($spki), 64, "\n") . "-----END PUBLIC KEY-----\n";
    }
}
