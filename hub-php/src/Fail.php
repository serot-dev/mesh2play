<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub;

/** Thrown by handlers: becomes `{ "error": code }` with an HTTP status. */
final class Fail extends \Exception
{
    /** @param array<string, mixed> $more said with the code */
    public function __construct(public readonly int $status, public readonly string $codeName, public readonly array $more = [])
    {
        parent::__construct($codeName);
    }
}
