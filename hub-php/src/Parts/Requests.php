<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub\Parts;

use Mesh2Play\Hub\Fail;

/** Requests: the table of routes, their parameters, and the JSON body with its limits. */
trait Requests
{
    private ?array $body = null;

    /** Percent-decodes a path parameter like JavaScript's decodeURIComponent ('+' stays '+'), refusing invalid UTF-8. */
    private static function decodeParam(string $v): string
    {
        $d = rawurldecode($v);
        if (preg_match('/%(?![0-9A-Fa-f]{2})/', $v) || !mb_check_encoding($d, 'UTF-8')) {
            throw new Fail(400, 'bad_request');
        }
        return $d;
    }

    /** Parsed JSON body as stdClass (so canonical JSON keeps `{}` vs `[]`). */
    private static function hasProtoKey(mixed $v): bool
    {
        if ($v instanceof \stdClass) {
            foreach (get_object_vars($v) as $k => $x) {
                if ($k === '__proto__' || self::hasProtoKey($x)) {
                    return true;
                }
            }
        } elseif (is_array($v)) {
            foreach ($v as $x) {
                if (self::hasProtoKey($x)) {
                    return true;
                }
            }
        }
        return false;
    }

    /** Parsed JSON body. `$max` is the body size in bytes (64 KiB, 80 KiB for saves and purchases: same as the Node hub). */
    private function json(array $c, int $max = 65536): \stdClass
    {
        if (strlen($c['raw']) > $max) {
            throw new Fail(413, 'too_large');
        }
        if ($this->body === null) {
            try {
                $raw = str_starts_with($c['raw'], "\xEF\xBB\xBF") ? substr($c['raw'], 3) : $c['raw']; // a byte-order mark, skipped as in the Node hub
                $v = json_decode($raw === '' ? '{}' : $raw, false, 32, JSON_THROW_ON_ERROR);
            } catch (\JsonException) {
                throw new Fail(400, 'bad_request');
            }
            if (!$v instanceof \stdClass || self::hasProtoKey($v)) {
                throw new Fail(400, 'bad_request'); // `__proto__` keys are refused, as in the Node hub
            }
            $this->body = [$v];
        }
        return $this->body[0];
    }

    /**
     * Query string read as the Node hub (URLSearchParams) reads it: names taken literally (no
     * `a[]` arrays, no `.` turned into `_`), and the first of repeated names wins.
     */
    private static function parseQuery(string $qs): array
    {
        $out = [];
        foreach ($qs === '' ? [] : explode('&', $qs) as $pair) {
            if ($pair === '') {
                continue;
            }
            [$k, $v] = array_pad(explode('=', $pair, 2), 2, '');
            $k = urldecode($k);
            if (!array_key_exists($k, $out)) {
                $out[$k] = urldecode($v);
            }
        }
        return $out;
    }

    /** Integer query parameter, same rule as the Node hub: missing → `$def`, not an integer → 400. */
    private static function qInt(array $q, string $name, int $def): int
    {
        if (!array_key_exists($name, $q)) {
            return $def;
        }
        $v = $q[$name];
        if (!is_string($v) || !preg_match('/^-?\d{1,15}$/D', $v)) {
            throw new Fail(400, 'bad_request');
        }
        return (int) $v;
    }

    private static function str(mixed $v, int $max, int $min = 0): string
    {
        if (!is_string($v) || strlen($v) > $max || mb_strlen($v) < $min) {
            throw new Fail(400, 'bad_request');
        }
        return $v;
    }

    private static function int(mixed $v): int
    {
        if (!is_int($v)) {
            throw new Fail(400, 'bad_request');
        }
        return $v;
    }

    private static function match(string $re, mixed $v): string
    {
        if (!is_string($v) || !preg_match($re, $v)) {
            throw new Fail(400, 'bad_request');
        }
        return $v;
    }

    /** An optional body field: absent → null; present, it must pass `$ok` (null is not absent, as in the Node hub). */
    private static function opt(\stdClass $b, string $k, callable $ok): mixed
    {
        if (!property_exists($b, $k)) {
            return null;
        }
        if (!$ok($b->{$k})) {
            throw new Fail(400, 'bad_request');
        }
        return $b->{$k};
    }

    private static function between(int $min, int $max): \Closure
    {
        return static fn ($v) => is_int($v) && $v >= $min && $v <= $max;
    }
}
