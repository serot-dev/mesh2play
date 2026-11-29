<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);
// Reads a JSON array of values on stdin and prints the canonical JSON of each
// one per line, decoding exactly as the hub does. Used by packages/hub/test/php-canonical.test.ts to compare
// with @mesh2play/core byte for byte.
require __DIR__ . '/../src/Canonical.php';
$values = json_decode(stream_get_contents(STDIN), false, 512, JSON_THROW_ON_ERROR);
foreach ($values as $v) {
    echo Mesh2Play\Hub\Canonical::encode($v), "\n";
}
