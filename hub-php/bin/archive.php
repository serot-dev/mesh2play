<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

/**
 * Moves final receipts older than N days out of the database into a
 * compressed NDJSON file, with a Merkle root (same as `MerkleTree` in
 * @mesh2play/trust) so any row can be proven later. Holdings are not touched:
 * they were applied when the receipts became final. The receipt ids stay
 * (body replaced), so an archived receipt can never be credited again.
 *
 *   php bin/archive.php --days=180 [--out=/safe/backup/dir]
 *
 * Run it from cron (e.g. monthly). It writes the file first and only then
 * changes the database, so an interrupted run loses nothing.
 */

use Mesh2Play\Hub\Canonical;
use Mesh2Play\Hub\Db;

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
spl_autoload_register(static function (string $class): void {
    $prefix = 'Mesh2Play\\Hub\\';
    if (str_starts_with($class, $prefix)) {
        require __DIR__ . '/../src/' . substr($class, strlen($prefix)) . '.php';
    }
});
/** Stops before the database is touched, removing the unfinished file. */
function fail(string $msg, ?string $file = null): never
{
    if ($file !== null && is_file($file)) {
        @unlink($file);
    }
    fwrite(STDERR, "$msg\n");
    exit(1);
}

$opts = getopt('', ['days:', 'out:']);
$days = (int) ($opts['days'] ?? 0);
if ($days < 1) {
    fwrite(STDERR, "Usage: php bin/archive.php --days=180 [--out=/backup/dir]\n");
    exit(1);
}
$cfg = require (getenv('M2P_CONFIG') ?: __DIR__ . '/../config.php');
$db = new Db($cfg['dsn'], $cfg['db_user'] ?? null, $cfg['db_pass'] ?? null);
$outDir = rtrim((string) ($opts['out'] ?? $cfg['data_dir'] ?? sys_get_temp_dir()), '/');
$cutoff = (int) floor(microtime(true) * 1000) - $days * 86400000;

// Pass 1: stream rows to the file and keep only their leaf hashes in memory.
$file = sprintf('%s/m2p-ledger-%s.ndjson.gz', $outDir, gmdate('Ymd-His'));
$gz = gzopen($file, 'wb6') ?: throw new RuntimeException("cannot write $file");
@chmod($file, 0600); // every receipt and player id of the period: owner-only, like the database
$leaves = [];
$after = 0;
$maxSeq = 0;
do {
    $rows = $db->all('SELECT l.seq, l.player, l.receipt, l.at, r.body FROM m2p_ledger l JOIN m2p_receipts r ON r.id = l.receipt WHERE l.seq > ? AND l.at < ? ORDER BY l.seq LIMIT 5000', [$after, $cutoff]);
    foreach ($rows as $r) {
        $row = (object) ['seq' => (int) $r['seq'], 'id' => $r['receipt'], 'player' => $r['player'], 'at' => (int) $r['at'], 'receipt' => json_decode($r['body'], false)];
        $line = json_encode($row, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR) . "\n";
        if (gzwrite($gz, $line) !== strlen($line)) {
            fail("cannot write $file (disk full?): nothing was changed in the database", $file);
        }
        $leaves[] = hash('sha256', "\x00" . Canonical::encode($row), true);
        $after = $maxSeq = (int) $r['seq'];
    }
} while (count($rows) === 5000);
if (!gzclose($gz)) {
    fail("cannot finish $file (disk full?): nothing was changed in the database", $file);
}
if (!$leaves) {
    unlink($file);
    echo "Nothing older than $days days.\n";
    exit(0);
}
$level = $leaves;
while (count($level) > 1) {
    $next = [];
    for ($i = 0; $i < count($level); $i += 2) {
        $next[] = isset($level[$i + 1]) ? hash('sha256', "\x01" . $level[$i] . $level[$i + 1], true) : $level[$i];
    }
    $level = $next;
}
$root = bin2hex($level[0]);

// Read the file back before touching the database: a short or damaged file (a full disk, a
// failing card on a Raspberry Pi) must never cost the rows it should hold.
$check = [];
$in = gzopen($file, 'rb') ?: fail("cannot read back $file: nothing was changed in the database", $file);
while (($l = gzgets($in)) !== false) {
    $check[] = hash('sha256', "\x00" . Canonical::encode(json_decode($l, false, 512, JSON_THROW_ON_ERROR)), true);
}
gzclose($in);
if ($check !== $leaves) {
    fail("$file does not read back as written: nothing was changed in the database", $file);
}
unset($check);

// Pass 2: only now change the database, in small transactions.
$after = 0;
do {
    $ids = $db->all('SELECT seq, receipt FROM m2p_ledger WHERE seq > ? AND seq <= ? AND at < ? ORDER BY seq LIMIT 1000', [$after, $maxSeq, $cutoff]);
    if (!$ids) {
        break;
    }
    $db->tx(static function () use ($db, $ids) {
        foreach ($ids as $r) {
            $db->run('UPDATE m2p_receipts SET body = ? WHERE id = ?', ['{"archived":true}', $r['receipt']]);
            $db->run('DELETE FROM m2p_ledger WHERE seq = ?', [(int) $r['seq']]);
            $db->run('DELETE FROM m2p_undo WHERE receipt = ?', [$r['receipt']]);
            $db->run('DELETE FROM m2p_used WHERE receipt = ?', [$r['receipt']]);
        }
    });
    $after = (int) end($ids)['seq'];
} while (true);

$log = json_decode((string) ($db->one("SELECT v FROM m2p_kv WHERE k = 'archives'")['v'] ?? '[]'), true) ?: [];
$log[] = ['file' => basename($file), 'root' => $root, 'count' => count($leaves), 'archivedBefore' => $maxSeq + 1, 'at' => time()];
$db->upsert('m2p_kv', ['k' => 'archives', 'v' => json_encode($log)], ['k']);
$db->upsert('m2p_kv', ['k' => 'ledger_archived_before', 'v' => (string) ($maxSeq + 1)], ['k']);
printf("Archived %d receipts to %s\nMerkle root %s\n", count($leaves), $file, $root);
