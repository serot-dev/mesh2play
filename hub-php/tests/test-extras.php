<?php
// Mesh2Play — developed by Serot.Dev — MIT License

/**
 * Adds to a test hub's config.php what the gated conformance checks need (M2P_PHP_MONEY,
 * M2P_PHP_STAFF, M2P_PHP_LOWER, M2P_PHP_GUILD_CAP=3, M2P_PHP_COMMITTEE=1000, M2P_PHP_GUESTS=4, M2P_PHP_ROOMCAP=1, M2P_PHP_ROOMS=1): the same options as the Node test hub.
 * Usage: php hub-php/tests/test-extras.php /path/to/config.php
 */

declare(strict_types=1);

if (!isset($argv[1])) {
    fwrite(STDERR, "usage: php test-extras.php config.php\n");
    exit(1);
}
$f = $argv[1];
$src = (string) file_get_contents($f);
if (str_contains($src, 'test-extras')) {
    exit(0); // already added
}
$extras = <<<'PHP'
// test-extras (hub-php/tests/test-extras.php)
$c['currencies'] = ['crystals' => ['earnable' => false, 'tradeable' => false]];
$c['exchange'] = [['from' => 'silver', 'to' => 'gold', 'give' => 100, 'get' => 1], ['from' => 'gold', 'to' => 'silver', 'give' => 1, 'get' => 100]];
$c['markets'] = ['global' => [], 'desert' => ['currencies' => ['sand'], 'feeBp' => 1000, 'auctions' => false], 'fast' => ['bidStepBp' => 1000, 'auctionMaxMs' => 60000, 'noteMax' => 0]];
$c['economy_policy'] = static fn (array $e) => (str_starts_with((string) ($e['kind'] ?? ''), 'cursed') || array_filter($e['kinds'] ?? [], fn ($k) => str_starts_with($k, 'cursed'))) ? 'cursed_item' : null;
$c['staff_roles'] = ['admin' => ['*'], 'gm' => ['grant', 'resolve', 'undo', 'judge', 'kick', 'announce', 'maintenance', 'flags', 'rooms', 'accounts'], 'moderator' => ['ban', 'judge', 'mute', 'kick', 'flags', 'rooms'], 'lead' => ['roles', 'mute', 'kick']];
$c['lower_is_better'] = ['laps.*'];
$c['sum_boards'] = ['kills.*'];
$c['guild_max_members'] = 3;
$c['committee_value_per_hour'] = 1000;
$c['witnessed_value_per_hour'] = 5000;
// (The key of the secret 'a5' repeated 32 times.)
$c['edges'] = [['url' => 'wss://edge.test/eu', 'key' => '29e5833a915a6429a4e3a7948475c338ef436eb82be89c92f059704403db9d55', 'region' => 'eu']];
$c['committee_boards'] = ['race.*'];
$c['committee_spaces'] = ['sleep'];
// (Its signing keys: `packages/hub/test/stripe-mock.mjs`.)
$c['google_client_id'] = 'test-client.apps.googleusercontent.test';
$c['google_jwks'] = 'http://127.0.0.1:8799/google/certs';
// (Short, so that the conformance sees a value lapse.)
$c['committee_keep_days'] = 15 / 86400;
$c['guests'] = ['ttl_days' => 7, 'per_ip_per_hour' => 4, 'max' => 100000];
$c['room_limits'] = ['cap-' => 2];
$c['room_types'] = ['duel' => ['max' => 2, 'spectators' => 1, 'visibility' => ['public', 'private', 'friends', 'guild', 'invite'], 'hold_seconds' => 10], 'trio' => ['max' => 3, 'reserved' => 1, 'visibility' => ['private']], 'hall' => ['max' => 20, 'visibility' => ['guild', 'invite'], 'persistent' => true, 'guests' => false]];
return $c;
PHP;
$src = preg_replace('/\breturn\s+(?=array\s*\(|\[)/', '$c = ', $src, 1, $n);
if ($n !== 1) {
    fwrite(STDERR, "$f: expected one 'return array(...)'\n");
    exit(1);
}
file_put_contents($f, rtrim($src) . "\n" . $extras . "\n");
