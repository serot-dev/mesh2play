<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

// The classes of the hub, each in its file here: `Mesh2Play\Hub\Parts\Rooms` is `Parts/Rooms.php`.
spl_autoload_register(static function (string $class): void {
    $prefix = 'Mesh2Play\\Hub\\';
    if (str_starts_with($class, $prefix)) {
        require __DIR__ . '/' . str_replace('\\', '/', substr($class, strlen($prefix))) . '.php';
    }
});
