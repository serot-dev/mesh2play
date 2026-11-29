<?php
// Mesh2Play — developed by Serot.Dev — MIT License
// Prints App::rateKey() for each address given as an argument (used by packages/hub/test/rate-key.test.ts).
declare(strict_types=1);
spl_autoload_register(static function (string $class): void {
    $prefix = 'Mesh2Play\\Hub\\';
    if (str_starts_with($class, $prefix)) {
        require __DIR__ . '/../src/' . substr($class, strlen($prefix)) . '.php';
    }
});
foreach (array_slice($argv, 1) as $ip) {
    echo \Mesh2Play\Hub\App::rateKey($ip), "\n";
}
