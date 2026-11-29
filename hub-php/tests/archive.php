<?php
// Mesh2Play — developed by Serot.Dev — MIT License
// Archives three old final receipts and checks what bin/archive.php promises: the ledger rows
// leave, the receipt ids stay (so nothing can be credited twice), the file holds them, is
// owner-only and reads back to the Merkle root it prints, and a second run has nothing to do.
// Usage: php hub-php/tests/archive.php <config.php>
declare(strict_types=1);
spl_autoload_register(static function (string $class): void {
    $prefix = 'Mesh2Play\\Hub\\';
    if (str_starts_with($class, $prefix)) {
        require __DIR__ . '/../src/' . substr($class, strlen($prefix)) . '.php';
    }
});
$config = $argv[1] ?? '';
$cfg = require $config;
$db = new \Mesh2Play\Hub\Db((string) $cfg['dsn'], $cfg['db_user'] ?? null, $cfg['db_pass'] ?? null);
$db->migrate();
$check = static function (bool $ok, string $what): void {
    if (!$ok) {
        fwrite(STDERR, "archive test: $what\n");
        exit(1);
    }
};
// What the archive log says now: put back at the end, so the hub this runs against (CI runs the
// conformance and path suites on it next) reports no archive of its own.
$before = [];
foreach (['ledger_archived_before', 'archives'] as $k) {
    $before[$k] = $db->one('SELECT v FROM m2p_kv WHERE k = ?', [$k])['v'] ?? null;
}
$tag = bin2hex(random_bytes(6));
$ids = [];
for ($i = 0; $i < 3; $i++) {
    $id = hash('sha256', "archive-test-$tag-$i");
    $ids[] = $id;
    $body = json_encode(['kind' => 'score', 'player' => "arch-$tag", 'data' => ['board' => "arch-$tag", 'score' => $i], 'sector' => 1, 'tick' => $i, 'checkpoint' => "c-$tag", 'value' => 1]);
    $db->run('INSERT INTO m2p_receipts (id, body, status, members, audits, created) VALUES (?, ?, ?, ?, 0, ?)', [$id, $body, 'final', '[]', 1000 + $i]);
    $db->run('INSERT INTO m2p_ledger (player, receipt, at) VALUES (?, ?, ?)', ["arch-$tag", $id, 1000 + $i]); // in 1970: older than any cutoff
}
$out = sys_get_temp_dir() . "/m2p-archive-test-$tag";
mkdir($out, 0700);
$run = static fn (): string => (string) shell_exec(sprintf('M2P_CONFIG=%s %s -d error_reporting=-1 %s --days=1 --out=%s 2>&1', escapeshellarg($config), escapeshellarg(PHP_BINARY), escapeshellarg(__DIR__ . '/../bin/archive.php'), escapeshellarg($out)));
$said = $run();
$check(preg_match('/Archived (\d+) receipts to (\S+)\nMerkle root ([0-9a-f]{64})/', $said, $m) === 1, "unexpected output: $said");
[, , $file, $root] = $m;
$check(!str_contains($said, 'Warning') && !str_contains($said, 'Deprecated'), "PHP warnings: $said");
$check((fileperms($file) & 0077) === 0, 'the archive file is readable by others');
foreach ($ids as $id) {
    $check(!$db->one('SELECT 1 FROM m2p_ledger WHERE receipt = ?', [$id]), 'a ledger row stayed');
    $check(($db->one('SELECT body FROM m2p_receipts WHERE id = ?', [$id])['body'] ?? '') === '{"archived":true}', 'a receipt id was not kept as archived');
}
// The file reads back to the printed root (the same leaves and nodes as MerkleTree in @mesh2play/trust).
$level = [];
foreach (gzfile($file) as $line) {
    $level[] = hash('sha256', "\x00" . \Mesh2Play\Hub\Canonical::encode(json_decode($line, false, 512, JSON_THROW_ON_ERROR)), true);
}
$check(count(array_filter(gzfile($file), static fn ($l) => str_contains($l, "arch-$tag"))) === 3, 'the file does not hold the three receipts');
while (count($level) > 1) {
    $next = [];
    for ($i = 0; $i < count($level); $i += 2) {
        $next[] = isset($level[$i + 1]) ? hash('sha256', "\x01" . $level[$i] . $level[$i + 1], true) : $level[$i];
    }
    $level = $next;
}
$check(bin2hex($level[0]) === $root, 'the file does not read back to the printed Merkle root');
$check(str_contains($run(), 'Nothing older than 1 days.'), 'a second run found something to archive');
foreach ($before as $k => $v) {
    if ($v === null) {
        $db->run('DELETE FROM m2p_kv WHERE k = ?', [$k]);
    } else {
        $db->upsert('m2p_kv', ['k' => $k, 'v' => $v], ['k']);
    }
}
array_map('unlink', glob("$out/*") ?: []);
rmdir($out);
echo "archive OK\n";
