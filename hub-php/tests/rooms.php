<?php
// Mesh2Play — developed by Serot.Dev — MIT License
// Rooms over time, on every database (the conformance suite cannot wait minutes): a player who stops
// renewing shows as away, keeps its seat for hold_seconds and then frees it for the first one
// waiting; a waiting place lapses 20 s after its last ask; the owner's seat lapsing hands the room
// over; an expired link answers `expired`; guests stay out of rooms whose type does not allow them.
// Usage: php hub-php/tests/rooms.php <config.php>
declare(strict_types=1);
spl_autoload_register(static function (string $class): void {
    $prefix = 'Mesh2Play\\Hub\\';
    if (str_starts_with($class, $prefix)) {
        require __DIR__ . '/../src/' . substr($class, strlen($prefix)) . '.php';
    }
});
use Mesh2Play\Hub\Canonical;

$cfg = require $argv[1] ?? '';
$db = new \Mesh2Play\Hub\Db((string) $cfg['dsn'], $cfg['db_user'] ?? null, $cfg['db_pass'] ?? null);
$db->migrate();
$types = [
    'duel' => ['max' => 2, 'spectators' => 1, 'visibility' => ['public', 'private', 'friends', 'guild', 'invite'], 'hold_seconds' => 10],
    'trio' => ['max' => 3, 'reserved' => 1, 'visibility' => ['private']],
    'hall' => ['max' => 20, 'visibility' => ['guild', 'invite'], 'persistent' => true, 'guests' => false],
];
$app = new \Mesh2Play\Hub\App($db, ['room_types' => $types, 'guests' => ['ttl_days' => 7, 'per_ip_per_hour' => 100, 'max' => 100000], 'rate_per_minute' => 100000] + $cfg);
$check = static function (bool $ok, string $what): void {
    if (!$ok) {
        fwrite(STDERR, "rooms test: $what\n");
        exit(1);
    }
};
$ip = '198.51.100.' . random_int(1, 254);
$call = static function (string $method, string $path, ?array $body, string $token) use ($app, $ip): array {
    [$status, , $raw] = $app->handle($method, '/v1' . $path, ['content-type' => 'application/json', 'authorization' => "Bearer $token"], $body === null ? '' : json_encode($body), $ip);
    return [$status, json_decode((string) $raw, true)];
};
/** A signed-in player with a key: [token, account, key]. */
$player = static function (bool $guest = false) use ($app, $ip, $db): array {
    $body = $guest ? [] : ['email' => 'room' . bin2hex(random_bytes(6)) . '@test.dev', 'password' => 'a-good-password'];
    [$s, , $raw] = $app->handle('POST', $guest ? '/v1/auth/guest' : '/v1/auth/register', ['content-type' => 'application/json'], json_encode((object) $body), $ip);
    $r = json_decode((string) $raw, true);
    if ($s !== 200) {
        fwrite(STDERR, "rooms test: could not make a player ($s)\n");
        exit(1);
    }
    $key = bin2hex(random_bytes(32));
    $db->run('INSERT INTO m2p_keys (pk, account, added) VALUES (?, ?, ?)', [$key, $r['account']['id'], 0]);
    return [$r['token'], $r['account']['id'], $key];
};
$ago = static fn (string $table, string $room, string $account, int $ms) => $db->run("UPDATE $table SET seen = seen - ? WHERE room = ? AND account = ?", [$ms, $room, $account]);

[$ta, $a, $ka] = $player();
[$tb, $b, $kb] = $player();
[$tc, $c, $kc] = $player();
[$td, $d, $kd] = $player();

// Seats are signed with the hub's key, the same as the Node hub's for the same secret.
[$s, $made] = $call('POST', '/rooms', ['type' => 'duel', 'peer' => $ka], $ta);
$check($s === 200, "create: $s");
$room = $made['room'];
[, $key] = $call('GET', '/key', null, $ta);
$seat = $made['seat'];
$sig = $seat['sig'];
unset($seat['sig']);
$check(Canonical::verify($key['key'], (object) $seat, $sig), 'the seat verifies with GET /v1/key');

