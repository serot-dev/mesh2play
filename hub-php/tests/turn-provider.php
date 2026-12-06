<?php
// Mesh2Play — developed by Serot.Dev — MIT License
// TURN from a provider: settings checked, outside data filtered, credentials cached per account for
// half their life, and a provider that fails leaves players with STUN for 30 s without retrying.
// Usage: php hub-php/tests/turn-provider.php [http://127.0.0.1:8799/cloudflare]  (the stand-in of
// packages/hub/test/stripe-mock.mjs; without it only the offline checks run)
declare(strict_types=1);
spl_autoload_register(static function (string $class): void {
    $prefix = 'Mesh2Play\\Hub\\';
    if (str_starts_with($class, $prefix)) {
        require __DIR__ . '/../src/' . substr($class, strlen($prefix)) . '.php';
    }
});
use Mesh2Play\Hub\TurnProvider;

$check = static function (bool $ok, string $what): void {
    if (!$ok) {
        fwrite(STDERR, "turn provider test: $what\n");
        exit(1);
    }
};
$throws = static function (array $cfg): bool {
    try {
        TurnProvider::check($cfg);
        return false;
    } catch (\RuntimeException) {
        return true;
    }
};
$good = ['provider' => 'cloudflare', 'key_id' => 'key-test-1', 'api_token' => 'cf-token-0123456789'];
$check(!$throws($good), 'good settings pass');
$check($throws(['provider' => 'nobody'] + $good), 'an unknown provider is refused');
$check($throws(['key_id' => 'bad key'] + $good), 'a bad key id is refused');
$check($throws(['api_token' => 'short'] + $good), 'a short token is refused');
$check($throws(['endpoint' => 'ftp://x'] + $good), 'a bad endpoint is refused');

$check(TurnProvider::turnOnly([
    ['urls' => ['stun:s.test:3478']],
    ['urls' => ['turn:a.test:3478', 'http://x', 'turns:a.test:443'], 'username' => 'u', 'credential' => 'c'],
    ['urls' => 'turn:b.test:3478', 'username' => 'u'],
    ['urls' => ['turn:c d'], 'username' => 'u', 'credential' => 'c'],
    null,
]) === [['urls' => ['turn:a.test:3478', 'turns:a.test:443'], 'username' => 'u', 'credential' => 'c']], 'only TURN with credentials, checked');

$dir = sys_get_temp_dir() . '/m2p-turn-' . bin2hex(random_bytes(4));
mkdir($dir, 0700);
$now = 2_000_000_000_000;

// Down: nothing answers on port 9 (discard); null, and no second try for 30 s.
ini_set('error_log', $dir . '/log');
$down = new TurnProvider(['endpoint' => 'http://127.0.0.1:9'] + $good, $dir, 'salt');
$check($down->credentials('acc', $now) === null, 'a provider that fails gives no TURN');
$check(is_file("$dir/turn-down"), 'it is left alone for a while');
$t0 = microtime(true);
$check($down->credentials('acc', $now + 1000) === null && microtime(true) - $t0 < 0.05, 'not asked again within 30 s');
$check(str_contains((string) file_get_contents("$dir/log"), 'TURN provider cloudflare failed'), 'the failure is logged');

$endpoint = $argv[1] ?? '';
if ($endpoint !== '') {
    $calls = static fn (): int => (int) (json_decode((string) file_get_contents(dirname($endpoint) . '/cloudflare/calls'), true)['calls'] ?? -1);
    @unlink("$dir/turn-down");
    $p = new TurnProvider(['endpoint' => $endpoint, 'ttl' => 3600] + $good, $dir, 'salt');
    $before = $calls();
    [$servers, $left] = $p->credentials('acc', $now) ?? [[], 0];
    $check(count($servers) === 1 && str_starts_with($servers[0]['username'], 'cf-user-') && $left === 3600, 'credentials from the provider');
    $check($p->credentials('acc', $now + 20 * 60000)[0] === $servers, 'the same ones while fresh');
    $check($calls() === $before + 1, 'one call for both');
    $check(($p->credentials('acc', $now + 31 * 60000)[0][0]['username'] ?? '') !== $servers[0]['username'], 'new ones past half their life');
    $check(($p->credentials('other', $now)[0][0]['credential'] ?? '') !== $servers[0]['credential'], 'per account');
    $files = glob("$dir/turn-*.json") ?: [];
    $check(count($files) === 2 && (fileperms($files[0]) & 0777) === 0600, 'cached, readable only by the hub');
}
array_map('unlink', glob("$dir/*") ?: []);
rmdir($dir);
echo "turn provider: ok\n";
