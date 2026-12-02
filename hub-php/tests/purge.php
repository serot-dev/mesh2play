<?php
// Mesh2Play — developed by Serot.Dev — MIT License
// The economy's clean-up keeps what is recent and drops what closed more than 30 days ago, on
// every database. On SQLite it once dropped every closed listing, even one sold a second before:
// the cutoff, sent as text, was compared with an expression instead of a column.
// Usage: php hub-php/tests/purge.php <config.php>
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
$check = static function (bool $ok, string $what): void {
    if (!$ok) {
        fwrite(STDERR, "purge test: $what\n");
        exit(1);
    }
};
$now = 2_000_000_000_000;
$day = 86400000;
$eco = new \Mesh2Play\Hub\Economy($db, $cfg, fn () => $now, fn () => bin2hex(random_bytes(16)), fn () => null);
$tag = bin2hex(random_bytes(6));
// [id, status, created, ends]: which should stay
$rows = [
    ["sold-now-$tag", 'sold', $now - 1000, 0, true],          // sold a second ago
    ["sold-old-$tag", 'sold', $now - 31 * $day, 0, false],    // sold 31 days ago
    ["auction-recent-$tag", 'sold', $now - 40 * $day, $now - $day, true], // listed long ago, ended yesterday
    ["auction-old-$tag", 'expired', $now - 40 * $day, $now - 31 * $day, false],
    ["open-old-$tag", 'open', $now - 90 * $day, 0, true],     // open listings are never dropped
];
foreach ($rows as [$id, $status, $created, $ends]) {
    $db->run("INSERT INTO m2p_listings (id, seller, uid, kind, currency, price, status, buyer, created, market, note, ends, bid, bidder, buyout) VALUES (?, 'purge-test', ?, 'ring.gold', 'gold', 10, ?, NULL, ?, 'global', '', ?, 0, NULL, 0)", [$id, "u-$id", $status, $created, $ends]);
}
$eco->purgeClosed();
foreach ($rows as [$id, , , , $stays]) {
    $there = $db->one('SELECT id FROM m2p_listings WHERE id = ?', [$id]) !== null;
    $check($there === $stays, "$id should " . ($stays ? 'stay' : 'be dropped'));
}
$db->run("DELETE FROM m2p_listings WHERE seller = 'purge-test'"); // leave the hub as it was for the next suites
echo "purge test: recent closed listings kept, old ones dropped\n";
