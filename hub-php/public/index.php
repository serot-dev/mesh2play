<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

/**
 * Mesh2Play hub — front controller. Upload the `hub-php` folder to your
 * hosting, point a (sub)domain at `public/` (or keep the provided .htaccess)
 * and open install.php once.
 */

use Mesh2Play\Hub\App;
use Mesh2Play\Hub\Db;

if (PHP_VERSION_ID < 80300) {
    http_response_code(500);
    header('Content-Type: application/json');
    exit('{"error":"php_8.3_required"}');
}
// Times are kept in milliseconds and balances up to 2^53: a 32-bit PHP (Raspberry Pi OS 32-bit,
// some old hosts) would overflow them into floats and get sessions, money and limits wrong.
if (PHP_INT_SIZE < 8) {
    http_response_code(500);
    header('Content-Type: application/json');
    exit('{"error":"php_64bit_required"}');
}

spl_autoload_register(static function (string $class): void {
    $prefix = 'Mesh2Play\\Hub\\';
    if (str_starts_with($class, $prefix)) {
        require __DIR__ . '/../src/' . substr($class, strlen($prefix)) . '.php';
    }
});

$configFile = getenv('M2P_CONFIG') ?: __DIR__ . '/../config.php';
if (!is_file($configFile)) {
    http_response_code(503);
    header('Content-Type: application/json');
    exit('{"error":"not_installed"}');
}
/** @var array<string, mixed> $cfg */
$cfg = require $configFile;

// Real client IP: only trust proxy headers you configured (e.g. Cloudflare).
$ip = $_SERVER['REMOTE_ADDR'] ?? '0.0.0.0';
foreach ((array) ($cfg['trusted_ip_headers'] ?? []) as $h) {
    $key = 'HTTP_' . strtoupper(str_replace('-', '_', $h));
    if (!empty($_SERVER[$key])) {
        // X-Forwarded-For lists every hop: the last one is what your proxy saw (the first ones are
        // whatever the client sent). Single-value headers (CF-Connecting-IP) are the same either way.
        $parts = explode(',', (string) $_SERVER[$key]);
        $ip = trim((string) end($parts));
        break;
    }
}

$headers = [];
foreach ($_SERVER as $k => $v) {
    if (str_starts_with($k, 'HTTP_')) {
        $headers[str_replace('_', '-', strtolower(substr($k, 5)))] = (string) $v;
    }
}
if (isset($_SERVER['CONTENT_TYPE'])) {
    $headers['content-type'] = (string) $_SERVER['CONTENT_TYPE'];
}
if (!isset($headers['authorization']) && isset($_SERVER['REDIRECT_HTTP_AUTHORIZATION'])) {
    $headers['authorization'] = (string) $_SERVER['REDIRECT_HTTP_AUTHORIZATION']; // some Apache setups
}

try {
    $db = new Db((string) $cfg['dsn'], $cfg['db_user'] ?? null, $cfg['db_pass'] ?? null);
} catch (Throwable $e) {
    error_log('mesh2play hub: database unavailable: ' . $e->getMessage()); // never leak DSN/credentials to clients
    http_response_code(503);
    header('Content-Type: application/json');
    header('Retry-After: 5');
    exit('{"error":"unavailable"}');
}
// Upgrades are automatic: new tables/indexes are created once per schema version.
$schemaFlag = rtrim((string) ($cfg['data_dir'] ?? sys_get_temp_dir()), '/') . '/m2p-schema-' . Db::SCHEMA . '-' . substr(hash('sha256', (string) $cfg['dsn']), 0, 8);
if (!is_file($schemaFlag)) {
    $db->migrate($cfg['lower_is_better'] ?? []);
    @touch($schemaFlag);
}
$app = new App($db, $cfg);
[$status, $outHeaders, $body] = $app->handle(
    (string) ($_SERVER['REQUEST_METHOD'] ?? 'GET'),
    (string) ($_SERVER['REQUEST_URI'] ?? '/'),
    $headers,
    (string) file_get_contents('php://input', false, null, 0, 512 * 1024 + 1), // App refuses more than 512 KiB
    $ip,
);
http_response_code($status);
header_remove('X-Powered-By'); // the PHP version is nobody's business
foreach ($outHeaders as $k => $v) {
    header("$k: $v");
}
echo $body;
