<?php
// Mesh2Play — developed by Serot.Dev — MIT License
// With `public_holdings => 'none'`, nobody sees someone else's holdings: neither their items nor what
// is inside their containers (a house's furniture, a chest). Found in the full review: contents could
// still be read by anyone who knew the container's id.
// Usage: php hub-php/tests/holdings.php /path/to/config.php
declare(strict_types=1);

$base = $argv[1] ?? '';
if (!is_file($base)) {
    fwrite(STDERR, "usage: php hub-php/tests/holdings.php /path/to/config.php\n");
    exit(2);
}
$check = static function (bool $ok, string $what): void {
    if (!$ok) {
        fwrite(STDERR, "holdings test: $what\n");
        exit(1);
    }
};
$over = [];
$over['public_holdings'] = 'none';
$over['admin_token'] = 'holdings-admin-token';
$over['rate_per_minute'] = 100000;
$dir = sys_get_temp_dir() . '/m2p-holdings-' . bin2hex(random_bytes(4));
mkdir($dir);
// The base config is required, not copied: it may hold closures (test-extras.php adds one), which
// var_export cannot write back.
file_put_contents("$dir/config.php", '<?php return array_replace(require ' . var_export(realpath($base), true) . ', ' . var_export($over, true) . ');');
$port = 20000 + random_int(0, 20000);
$server = proc_open(
    [PHP_BINARY, '-d', 'display_errors=0', '-S', "127.0.0.1:$port", __DIR__ . '/../public/index.php'],
    [1 => ['file', '/dev/null', 'w'], 2 => ['file', '/dev/null', 'w']],
    $pipes,
    null,
    ['M2P_CONFIG' => "$dir/config.php"] + getenv(),
);
$req = static function (string $method, string $path, $body = null, ?string $token = null, array $extra = []) use ($port): array {
    $headers = "content-type: application/json\r\n" . ($token ? "authorization: Bearer $token\r\n" : '');
    foreach ($extra as $k => $v) $headers .= "$k: $v\r\n";
    $ctx = stream_context_create(['http' => ['method' => $method, 'header' => $headers, 'content' => $body === null ? '' : json_encode($body), 'ignore_errors' => true, 'timeout' => 10]]);
    $raw = @file_get_contents("http://127.0.0.1:$port/v1$path", false, $ctx);
    $status = (int) (explode(' ', $http_response_header[0] ?? 'HTTP/1.1 0')[1] ?? 0);
    return [$status, json_decode((string) $raw, true)];
};
try {
    for ($i = 0; $i < 50 && $req('GET', '/health')[0] === 0; $i++) usleep(100_000);
    $user = function () use ($req, $check): array {
        [$s, $r] = $req('POST', '/auth/register', ['email' => 'holdings-' . bin2hex(random_bytes(4)) . '@x.dev', 'password' => 'a-good-password']);
        $check($s === 200, "sign up ($s)");
        return [$r['token'], $r['account']['id']];
    };
    [$me, $meId] = $user();
    [$other] = $user();
    [$s] = $req('POST', '/admin/grant', ['accountId' => $meId, 'grant' => ['items' => [['kind' => 'house'], ['kind' => 'sofa']]]], null, ['x-admin-token' => 'holdings-admin-token']);
    $check($s === 200, "admin grant ($s)");
    [, $mine] = $req('GET', '/assets', null, $me);
    $uids = array_column($mine['items'] ?? [], 'uid', 'kind');
    $check(isset($uids['house'], $uids['sofa']), 'the granted items are not there');
    [$s] = $req('PUT', '/assets/' . rawurlencode($uids['house']) . '/contents', ['version' => 0, 'entries' => [['uid' => $uids['sofa'], 'x' => 1, 'y' => 1]]], $me);
    $check($s === 200, "furnishing the house ($s)");
    [$s] = $req('GET', '/assets?account=' . rawurlencode($meId), null, $other);
    $check($s === 403, "someone else's items were visible ($s)");
    [$s] = $req('GET', '/assets/' . rawurlencode($uids['house']) . '/contents', null, $other);
    $check($s === 404, "what is inside someone else's house was visible ($s)");
    [$s, $c] = $req('GET', '/assets/' . rawurlencode($uids['house']) . '/contents', null, $me);
    $check($s === 200 && count($c['entries'] ?? []) === 1, "the owner cannot see its own house ($s)");
    echo "holdings test: ok\n";
} finally {
    proc_terminate($server);
    proc_close($server);
}