// b drops: away after 30 s… but duel keeps seats 10 s: the first one waiting gets b's place after that.
[$s, $j] = $call('POST', '/rooms/join', ['code' => $room['code'], 'peer' => $kb], $tb);
$check($s === 200 && isset($j['seat']), 'b in');
[, $w] = $call('POST', '/rooms/join', ['code' => $room['code'], 'peer' => $kc], $tc);
$check(($w['waiting']['position'] ?? 0) === 1, 'c waits');
$ago('m2p_room_members', $room['id'], $b, 9000);
[, $w] = $call('POST', '/rooms/join', ['code' => $room['code'], 'peer' => $kc], $tc);
$check(isset($w['waiting']), 'b still has its seat at 9 s');
$ago('m2p_room_members', $room['id'], $b, 2000);
[, $j] = $call('POST', '/rooms/join', ['code' => $room['code'], 'peer' => $kc], $tc);
$check(isset($j['seat']), 'c takes b\'s place after 10 s');
[$s] = $call('POST', "/rooms/{$room['id']}/seat", ['peer' => $kb], $tb);
$check($s === 404, "b's seat lapsed: $s");

// A waiting place lapses 20 s after its last ask.
[, $w] = $call('POST', '/rooms/join', ['code' => $room['code'], 'peer' => $kd], $td);
$check(($w['waiting']['position'] ?? 0) === 1, 'd waits');
$ago('m2p_room_waiting', $room['id'], $d, 21000);
[, $v] = $call('GET', "/rooms/{$room['id']}", null, $ta);
$check($v['room']['waiting'] === 0, 'the waiting place lapsed');

// The owner's seat lapsing hands the room to the player there longest.
$ago('m2p_room_members', $room['id'], $a, 11000);
[, $v] = $call('GET', "/rooms/{$room['id']}", null, $tc);
$check($v['room']['owner'] === $c && count($v['room']['members']) === 1, 'c owns the room');

// Away: a member that has not renewed for 30 s is shown away, its seat kept (trio keeps 60 s).
[, $t3] = $call('POST', '/rooms', ['type' => 'trio', 'peer' => $ka], $ta);
$call('POST', '/rooms/join', ['code' => $t3['room']['code'], 'peer' => $kb], $tb);
$ago('m2p_room_members', $t3['room']['id'], $b, 31000);
[, $v] = $call('GET', "/rooms/{$t3['room']['id']}", null, $ta);
$away = array_column($v['room']['members'], 'away', 'account');
$check($away[$b] === true && $away[$a] === false, 'b shown away, still in');

// An expired link answers `expired` (a day later, not_found).
[, $l] = $call('POST', "/rooms/{$t3['room']['id']}/link", ['expiresIn' => 60], $ta);
$db->run('UPDATE m2p_room_links SET expires = expires - 61000 WHERE id = ?', [$l['link']]);
[$s, $e] = $call('POST', '/rooms/join', ['link' => $l['link'], 'peer' => $kd], $td);
$check($s === 410 && $e['error'] === 'expired', "expired link: $s");

// Guests stay out of halls (guests: false), and a persistent hall stays when empty.
[$tg, , $kg] = $player(true);
[$s, $e] = $call('POST', '/rooms', ['type' => 'hall', 'visibility' => 'invite', 'peer' => $kg], $tg);
$check($s === 403 && $e['error'] === 'guest', "guest hall: $s");
[, $hall] = $call('POST', '/rooms', ['type' => 'hall', 'visibility' => 'invite', 'peer' => $kd], $td);
$ago('m2p_room_members', $hall['room']['id'], $d, 61000);
[$s, $v] = $call('GET', "/rooms/{$hall['room']['id']}", null, $td);
$check($s === 403, "a lapsed member of a kept hall is no longer in it: $s");
[$s] = $call('POST', '/rooms/join', ['code' => $hall['room']['code'], 'peer' => $kd], $td);
$check($s === 200, "the hall was kept, its owner may come back: $s");

echo "rooms test: ok\n";
