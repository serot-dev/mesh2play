<?php
// Mesh2Play — developed by Serot.Dev — MIT License
// A config.php with a TURN that looks wrong (example values left in) must not stop the hub: it
// answers, signs players in, hands out STUN without that TURN, and says why once in the error log.
// Found on a published demo: every request failed while `turn_provider` held placeholders.
// Usage: php hub-php/tests/bad-ice.php /path/to/config.php
declare(strict_types=1);

$base = $argv[1] ?? '';
if (!is_file($base)) {
    fwrite(STDERR, "usage: php hub-php/tests/bad-ice.php /path/to/config.php\n");
    exit(2);
}
$check = static function (bool $ok, string $what): void {
    if (!$ok) {
        fwrite(STDERR, "bad ice test: $what\n");
        exit(1);
    }
};
$over = [];
$over['turn_provider'] = ['provider' => 'cloudflare', 'key_id' => 'YOUR-KEY', 'api_token' => 'YOUR-TOKEN'];
$over['turn'] = ['urls' => ['turn:turn.test:3478'], 'secret' => 'short'];
$over['rate_per_minute'] = 100000;
$dir = sys_get_temp_dir() . '/m2p-bad-ice-' . bin2hex(random_bytes(4));
mkdir($dir);
// The base config is required, not copied: it may hold closures (test-extras.php adds one), which
// var_export cannot write back.
file_put_contents("$dir/config.php", '<?php return array_replace(require ' . var_export(realpath($base), true) . ', ' . var_export($over, true) . ');');
$log = "$dir/error.log";
$port = 20000 + random_int(0, 20000);
$server = proc_open(
    [PHP_BINARY, '-d', 'display_errors=0', '-d', 'log_errors=1', '-d', "error_log=$log", '-S', "127.0.0.1:$port", __DIR__ . '/../public/index.php'],
    [1 => ['file', '/dev/null', 'w'], 2 => ['file', '/dev/null', 'w']],
    $pipes,
    null,
    ['M2P_CONFIG' => "$dir/config.php"] + getenv(),
);
$req = static function (string $method, string $path, ?array $body = null, ?string $token = null) use ($port): array {
    $headers = "content-type: application/json\r\n" . ($token ? "authorization: Bearer $token\r\n" : '');
    $ctx = stream_context_create(['http' => ['method' => $method, 'header' => $headers, 'content' => $body === null ? '' : json_encode($body), 'ignore_errors' => true, 'timeout' => 10]]);
    $raw = @file_get_contents("http://127.0.0.1:$port/v1$path", false, $ctx);
    $status = (int) (explode(' ', $http_response_header[0] ?? 'HTTP/1.1 0')[1] ?? 0);
    return [$status, json_decode((string) $raw, true)];
};
try {
    for ($i = 0; $i < 50 && $req('GET', '/health')[0] === 0; $i++) usleep(100_000);
    [$status] = $req('GET', '/health');
    $check($status === 200, "the hub does not answer ($status)");
    [$status, $r] = $req('POST', '/auth/register', ['email' => 'bad-ice-' . bin2hex(random_bytes(3)) . '@x.dev', 'password' => 'a-good-password']);
    $check($status === 200 && is_string($r['token'] ?? null), "signing up failed ($status)");
    [$status, $ice] = $req('GET', '/ice', null, $r['token']);
    $check($status === 200, "/ice failed ($status)");
    $urls = array_merge(...array_map(fn ($s) => (array) $s['urls'], $ice['iceServers'] ?? []));
    $check($urls && !array_filter($urls, fn ($u) => str_starts_with($u, 'turn')), 'the wrong TURN is still handed out: ' . json_encode($urls));
    $text = (string) @file_get_contents($log);
    $check(substr_count($text, 'turn_provider: key_id or api_token looks wrong') >= 1, 'the error log does not say what is wrong');
    $check(substr_count($text, 'turn: urls must start') >= 1, 'the error log does not mention the bad turn');
    echo "bad ice test: ok\n";
} finally {
    proc_terminate($server);
    proc_close($server);
}
