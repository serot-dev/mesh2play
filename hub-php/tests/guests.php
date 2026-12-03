<?php
// Mesh2Play — developed by Serot.Dev — MIT License
// Guests away for longer than `ttl_days` are deleted, on every database: their session ends and
// their pilot name is free again, even when nobody signs in with the old guest to notice. A guest
// who upgraded is a full account and is never deleted for being away.
// Usage: php hub-php/tests/guests.php <config.php>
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
$app = new \Mesh2Play\Hub\App($db, ['guests' => ['ttl_days' => 7, 'per_ip_per_hour' => 100, 'max' => 100000], 'rate_per_minute' => 100000] + $cfg);
$check = static function (bool $ok, string $what): void {
    if (!$ok) {
        fwrite(STDERR, "guests test: $what\n");
        exit(1);
    }
};
$ip = '203.0.113.' . random_int(1, 254);
$call = static function (string $method, string $path, ?array $body = null, string $token = '') use ($app, $ip): array {
    [$status, , $raw] = $app->handle($method, '/v1' . $path, ['content-type' => 'application/json'] + ($token ? ['authorization' => "Bearer $token"] : []), $body === null ? '' : json_encode($body), $ip);
    return [$status, json_decode((string) $raw, true)];
};
$guest = static function () use ($call): array {
    [$s, $r] = $call('POST', '/auth/guest', []);
    if ($s !== 200) {
        fwrite(STDERR, "guests test: could not make a guest ($s)\n");
        exit(1);
    }
    return [$r['token'], $r['account']['id']];
};
$day = 86400000;
$name = 'Gst' . bin2hex(random_bytes(4));

// A guest away for eight days: its session ends, its account is gone.
[$away, $awayId] = $guest();
$check($call('POST', '/characters', ['name' => $name], $away)[0] === 200, 'the guest makes a character');
[$other] = $guest();
$check(($call('POST', '/characters', ['name' => $name], $other)[1]['error'] ?? '') === 'name_taken', 'the name is taken while the guest is around');
$db->run('UPDATE m2p_accounts SET seen = ? WHERE id = ?', [(int) floor(microtime(true) * 1000) - 8 * $day, $awayId]);
$db->run("DELETE FROM m2p_kv WHERE k = 'guests_swept'"); // the sweep runs at most once a minute
// Nobody signs in as the old guest: making a character sweeps it, and the name is free.
$check($call('POST', '/characters', ['name' => $name], $other)[0] === 200, 'the name is free once the guest is gone');
$check($db->one('SELECT id FROM m2p_accounts WHERE id = ?', [$awayId]) === null, 'the guest row is deleted');
$check($call('GET', '/me', null, $away)[0] === 401, 'its old session ends');

// A guest seen six days ago stays (the honest case), and a session check renews `seen`.
[$back, $backId] = $guest();
$db->run('UPDATE m2p_accounts SET seen = ? WHERE id = ?', [(int) floor(microtime(true) * 1000) - 6 * $day, $backId]);
$check($call('GET', '/me', null, $back)[0] === 200, 'a guest back within ttl_days keeps playing');
$check((int) $db->one('SELECT seen FROM m2p_accounts WHERE id = ?', [$backId])['seen'] > (int) floor(microtime(true) * 1000) - $day, 'and is seen now');

// An upgraded guest is a full account: never deleted for being away.
[$kept, $keptId] = $guest();
$email = 'kept' . bin2hex(random_bytes(4)) . '@test.dev';
$check($call('POST', '/auth/upgrade', ['email' => $email, 'password' => 'a-good-password'], $kept)[0] === 200, 'the guest upgrades');
$db->run('UPDATE m2p_accounts SET seen = 1 WHERE id = ?', [$keptId]);
$db->run("DELETE FROM m2p_kv WHERE k = 'guests_swept'");
$call('POST', '/characters', ['name' => 'Sweep' . bin2hex(random_bytes(4))], $other);
$check($db->one('SELECT id FROM m2p_accounts WHERE id = ?', [$keptId]) !== null, 'an upgraded guest is never swept');
echo "guests test: away guests deleted and their names freed, returning and upgraded ones kept\n";
