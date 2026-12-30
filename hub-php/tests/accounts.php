<?php
// Mesh2Play — developed by Serot.Dev — MIT License
// Accounts over time: a key retired long ago is free again, a kept room closes with its owner, the
// addresses that made guests are forgotten after an hour, the beacon keeps only this week's chain,
// and the rate limit holds in APCu too (when it is there: apc.enable_cli=1).
// Usage: php hub-php/tests/accounts.php <config.php>
declare(strict_types=1);
spl_autoload_register(static function (string $class): void {
    $prefix = 'Mesh2Play\\Hub\\';
    if (str_starts_with($class, $prefix)) {
        require __DIR__ . '/../src/' . substr($class, strlen($prefix)) . '.php';
    }
});
$cfg = require $argv[1] ?? '';
$db = new \Mesh2Play\Hub\Db((string) $cfg['dsn'], $cfg['db_user'] ?? null, $cfg['db_pass'] ?? null);
$db->migrate();
$dir = sys_get_temp_dir() . '/m2p-accounts-' . bin2hex(random_bytes(4));
mkdir($dir);
$types = ['hall' => ['max' => 4, 'visibility' => ['private'], 'persistent' => true]];
$app = static fn (int $rate) => new \Mesh2Play\Hub\App($db, ['data_dir' => $dir, 'room_types' => $types, 'guests' => ['ttl_days' => 7, 'per_ip_per_hour' => 2, 'max' => 100000], 'rate_per_minute' => $rate] + $cfg);
$check = static function (bool $ok, string $what): void {
    if (!$ok) {
        fwrite(STDERR, "accounts test: $what\n");
        exit(1);
    }
};
$call = static function (string $method, string $path, ?array $body = null, string $token = '', string $ip = '198.51.100.7', int $rate = 100000) use ($app): array {
    [$status, , $raw] = $app($rate)->handle($method, '/v1' . $path, ['content-type' => 'application/json'] + ($token ? ['authorization' => "Bearer $token"] : []), $body === null ? '' : json_encode((object) $body), $ip);
    return [$status, json_decode((string) $raw, true)];
};
$player = static function () use ($call): array {
    $r = $call('POST', '/auth/register', ['email' => 'acc' . bin2hex(random_bytes(6)) . '@test.dev', 'password' => 'a-good-password'])[1];
    return [$r['token'], $r['account']['id']];
};
$register = static function (array $p, string $pair) use ($call): int {
    $pk = bin2hex(sodium_crypto_sign_publickey($pair));
    $sig = sodium_crypto_sign_detached(\Mesh2Play\Hub\Canonical::encode((object) ['t' => 'mesh2play-key', 'account' => $p[1]]), sodium_crypto_sign_secretkey($pair));
    return $call('POST', '/keys', ['publicKey' => $pk, 'proof' => bin2hex($sig)], $p[0])[0];
};

$a = $player();
$b = $player();
$old = sodium_crypto_sign_keypair();
$check($register($a, $old) === 200, 'a key is registered');
$check($register($b, $old) === 409, 'it is of one account');
usleep(2000); // the next key comes in another millisecond: which of two is older is told by when they came
for ($i = 0; $i < 105; $i++) {
    $check($register($a, $key = sodium_crypto_sign_keypair()) === 200, 'a new device is let in');
}
$check($register($b, $old) === 200, 'a key retired long ago is free');

[$s, $made] = $call('POST', '/rooms', ['type' => 'hall', 'peer' => bin2hex(sodium_crypto_sign_publickey($key))], $a[0]);
$check($s === 200, 'a kept room is made');
$check($call('DELETE', '/me', ['confirm' => 'DELETE', 'password' => 'a-good-password'], $a[0])[0] === 200, 'its owner is erased');
$check($db->one('SELECT 1 FROM m2p_rooms WHERE id = ?', [$made['room']['id']]) === null, 'the room closes with it');

$c = $player();
$id = $call('GET', '/me', null, $c[0])[1]['id'];
$db->tx(function () use ($db, $id) {
    for ($i = 0; $i < 9999; $i++) {
        $db->run('INSERT INTO m2p_loot_counts (account, box, n) VALUES (?, ?, 1)', [$id, "made-up-$i"]);
    }
});
$check($call('POST', '/offline/sync', ['checkpoint' => 'c', 'head' => 'h', 'length' => 1], $c[0])[0] === 200, 'an offline session has its place');
$check($call('POST', '/loot/claim', ['boxId' => 'one-more', 'n' => 0], $c[0])[1]['error'] === 'limit_reached', 'boxes made up have an end');
$check($call('POST', '/loot/claim', ['boxId' => 'made-up-1', 'n' => 1], $c[0])[0] === 200, 'those it has go on');
$check($call('POST', '/reports', ['player' => str_repeat('ab', 32), 'kind' => 'agree'], $c[0])[1]['recorded'] === false
    && $db->one('SELECT 1 FROM m2p_reputation WHERE node = ?', [str_repeat('ab', 32)]) === null, 'what does not count is not kept');

$ip = '203.0.113.' . random_int(1, 254);
$row = fn () => $db->one('SELECT v FROM m2p_kv WHERE k = ?', ["guestip:$ip"]);
$db->run('DELETE FROM m2p_kv WHERE k = ?', ["guestip:$ip"]);
$check(array_map(fn () => $call('POST', '/auth/guest', [], '', $ip)[0], [1, 2, 3]) === [200, 200, 429], 'two guests an hour from one address');
$check($row() !== null, 'the address is kept for the hour');
$db->run('UPDATE m2p_kv SET v = ? WHERE k = ?', ['[' . ((int) floor(microtime(true) * 1000) - 3700000) . ']', "guestip:$ip"]);
$check($call('POST', '/auth/guest', [], '', '198.51.100.' . random_int(10, 250))[0] !== 500 && $row() === null, 'and forgotten after it');

$first = $call('GET', '/beacon')[1];
$check(count(glob("$dir/m2p-beacon-*") ?: []) === 1, 'one chain on disk');
$stale = str_replace('-' . $first['season'] . '.bin', '-1.bin', glob("$dir/m2p-beacon-*")[0]);
rename(glob("$dir/m2p-beacon-*")[0], $stale);
$check($call('GET', '/beacon')[1]['commitment'] === $first['commitment'], 'the same chain all week');
$check(!is_file($stale) && count($files = glob("$dir/m2p-beacon-*") ?: []) === 1 && (fileperms($files[0]) & 0077) === 0, "only this week's is kept, for its owner alone");

if (function_exists('apcu_enabled') && apcu_enabled()) {
    $codes = array_count_values(array_map(fn () => $call('GET', '/key', null, '', '192.0.2.' . 77, 10)[0], range(1, 14)));
    $check(($codes[200] ?? 0) === 10 && ($codes[429] ?? 0) === 4, 'the rate limit in APCu: ' . json_encode($codes));
}
array_map('unlink', glob("$dir/*") ?: []);
rmdir($dir);
echo "accounts test: old keys, kept rooms, guests' addresses, the beacon's chain" . (function_exists('apcu_enabled') && apcu_enabled() ? ', the rate limit in APCu' : '') . "\n";
