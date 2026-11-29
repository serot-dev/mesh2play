<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub;

/**
 * Canonical JSON identical to `canonicalJson` in @mesh2play/core:
 * sorted keys, no extra spaces. Signatures made in the browser verify here.
 */
final class Canonical
{
    private const FLAGS = JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_LINE_TERMINATORS | JSON_THROW_ON_ERROR;

    /** @param mixed $v value decoded with json_decode($raw, false) (objects as stdClass). */
    public static function encode(mixed $v): string
    {
        if ($v === null || is_bool($v) || is_string($v)) {
            return json_encode($v, self::FLAGS);
        }
        if (is_int($v)) {
            return (string) $v;
        }
        if (is_float($v)) {
            if (!is_finite($v)) {
                throw new \InvalidArgumentException('non-finite number');
            }
            return self::jsNumber($v);
        }
        if (is_array($v)) {
            return '[' . implode(',', array_map([self::class, 'encode'], $v)) . ']';
        }
        if ($v instanceof \stdClass) {
            $props = get_object_vars($v);
            $keys = array_keys($props);
            usort($keys, static fn ($a, $b) => strcmp(self::utf16Key((string) $a), self::utf16Key((string) $b)));
            $parts = [];
            foreach ($keys as $k) {
                $parts[] = json_encode((string) $k, self::FLAGS) . ':' . self::encode($props[$k]);
            }
            return '{' . implode(',', $parts) . '}';
        }
        throw new \InvalidArgumentException('unsupported type');
    }

    /**
     * A float written exactly like JavaScript's `String(number)` (ECMAScript
     * Number::toString): shortest round-trip digits, plain notation for
     * exponents from -7 to 20, otherwise `1e-7` / `1.5e+21` style.
     */
    public static function jsNumber(float $v): string
    {
        if ($v == 0.0) {
            return '0'; // also -0
        }
        // Shortest digits that round-trip (serialize_precision = -1).
        $old = ini_set('serialize_precision', '-1');
        $repr = json_encode(abs($v));
        if ($old !== false) {
            ini_set('serialize_precision', $old);
        }
        if (!preg_match('/^(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/D', (string) $repr, $m)) {
            throw new \InvalidArgumentException('number');
        }
        $digits = $m[1] . ($m[2] ?? '');
        $n = strlen($m[1]) + (int) ($m[3] ?? 0); // decimal point position
        $lead = strlen($digits) - strlen(ltrim($digits, '0'));
        $digits = rtrim(substr($digits, $lead), '0');
        $n -= $lead;
        $k = strlen($digits);
        if ($k <= $n && $n <= 21) {
            $out = $digits . str_repeat('0', $n - $k);
        } elseif (0 < $n && $n <= 21) {
            $out = substr($digits, 0, $n) . '.' . substr($digits, $n);
        } elseif (-6 < $n && $n <= 0) {
            $out = '0.' . str_repeat('0', -$n) . $digits;
        } else {
            $e = $n - 1;
            $out = $digits[0] . ($k > 1 ? '.' . substr($digits, 1) : '') . 'e' . ($e < 0 ? '-' : '+') . abs($e);
        }
        return ($v < 0 ? '-' : '') . $out;
    }

    /** Sort key that matches JavaScript's default (UTF-16 code unit) ordering. */
    private static function utf16Key(string $s): string
    {
        return (string) mb_convert_encoding($s, 'UTF-16BE', 'UTF-8');
    }

    public static function sha256(mixed $v): string
    {
        return hash('sha256', self::encode($v));
    }

    /** Ed25519 verification of a value signed with `signValue` (hex inputs). */
    public static function verify(string $publicKeyHex, mixed $value, string $sigHex): bool
    {
        if (!ctype_xdigit($publicKeyHex) || strlen($publicKeyHex) !== 64 || !ctype_xdigit($sigHex) || strlen($sigHex) !== 128) {
            return false;
        }
        try {
            return sodium_crypto_sign_verify_detached(hex2bin($sigHex), self::encode($value), hex2bin($publicKeyHex));
        } catch (\Throwable) {
            return false;
        }
    }
}
