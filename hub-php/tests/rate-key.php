<?php
// Mesh2Play — developed by Serot.Dev — MIT License
// Prints App::rateKey() for each address given as an argument (used by packages/hub/test/rate-key.test.ts).
declare(strict_types=1);
require __DIR__ . '/../src/autoload.php';
foreach (array_slice($argv, 1) as $ip) {
    echo \Mesh2Play\Hub\App::rateKey($ip), "\n";
}
