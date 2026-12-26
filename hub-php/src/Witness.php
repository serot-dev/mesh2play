<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub;

/** Witnesses for shared things: the same rules as the Node hub (`witness.ts`, which says why). */
final class Witness
{
    /** Limits shared with the Node hub (`WITNESS_RULES`). */
    public const EACH = 3;
    public const EVERY_MS = 600000;
    public const LATE_MS = 900000;
    public const THING = '/^[\x21-\x7e]{1,64}$/D';

    /** What the hub signs. */
    public static function signed(\stdClass $d): \stdClass
    {
        return (object) ['t' => 'm2p.witness', 'thing' => $d->thing, 'by' => $d->by, 'at' => $d->at, 'until' => $d->until];
    }

    /** A draw as it came with a receipt, well formed, or null. */
    public static function draw(mixed $d): ?\stdClass
    {
        $ok = $d instanceof \stdClass && is_string($d->thing ?? null) && preg_match(self::THING, $d->thing) && is_array($d->by ?? null) && count($d->by) <= self::EACH
            && !array_filter($d->by, static fn ($k) => !is_string($k) || !preg_match('/^[0-9a-f]{64}$/D', $k)) && is_int($d->at ?? null) && is_int($d->until ?? null) && is_string($d->sig ?? null) && strlen($d->sig) <= 256;
        return $ok ? $d : null;
    }
}
