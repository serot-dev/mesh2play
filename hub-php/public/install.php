<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

/**
 * One-time installer: checks requirements, writes ../config.php and creates
 * the tables. Delete this file (or it disables itself) once installed.
 * CLI: php install.php --dsn="sqlite:/path/hub.db" [--db-user= --db-pass= --origin=https://mygame.com]
 */

use Mesh2Play\Hub\Db;

require __DIR__ . '/../src/Db.php';

$configFile = getenv('M2P_CONFIG') ?: __DIR__ . '/../config.php';
$cli = PHP_SAPI === 'cli';
$h = static fn (string $s) => htmlspecialchars($s, ENT_QUOTES);

$checks = [
    'PHP >= 8.3 (8.4+ recommended)' => PHP_VERSION_ID >= 80300,
    '64-bit PHP (32-bit PHP overflows times and balances)' => PHP_INT_SIZE >= 8,
    'ext-sodium (Ed25519)' => function_exists('sodium_crypto_sign_verify_detached'),
    'ext-pdo' => class_exists(PDO::class),
    'ext-openssl (Google login)' => function_exists('openssl_verify'),
    'ext-mbstring' => function_exists('mb_strlen'),
    'outbound HTTPS: ext-curl or allow_url_fopen (Stripe, App Store, Google Play, Google login, edges)' => function_exists('curl_init') || filter_var(ini_get('allow_url_fopen'), FILTER_VALIDATE_BOOLEAN),
    'config folder writable' => is_writable(dirname($configFile)),
];

if (is_file($configFile)) {
    $msg = 'Already installed. Delete config.php to reinstall, and delete install.php from the server.';
    exit($cli ? "$msg\n" : "<p>{$h($msg)}</p>");
}

$in = $cli ? getopt('', ['dsn:', 'db-user::', 'db-pass::', 'origin::', 'google::']) : $_POST;
$dsn = (string) ($in['dsn'] ?? '');
$errors = array_keys(array_filter($checks, static fn ($ok) => !$ok));

// A SQLite file named .php, or inside public/, would be a script the web server runs: whoever
// installs a freshly uploaded hub first could then put PHP into it (a display name, a save) and
// run code on the hosting account. Only a .db/.sqlite file outside public/ is accepted.
if (preg_match('/^sqlite:(.*)$/is', $dsn, $sq)) {
    $dir = realpath(dirname($sq[1]));
    $pub = realpath(__DIR__);
    if (!preg_match('/\.(db|sqlite3?)$/i', $sq[1]) || str_starts_with($sq[1], 'file:') || $dir === false
        || ($pub !== false && ($dir === $pub || str_starts_with($dir . DIRECTORY_SEPARATOR, $pub . DIRECTORY_SEPARATOR)))) {
        $errors[] = 'Database: the SQLite file must end in .db or .sqlite, be in an existing folder, and not be inside public/ (use data/hub.db)';
    }
}

// The form's token must match its cookie, and be there: an empty cookie and an empty field matched before.
$csrfOk = $cli || (strlen((string) ($_COOKIE['m2p_csrf'] ?? '')) === 32 && hash_equals((string) $_COOKIE['m2p_csrf'], (string) ($_POST['csrf'] ?? '')));
if ($dsn !== '' && !$errors && $csrfOk) {
    try {
        $user = ($in['db-user'] ?? $in['db_user'] ?? '') ?: null;
        $pass = ($in['db-pass'] ?? $in['db_pass'] ?? '') ?: null;
        $db = new Db($dsn, $user, $pass);
        $db->migrate();
        $cfg = [
            'dsn' => $dsn, 'db_user' => $user, 'db_pass' => $pass,
            'secret' => bin2hex(random_bytes(32)),
            'admin_token' => bin2hex(random_bytes(24)),
            'google_client_id' => (string) ($in['google'] ?? ''),
            'allowed_origins' => array_filter([(string) ($in['origin'] ?? '')]),
            'trusted_ip_headers' => [],
            // STUN servers the players use to connect to each other over the internet (GET /v1/ice):
            // free public ones to start with; change them, add your own, or add a TURN under 'turn'.
            'ice_servers' => [['urls' => ['stun:stun.cloudflare.com:3478']], ['urls' => ['stun:stun.l.google.com:19302']]],
            // Files the hub writes (the beacon's hash chain, which holds future beacon values; schema
            // flags; Google's keys) go to data/, which is never served, rather than next to config.php.
            'data_dir' => is_writable(dirname(__DIR__) . '/data') ? realpath(dirname(__DIR__) . '/data') : dirname($configFile),
        ];
        file_put_contents($configFile, "<?php\nreturn " . var_export($cfg, true) . ";\n", LOCK_EX);
        @chmod($configFile, 0600);
        $done = "Installed. Admin token (keep it secret): {$cfg['admin_token']}\nNow delete install.php.";
        if (!$cli) {
            header('Cache-Control: no-store');
            header('X-Frame-Options: DENY');
        }
        exit($cli ? "$done\n" : '<pre>' . $h($done) . '</pre>');
    } catch (Throwable $e) {
        $errors[] = 'Database: ' . $e->getMessage();
    }
}

if ($cli) {
    foreach ($checks as $k => $ok) {
        echo ($ok ? '[ok] ' : '[!!] ') . "$k\n";
    }
    exit($errors ? implode("\n", $errors) . "\n" : "Usage: php install.php --dsn=\"mysql:host=localhost;dbname=game\" --db-user=u --db-pass=p\n");
}
// The form is never shown inside another site's frame (a page could overlay it and get the owner to submit it).
header('X-Frame-Options: DENY');
header("Content-Security-Policy: frame-ancestors 'none'; default-src 'none'; style-src 'unsafe-inline'; form-action 'self'");
header('Cache-Control: no-store'); // it shows the admin token once: never from a cache
$csrf = bin2hex(random_bytes(16));
setcookie('m2p_csrf', $csrf, ['httponly' => true, 'samesite' => 'Strict', 'secure' => !empty($_SERVER['HTTPS'])]);
?><!doctype html>
<meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Mesh2Play hub installer</title>
<style>body{font:16px system-ui;max-width:640px;margin:2rem auto;padding:0 1rem}li{overflow-wrap:anywhere}label{display:block;overflow-wrap:anywhere}input,button{box-sizing:border-box;font:inherit;padding:.5rem}input{width:100%;margin:.25rem 0 1rem}</style>
<h1>Mesh2Play hub</h1>
<ul><?php foreach ($checks as $k => $ok) echo '<li>' . ($ok ? '✅ ' : '❌ ') . $h($k) . '</li>'; ?></ul>
<?php foreach ($errors as $e) echo '<p style="color:#b00">' . $h($e) . '</p>'; ?>
<form method="post">
  <input type="hidden" name="csrf" value="<?= $h($csrf) ?>">
  <label>Database DSN (MySQL: <code>mysql:host=localhost;dbname=game;charset=utf8mb4</code>, SQLite: <code>sqlite:<?= $h(dirname(__DIR__)) ?>/data/hub.db</code>)<input name="dsn" required></label>
  <label>DB user<input name="db_user"></label>
  <label>DB password<input name="db_pass" type="password"></label>
  <label>Game origin allowed by CORS (e.g. https://mygame.com)<input name="origin"></label>
  <label>Google client ID (optional)<input name="google"></label>
  <button>Install</button>
</form>
