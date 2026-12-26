<?php
// Mesh2Play — developed by Serot.Dev — MIT License
// Requests that change one row at the same time wait for each other: none fails. MariaDB 11.6 and later
// abort a transaction when a row it read has changed since (error 1020), and with several players on one
// row the hub ran out of tries now and then: a 500.
// Usage: php hub-php/tests/contention.php <config.php>
declare(strict_types=1);
spl_autoload_register(static function (string $class): void {
    $prefix = 'Mesh2Play\\Hub\\';
    if (str_starts_with($class, $prefix)) {
        require __DIR__ . '/../src/' . substr($class, strlen($prefix)) . '.php';
    }
});
$cfg = require $argv[1] ?? '';
$open = static fn () => new \Mesh2Play\Hub\Db((string) $cfg['dsn'], $cfg['db_user'] ?? null, $cfg['db_pass'] ?? null);
$db = $open();
$db->migrate();
$check = static function (bool $ok, string $what): void {
    if (!$ok) {
        fwrite(STDERR, "contention test: $what\n");
        exit(1);
    }
};

// What the database aborts is run again, many times if need be.
$aborted = static function (string $state): \PDOException {
    $e = new \PDOException('aborted by the database');
    $e->errorInfo = [$state, 0, 'aborted by the database'];
    return $e;
};
$runs = 0;
$got = $db->tx(function () use (&$runs, $aborted) {
    if (++$runs < 10) {
        throw $aborted('40001');
    }
    return 'done';
});
$check($got === 'done' && $runs === 10, "a transaction aborted nine times ran $runs times");
// Any other error is not: once, and it is that error that comes out.
$runs = 0;
$state = null;
try {
    $db->tx(function () use (&$runs, $aborted) {
        $runs++;
        throw $aborted('42000');
    });
} catch (\PDOException $e) {
    $state = $e->errorInfo[0];
}
$check($runs === 1 && $state === '42000', "another error: ran $runs times, came out as " . var_export($state, true));

// A row that somebody else changes after this transaction began to read is read as it is now, the first
// time. (SQLite lets in one writer at a time.)
if (!str_starts_with((string) $cfg['dsn'], 'sqlite:')) {
    $other = $open();
    $who = 'contention-' . bin2hex(random_bytes(6));
    $db->run('INSERT INTO m2p_balances (account, name, amount) VALUES (?, ?, ?)', [$who, 'gold', 100]);
    $runs = 0;
    $db->tx(function () use ($db, $other, $who, &$runs) {
        $runs++;
        $db->one('SELECT amount FROM m2p_balances WHERE account = ? AND name = ?', [$who, 'gold']);
        if ($runs === 1) {
            $other->tx(fn () => $other->debit($who, 'gold', 30));
        }
        $db->one('SELECT amount FROM m2p_balances WHERE account = ? AND name = ?' . $db->forUpdate(), [$who, 'gold']);
        $db->debit($who, 'gold', 30);
    });
    $left = (int) $db->one('SELECT amount FROM m2p_balances WHERE account = ? AND name = ?', [$who, 'gold'])['amount'];
    $db->run('DELETE FROM m2p_balances WHERE account = ?', [$who]);
    $check($runs === 1 && $left === 40, "a row changed meanwhile: ran $runs times, $left left of 100 after taking 30 twice");
}
echo "contention: what the database aborts is run again, and a row changed meanwhile is read as it is now\n";
