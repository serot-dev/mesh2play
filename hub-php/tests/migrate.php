<?php
// Mesh2Play — developed by Serot.Dev — MIT License
// Upgrades from an older install: drops a table, an index and columns added in later
// schema versions, runs migrate() twice and checks they are back.
// Usage: php hub-php/tests/migrate.php <config.php>
declare(strict_types=1);
require __DIR__ . '/../src/autoload.php';
$cfg = require $argv[1];
$db = new \Mesh2Play\Hub\Db((string) $cfg['dsn'], $cfg['db_user'] ?? null, $cfg['db_pass'] ?? null);
$db->migrate();
$db->pdo->exec('DROP TABLE m2p_seats');
$db->pdo->exec('DROP TABLE m2p_edges');
// Before schema 35: a table that is gone, and who is in a room through an edge hub.
$db->pdo->exec('CREATE TABLE m2p_revocations (account VARCHAR(36) PRIMARY KEY, at BIGINT NOT NULL)');
try {
    $db->pdo->exec(str_starts_with((string) $cfg['dsn'], 'mysql') ? 'DROP INDEX m2p_presence_room ON m2p_presence' : 'DROP INDEX m2p_presence_room');
} catch (\PDOException) {
}
// A column added in a later version (an install from before auctions): re-added by migrate().
$db->pdo->exec('ALTER TABLE m2p_listings DROP COLUMN buyout');
// (SQLite drops no column that has an index.)
$db->pdo->exec(str_starts_with((string) $cfg['dsn'], 'mysql') ? 'DROP INDEX m2p_accounts_muted ON m2p_accounts' : 'DROP INDEX m2p_accounts_muted');
$db->pdo->exec('ALTER TABLE m2p_accounts DROP COLUMN muted_until');
// Before schema 37: a ticket that did not say its least players leaves the queue (its player queues again).
$db->pdo->exec('ALTER TABLE m2p_tickets DROP COLUMN min_size');
$db->upsert('m2p_tickets', ['account' => 'migrate-queued', 'ticket' => 'migrate-queued', 'queue' => 'migrate', 'size' => 2, 'skill' => 0, 'joined' => 1, 'seen' => 1], ['account']);
// Before schema 30: what a report took with no proof, and the empty row of an erased account (a banned one stays).
$db->upsert('m2p_reputation', ['node' => str_repeat('e', 64), 'score' => -13], ['node']);
$db->upsert('m2p_reports', ['reporter' => 'migrate-test', 'node' => str_repeat('e', 64), 'value' => -20], ['reporter', 'node']);
foreach (['migrate-erased' => null, 'migrate-banned' => 'm@test.dev'] as $id => $email) {
    $db->upsert('m2p_accounts', ['id' => $id, 'email' => $email, 'banned' => 1, 'created' => 1], ['id']);
}
// Before schema 33: a score of each of a player's two devices.
foreach (['a' => 70, 'b' => 90] as $d => $n) {
    $db->upsert('m2p_keys', ['pk' => str_repeat($d, 64), 'account' => 'migrate-devices'], ['pk']);
    foreach (['migrate.time', 'migrate.most'] as $board) {
        $db->upsert('m2p_boards', ['board' => $board, 'player' => str_repeat($d, 64), 'score' => $n], ['board', 'player']);
    }
}
// Before schema 34: receipts nobody took, and one the staff turned down (ids of 64, as they are: PostgreSQL fills up a shorter one).
[$junk, $staff] = [str_repeat('c', 64), str_repeat('d', 64)];
foreach ([$junk, $staff] as $id) {
    $db->upsert('m2p_receipts', ['id' => $id, 'body' => '{}', 'status' => 'rejected', 'members' => '[]', 'audits' => 0, 'created' => 1], ['id']);
}
$db->run("INSERT INTO m2p_staff_log (at, actor, action, target, detail) VALUES (1, 'migrate', 'resolve', ?, 'rejected')", [$staff]);
$db->migrate(['migrate.time']);
$db->migrate(['migrate.time']); // idempotent
if ($db->one("SELECT 1 FROM m2p_tickets WHERE account = 'migrate-queued'")) {
    fwrite(STDERR, "migrate: a ticket from before `min`\n");
    exit(1);
}
if (array_column($db->all('SELECT id FROM m2p_receipts WHERE id IN (?, ?)', [$junk, $staff]), 'id') !== [$staff]) {
    fwrite(STDERR, "migrate: rejected receipts\n");
    exit(1);
}
$db->run('DELETE FROM m2p_receipts WHERE id = ?', [$staff]);
$db->run('DELETE FROM m2p_staff_log WHERE target = ?', [$staff]);
$boards = array_map(static fn ($r) => "{$r['board']} {$r['player']} {$r['score']}", $db->all("SELECT board, player, score FROM m2p_boards WHERE board LIKE 'migrate.%' ORDER BY board"));
if ($boards !== ['migrate.most migrate-devices 90', 'migrate.time migrate-devices 70']) {
    fwrite(STDERR, 'migrate: boards ' . implode(', ', $boards) . "\n");
    exit(1);
}
$db->run("DELETE FROM m2p_boards WHERE board LIKE 'migrate.%'");
$db->run("DELETE FROM m2p_keys WHERE account = 'migrate-devices'");
$score = (int) $db->one('SELECT score FROM m2p_reputation WHERE node = ?', [str_repeat('e', 64)])['score'];
$left = array_column($db->all("SELECT id FROM m2p_accounts WHERE id LIKE 'migrate-%'"), 'id');
if ($score !== 7 || $left !== ['migrate-banned']) {
    fwrite(STDERR, "migrate: reputation $score, accounts " . implode(', ', $left) . "\n");
    exit(1);
}
$db->run('DELETE FROM m2p_reputation WHERE node = ?', [str_repeat('e', 64)]);
$db->run("DELETE FROM m2p_accounts WHERE id = 'migrate-banned'");
$db->pdo->query('SELECT buyout FROM m2p_listings WHERE 1 = 0');
$db->pdo->query('SELECT muted_until FROM m2p_accounts WHERE 1 = 0');
$db->pdo->query('SELECT edge FROM m2p_presence WHERE 1 = 0');
$db->pdo->query('SELECT run FROM m2p_edges WHERE 1 = 0');
$db->run("INSERT INTO m2p_seats (account, peer, tab, expires) VALUES ('migrate-test', 'x', 'x', 1)");
$db->run("DELETE FROM m2p_seats WHERE account = 'migrate-test'");
try {
    $db->pdo->query('SELECT 1 FROM m2p_revocations WHERE 1 = 0');
    fwrite(STDERR, "migrate: m2p_revocations is still there\n");
    exit(1);
} catch (\PDOException) {
}
echo "migrate OK\n";
