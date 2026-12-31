<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub;

use PDO;

/** Thin PDO wrapper: MySQL/MariaDB, PostgreSQL or SQLite, prepared statements only. */
final class Db
{
    /** Bump when tables or indexes change (triggers an automatic migration). */
    public const SCHEMA = 37; // 37: the least players and the longest wait of a matchmaking ticket; 36: when each edge hub last asked, and indexes for the staff's list of accounts; 35: through which edge hub a player is in a room, and no list of void edge tickets; 34: a rejected receipt leaves nothing; 33: a player's scores are one, whichever of its devices it played on, and it is in a room once; 32: what players sign for others an hour, apart from what they are given; 31: publications and the gifts claimed; 30: reports, verdicts and appeals (what reports took from reputation is given back); 29: what is on hold, what is owed and what each receipt changed (undo); 28: when each shared value was written, and the gifts given; 27: what players vouch for an hour (committee receipts); 26: rooms with seats; 25: presence notes (`info`) for the staff's who-is-online view; 24: PostgreSQL text columns compare byte by byte (COLLATE "C"); 21: the SQLite file made owner-only on upgrade; 22: its -wal and -shm files too; 23: expiry indexes for signals and presence

    public readonly PDO $pdo;
    public readonly string $driver;
    private bool $sqliteTx = false;

    public function __construct(string $dsn, ?string $user = null, ?string $pass = null)
    {
        $this->pdo = new PDO($dsn, $user, $pass, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
        ] + (str_starts_with($dsn, 'mysql:') ? [
            // MySQL reports *matched* rows, like PostgreSQL and SQLite: conditional
            // UPDATEs ("… WHERE amount >= ?") are how every economy operation stays atomic.
            self::mysqlAttr('FOUND_ROWS') => true,
            // Each statement sees what is there now, as on PostgreSQL. With MySQL's own level, MariaDB
            // 11.6+ aborts every transaction that waited for a row somebody else has just changed
            // (error 1020), and requests on one busy row could run out of tries.
            self::mysqlAttr('INIT_COMMAND') => 'SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED',
        ] : []));
        $this->driver = (string) $this->pdo->getAttribute(PDO::ATTR_DRIVER_NAME);
        if ($this->driver === 'sqlite') {
            $this->pdo->exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;');
        }
    }

    /** @param array<int|string, mixed> $args */
    public function run(string $sql, array $args = []): \PDOStatement
    {
        $st = $this->pdo->prepare($sql);
        $st->execute($args);
        return $st;
    }

    /** @return array<string, mixed>|null */
    public function one(string $sql, array $args = []): ?array
    {
        $r = $this->run($sql, $args)->fetch();
        return $r === false ? null : $r;
    }

    /** @return list<array<string, mixed>> */
    public function all(string $sql, array $args = []): array
    {
        return $this->run($sql, $args)->fetchAll();
    }

    /** Largest balance: 2^53 − 1, so JavaScript clients read every value exactly. */
    public const MAX_BALANCE = 9007199254740991;

    /** Adds to a balance (creating the row). Use only with positive deltas; debits go through debit(). */
    public function credit(string $account, string $name, int $amount): void
    {
        if ($amount === 0) {
            return;
        }
        $cur = (int) ($this->one('SELECT amount FROM m2p_balances WHERE account = ? AND name = ?', [$account, $name])['amount'] ?? 0);
        if ($cur + $amount > self::MAX_BALANCE) {
            throw new Retry('balance limit'); // re-checked on fresh data; never lose precision
        }
        $sql = $this->driver === 'mysql'
            ? 'INSERT INTO m2p_balances (account, name, amount) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE amount = amount + VALUES(amount)'
            : 'INSERT INTO m2p_balances (account, name, amount) VALUES (?, ?, ?) ON CONFLICT (account, name) DO UPDATE SET amount = m2p_balances.amount + excluded.amount';
        $this->run($sql, [$account, $name, $amount]);
    }

    /** Atomically subtracts if (and only if) the balance is enough. */
    public function debit(string $account, string $name, int $amount): bool
    {
        if ($amount === 0) {
            return true;
        }
        return $this->run('UPDATE m2p_balances SET amount = amount - ? WHERE account = ? AND name = ? AND amount >= ?', [$amount, $account, $name, $amount])->rowCount() === 1;
    }

    /** As `debit`, of what is not on hold (m2p_holds): to give it to another player. */
    public function debitFree(string $account, string $name, int $amount, int $now): bool
    {
        if ($amount === 0) {
            return true;
        }
        return $this->run(
            'UPDATE m2p_balances SET amount = amount - ? WHERE account = ? AND name = ? AND amount >= ? + COALESCE((SELECT SUM(h.amount) FROM m2p_holds h WHERE h.account = ? AND h.name = ? AND h.until_ms > ?), 0)',
            [$amount, $account, $name, $amount, $account, $name, $now],
        )->rowCount() === 1;
    }

    /** ` FOR UPDATE` where the database has it: what is read is what is there now, and stays so until the end of the transaction. */
    public function forUpdate(): string
    {
        return $this->driver === 'sqlite' ? '' : ' FOR UPDATE';
    }

    /**
     * Atomic insert-or-update (safe under concurrent requests).
     * @param array<string, mixed> $row column => value
     * @param list<string> $keys primary-key columns
     * @param list<string>|null $update columns to overwrite on conflict (null = all non-key, [] = keep existing)
     */
    public function upsert(string $table, array $row, array $keys, ?array $update = null): void
    {
        $cols = array_keys($row);
        $update ??= array_values(array_diff($cols, $keys));
        $place = implode(', ', array_fill(0, count($cols), '?'));
        $list = implode(', ', $cols);
        if ($this->driver === 'mysql') {
            $set = $update ? implode(', ', array_map(static fn ($c) => "$c = VALUES($c)", $update)) : "{$keys[0]} = {$keys[0]}";
            $sql = "INSERT INTO $table ($list) VALUES ($place) ON DUPLICATE KEY UPDATE $set";
        } else {
            $conflict = implode(', ', $keys);
            $set = $update ? 'DO UPDATE SET ' . implode(', ', array_map(static fn ($c) => "$c = excluded.$c", $update)) : 'DO NOTHING';
            $sql = "INSERT INTO $table ($list) VALUES ($place) ON CONFLICT ($conflict) $set";
        }
        $this->run($sql, array_values($row));
    }

    /**
     * Inside a transaction: locks the given rows, always in the same order (no
     * deadlocks), so read-then-write logic cannot interleave. SQLite already
     * serialises writers (BEGIN IMMEDIATE).
     */
    public function lockRows(string $table, string $column, array $values): void
    {
        if ($this->driver === 'sqlite' || !$values) {
            return;
        }
        $values = array_values(array_unique($values));
        sort($values, SORT_STRING);
        $in = implode(',', array_fill(0, count($values), '?'));
        $this->all("SELECT $column FROM $table WHERE $column IN ($in) ORDER BY $column FOR UPDATE", $values);
    }

    public static function isUniqueViolation(\PDOException $e): bool
    {
        return in_array((string) ($e->errorInfo[0] ?? $e->getCode()), ['23000', '23505'], true);
    }

    /**
     * Deadlock or serialization failure: the database asks us to try again.
     * MariaDB 11.6+ (`innodb_snapshot_isolation`, on by default) reports a row
     * changed by another transaction since our snapshot as error 1020.
     */
    private static function isRetryable(\Throwable $e): bool
    {
        if ($e instanceof Retry) {
            return true;
        }
        if (!$e instanceof \PDOException) {
            return false;
        }
        $state = (string) ($e->errorInfo[0] ?? $e->getCode());
        $code = (int) ($e->errorInfo[1] ?? 0);
        return in_array($state, ['40001', '40P01'], true) || in_array($code, [1213, 1205, 1020], true) || str_contains($e->getMessage(), 'database is locked');
    }

    /**
     * A transaction for state that is worthless after a crash (rate buckets, presence, seats,
     * signals): on PostgreSQL its commit does not wait for the disk. Each commit waited for an
     * fsync, and with a few hundred players polling that was most of what the database did.
     * Still all or nothing; a crash may only lose the last of these writes. Money never goes here.
     */
    public function ephemeralTx(callable $fn): mixed
    {
        if ($this->driver !== 'pgsql' || $this->pdo->inTransaction()) {
            return $this->tx($fn);
        }
        return $this->tx(function () use ($fn) {
            $this->pdo->exec('SET LOCAL synchronous_commit TO OFF');
            return $fn();
        });
    }

    /** How many times a transaction may run, by why it failed: a database that aborts it answers at once; a lock that never came took its time already. */
    private static function tries(\Throwable $e): int
    {
        return $e instanceof Retry || ($e instanceof \PDOException && (int) ($e->errorInfo[1] ?? 0) === 1205) ? 4 : 12;
    }

    /**
     * Runs `$fn` in a transaction. When the database aborts it to break a
     * deadlock (normal under heavy concurrency on MySQL/PostgreSQL), the
     * whole transaction is run again instead of failing the request.
     */
    public function tx(callable $fn): mixed
    {
        if ($this->pdo->inTransaction() || $this->sqliteTx) {
            return $fn();
        }
        for ($attempt = 1; ; $attempt++) {
            try {
                return $this->txOnce($fn);
            } catch (\Throwable $e) {
                if (!self::isRetryable($e)) {
                    throw $e;
                }
                if ($attempt >= self::tries($e)) {
                    throw $e instanceof Retry ? new Fail(409, 'conflict') : $e;
                }
                usleep(random_int(2000, 20000) * min($attempt, 5));
            }
        }
    }

    private function txOnce(callable $fn): mixed
    {
        if ($this->driver === 'sqlite') {
            $this->pdo->exec('BEGIN IMMEDIATE'); // take the write lock up front: no upgrade deadlocks
            $this->sqliteTx = true;
        } else {
            $this->pdo->beginTransaction();
        }
        try {
            $r = $fn();
            if ($this->driver === 'sqlite') {
                $this->sqliteTx = false;
                $this->pdo->exec('COMMIT');
            } else {
                $this->pdo->commit();
            }
            return $r;
        } catch (\Throwable $e) {
            try {
                if ($this->driver === 'sqlite') {
                    $this->sqliteTx = false;
                    $this->pdo->exec('ROLLBACK');
                } else {
                    $this->pdo->rollBack();
                }
            } catch (\PDOException) {
                // The database had ended it already: what matters is why, which decides if it is run again.
            }
            throw $e;
        }
    }

    /**
     * PDO::MYSQL_ATTR_… are deprecated since PHP 8.5 in favour of Pdo\Mysql::ATTR_…, which PHP 8.3
     * does not have: use the new name where it exists, without touching the old one there.
     */
    private static function mysqlAttr(string $name): int
    {
        return \defined("Pdo\\Mysql::ATTR_$name") ? \constant("Pdo\\Mysql::ATTR_$name") : \constant("PDO::MYSQL_ATTR_$name");
    }

    /**
     * Creates every table if missing (idempotent). Several workers (or several hub servers) that
     * start on a new schema at once take turns: on MySQL an upgrade can rewrite whole tables, and
     * doing it twice at the same time only makes both slower.
     *
     * @param list<string> $lowerIsBetter the hub's `lower_is_better`
     */
    public function migrate(array $lowerIsBetter = []): void
    {
        // The database holds password hashes: owner-only. PDO creates the file with the process
        // umask (often world-readable), and other accounts on a shared host could read it. SQLite
        // gives new -wal and -shm files the database's mode, but the ones opened before this chmod
        // (by this very connection, in WAL mode) keep the umask while connections stay open.
        if ($this->driver === 'sqlite') {
            $file = (string) $this->pdo->query('PRAGMA database_list')->fetch()['file'];
            foreach ($file !== '' ? [$file, "$file-wal", "$file-shm"] : [] as $f) {
                if (is_file($f) && (fileperms($f) & 0077)) {
                    @chmod($f, 0600);
                }
            }
        }
        $lock = match ($this->driver) {
            'mysql' => ["SELECT GET_LOCK('m2p_migrate', 600)", "SELECT RELEASE_LOCK('m2p_migrate')"],
            'pgsql' => ['SELECT pg_advisory_lock(4242001)', 'SELECT pg_advisory_unlock(4242001)'],
            default => null, // SQLite: one writer at a time already
        };
        if ($lock) {
            $this->pdo->query($lock[0])->fetchAll();
        }
        try {
            $this->migrateNow($lowerIsBetter);
        } finally {
            if ($lock) {
                $this->pdo->query($lock[1])->fetchAll();
            }
        }
    }

    /** @param list<string> $lowerIsBetter */
    private function migrateNow(array $lowerIsBetter): void
    {
        $auto = match ($this->driver) {
            'mysql' => 'BIGINT AUTO_INCREMENT PRIMARY KEY',
            'pgsql' => 'BIGSERIAL PRIMARY KEY',
            default => 'INTEGER PRIMARY KEY AUTOINCREMENT',
        };
        // utf8mb4_bin: MySQL/MariaDB compare text byte by byte, as SQLite and the Node hub do. Their
        // default collations call "José" and "Jose", or "Lobby" and "lobby", the same. PostgreSQL
        // gets the same through COLLATE "C" on its text columns (below).
        $suffix = $this->driver === 'mysql' ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin' : '';
        $text = $this->driver === 'mysql' ? 'MEDIUMTEXT' : 'TEXT';
        $tables = [
            "m2p_accounts (id VARCHAR(36) PRIMARY KEY, email VARCHAR(254) NULL UNIQUE, hash VARCHAR(255) NULL, google_sub VARCHAR(255) NULL UNIQUE, banned INT NOT NULL DEFAULT 0, sv INT NOT NULL DEFAULT 0, created BIGINT NOT NULL)",
            "m2p_keys (pk CHAR(64) PRIMARY KEY, account VARCHAR(36) NOT NULL)",
            "m2p_presence (room VARCHAR(64) NOT NULL, peer CHAR(64) NOT NULL, expires BIGINT NOT NULL, PRIMARY KEY (room, peer))",
            // Seats: one per tab of each device an account plays online from (max_devices, max_tabs_per_device).
            "m2p_seats (account VARCHAR(36) NOT NULL, peer CHAR(64) NOT NULL, tab VARCHAR(64) NOT NULL, expires BIGINT NOT NULL, PRIMARY KEY (account, peer, tab))",
            // Shared data: `k` = hex(space) ':' hex(key), so every database orders and compares it byte by byte (as the Node hub does).
            "m2p_shared (k VARCHAR(390) PRIMARY KEY, version INT NOT NULL, data $text NOT NULL)",
            "m2p_messages (id $auto, sender VARCHAR(36) NOT NULL, to_acc VARCHAR(36) NULL, guild VARCHAR(36) NULL, text $text NOT NULL, at BIGINT NOT NULL)",
            // Matchmaking: one row per player; `ticket` is the account that queued (a party's leader).
            "m2p_tickets (account VARCHAR(36) PRIMARY KEY, ticket VARCHAR(36) NOT NULL, queue VARCHAR(64) NOT NULL, size INT NOT NULL, min_size INT NOT NULL DEFAULT 0, wait_s INT NOT NULL DEFAULT 0, skill INT NOT NULL, joined BIGINT NOT NULL, seen BIGINT NOT NULL, room VARCHAR(64) NULL, players $text NULL, matched BIGINT NULL)",
            "m2p_parties (id VARCHAR(36) PRIMARY KEY, leader VARCHAR(36) NOT NULL, max_size INT NOT NULL)",
            "m2p_party_members (account VARCHAR(36) PRIMARY KEY, party VARCHAR(36) NOT NULL, pos BIGINT NOT NULL)",
            "m2p_party_invites (account VARCHAR(36) NOT NULL, party VARCHAR(36) NOT NULL, at BIGINT NOT NULL, PRIMARY KEY (account, party))",
            "m2p_invites (to_acc VARCHAR(36) NOT NULL, from_acc VARCHAR(36) NOT NULL, room VARCHAR(64) NOT NULL, at BIGINT NOT NULL, PRIMARY KEY (to_acc, from_acc))",
            // When each edge hub (`pk`) last asked something, for the staff: one row for each time it was started (its `run`), and one with none, for when it said it is there.
            "m2p_edges (pk CHAR(64) NOT NULL, run VARCHAR(32) NOT NULL, since BIGINT NOT NULL, seen BIGINT NOT NULL, PRIMARY KEY (pk, run))",
            "m2p_contacts (peer CHAR(64) NOT NULL, account VARCHAR(36) NOT NULL, at BIGINT NOT NULL, PRIMARY KEY (peer, account))",
            "m2p_attacked (peer CHAR(64) PRIMARY KEY, account VARCHAR(36) NOT NULL, at BIGINT NOT NULL)",
            "m2p_signals (id $auto, room VARCHAR(64) NOT NULL, to_peer CHAR(64) NOT NULL, from_peer CHAR(64) NOT NULL, data $text NOT NULL, at BIGINT NOT NULL)",
            "m2p_saves (account VARCHAR(36) PRIMARY KEY, version INT NOT NULL, data $text NOT NULL)",
            // Characters: several per account, each with a hub-wide unique name (`lname`, lower case: may be longer than the name) and its own save.
            "m2p_characters (id VARCHAR(16) PRIMARY KEY, account VARCHAR(36) NOT NULL, name VARCHAR(24) NOT NULL, lname VARCHAR(96) NOT NULL UNIQUE, created BIGINT NOT NULL, pos BIGINT NOT NULL, version INT NOT NULL DEFAULT 0, data $text NULL)",
            "m2p_receipts (id CHAR(64) PRIMARY KEY, body $text NOT NULL, status VARCHAR(16) NOT NULL, members $text NOT NULL, audits INT NOT NULL DEFAULT 0, created BIGINT NOT NULL)",
            "m2p_reputation (node CHAR(64) PRIMARY KEY, score INT NOT NULL)",
            "m2p_loot (account VARCHAR(36) NOT NULL, box VARCHAR(128) NOT NULL, at BIGINT NOT NULL, PRIMARY KEY (account, box))",
            "m2p_offline (account VARCHAR(36) NOT NULL, checkpoint VARCHAR(128) NOT NULL, head VARCHAR(128) NOT NULL, PRIMARY KEY (account, checkpoint, head))",
            "m2p_boards (board VARCHAR(64) NOT NULL, player VARCHAR(128) NOT NULL, score BIGINT NOT NULL, PRIMARY KEY (board, player))",
            "m2p_friends (a VARCHAR(36) NOT NULL, b VARCHAR(36) NOT NULL, status VARCHAR(16) NOT NULL, PRIMARY KEY (a, b))",
            "m2p_guilds (id VARCHAR(36) PRIMARY KEY, name VARCHAR(24) NOT NULL, lname VARCHAR(24) NOT NULL UNIQUE, owner VARCHAR(36) NOT NULL, created BIGINT NOT NULL)",
            "m2p_guild_members (account VARCHAR(36) PRIMARY KEY, guild VARCHAR(36) NOT NULL, joined BIGINT NOT NULL)",
            "m2p_flags (id $auto, account VARCHAR(36) NOT NULL, kind VARCHAR(32) NOT NULL, detail VARCHAR(512) NOT NULL, at BIGINT NOT NULL)",
            "m2p_throttle (k VARCHAR(300) PRIMARY KEY, failures INT NOT NULL, locked_until BIGINT NOT NULL, locks INT NOT NULL)",
            "m2p_rate (ip VARCHAR(64) PRIMARY KEY, tokens DOUBLE PRECISION NOT NULL, at BIGINT NOT NULL)",
            "m2p_kv (k VARCHAR(64) PRIMARY KEY, v $text NOT NULL)",
            "m2p_balances (account VARCHAR(36) NOT NULL, name VARCHAR(32) NOT NULL, amount BIGINT NOT NULL, PRIMARY KEY (account, name))",
            "m2p_items (uid VARCHAR(128) PRIMARY KEY, owner VARCHAR(36) NOT NULL, kind VARCHAR(64) NOT NULL, attrs $text NOT NULL, locked VARCHAR(160) NULL, created BIGINT NOT NULL)",
            "m2p_trades (id VARCHAR(36) PRIMARY KEY, from_acc VARCHAR(36) NOT NULL, to_acc VARCHAR(36) NOT NULL, give $text NOT NULL, want $text NOT NULL, status VARCHAR(12) NOT NULL, expires BIGINT NOT NULL)",
            "m2p_listings (id VARCHAR(36) PRIMARY KEY, seller VARCHAR(36) NOT NULL, uid VARCHAR(128) NOT NULL, kind VARCHAR(64) NOT NULL, currency VARCHAR(32) NOT NULL, price BIGINT NOT NULL, status VARCHAR(12) NOT NULL, buyer VARCHAR(36) NULL, created BIGINT NOT NULL)",
            "m2p_contents (container VARCHAR(128) PRIMARY KEY, version INT NOT NULL, data $text NOT NULL)",
            "m2p_entitlements (account VARCHAR(36) NOT NULL, id VARCHAR(64) NOT NULL, expires BIGINT NULL, PRIMARY KEY (account, id))",
            "m2p_orders (id VARCHAR(36) PRIMARY KEY, account VARCHAR(36) NOT NULL, product VARCHAR(64) NOT NULL, provider VARCHAR(16) NOT NULL, status VARCHAR(12) NOT NULL, amount BIGINT NOT NULL, currency VARCHAR(8) NOT NULL, created BIGINT NOT NULL)",
            "m2p_trusted (pk CHAR(64) PRIMARY KEY)",
            "m2p_audit_votes (receipt CHAR(64) NOT NULL, account VARCHAR(36) NOT NULL, agree INT NOT NULL, PRIMARY KEY (receipt, account))",
            "m2p_loot_counts (account VARCHAR(36) NOT NULL, box VARCHAR(128) NOT NULL, n INT NOT NULL, PRIMARY KEY (account, box))",
            "m2p_reports (reporter VARCHAR(36) NOT NULL, node CHAR(64) NOT NULL, value INT NOT NULL, PRIMARY KEY (reporter, node))",
            // What players say of others, for the staff to judge, and what it decided (`body`: JSON; Justice.php).
            "m2p_said (id $auto, reporter VARCHAR(36) NOT NULL, account VARCHAR(36) NOT NULL, kind VARCHAR(10) NOT NULL, detail VARCHAR(500) NOT NULL, at BIGINT NOT NULL, standing INT NOT NULL, UNIQUE (reporter, account, kind))",
            "m2p_verdicts (id CHAR(32) PRIMARY KEY, account VARCHAR(36) NOT NULL, at BIGINT NOT NULL, status VARCHAR(10) NOT NULL, waiting INT NOT NULL, body $text NOT NULL)",
            // What the staff publishes (Publications.php; `until_at` 0: until withdrawn; `body`: JSON), and which gifts each account claimed.
            "m2p_publications (id VARCHAR(64) NOT NULL, version INT NOT NULL, type VARCHAR(10) NOT NULL, from_at BIGINT NOT NULL, until_at BIGINT NOT NULL, body $text NOT NULL, PRIMARY KEY (id, version))",
            "m2p_claims (account VARCHAR(36) NOT NULL, id VARCHAR(64) NOT NULL, PRIMARY KEY (account, id))",
            // Gifts of committees given (`k` = SHA-256 of kind|checkpoint), and the receipt that did: each once, for good.
            "m2p_given (k CHAR(64) PRIMARY KEY, receipt CHAR(64) NOT NULL)",
            // Money on hold (`committee_hold_seconds`), what an account owes, what each receipt changed
            // (`undo_days`, in order: `n`), and which receipt used up an item another one made.
            "m2p_holds (account VARCHAR(36) NOT NULL, name VARCHAR(32) NOT NULL, until_ms BIGINT NOT NULL, amount BIGINT NOT NULL, PRIMARY KEY (account, name, until_ms))",
            "m2p_owed (account VARCHAR(36) NOT NULL, name VARCHAR(32) NOT NULL, amount BIGINT NOT NULL, PRIMARY KEY (account, name))",
            "m2p_undo (n $auto, receipt CHAR(64) NOT NULL UNIQUE, account VARCHAR(128) NOT NULL, at BIGINT NOT NULL, done INT NOT NULL DEFAULT 0, board VARCHAR(64) NULL, who VARCHAR(128) NULL, score BIGINT NULL, was BIGINT NULL, data $text NOT NULL)",
            "m2p_used (uid VARCHAR(128) PRIMARY KEY, receipt CHAR(64) NOT NULL, at BIGINT NOT NULL)",
            // With receipts signed by players without standing (committee_value_per_hour), this hour: what each
            // account was given (`value`), what it `signed` for others, and whether the staff was told it was `refused` something.
            "m2p_vouched (account VARCHAR(36) NOT NULL, hour BIGINT NOT NULL, value BIGINT NOT NULL, signed BIGINT NOT NULL DEFAULT 0, refused INT NOT NULL DEFAULT 0, PRIMARY KEY (account, hour))",
            "m2p_audits (receipt CHAR(64) NOT NULL, account VARCHAR(36) NOT NULL, PRIMARY KEY (receipt, account))",
            "m2p_staff_log (id $auto, at BIGINT NOT NULL, actor VARCHAR(36) NOT NULL, action VARCHAR(16) NOT NULL, target VARCHAR(128) NOT NULL, detail VARCHAR(512) NOT NULL)",
            "m2p_ledger (seq $auto, player VARCHAR(128) NOT NULL, receipt CHAR(64) NOT NULL UNIQUE, at BIGINT NOT NULL)",
            // Rooms with seats (Rooms.php): a type, a visibility, an owner and settings; members hold seats.
            "m2p_rooms (id CHAR(16) PRIMARY KEY, code CHAR(6) NOT NULL UNIQUE, rtype VARCHAR(32) NOT NULL, visibility VARCHAR(8) NOT NULL, owner VARCHAR(36) NOT NULL, guild VARCHAR(36) NULL, max_players INT NOT NULL, spectators INT NOT NULL, reserved INT NOT NULL, hold_ms BIGINT NOT NULL, locked INT NOT NULL, persistent INT NOT NULL, settings $text NOT NULL, created BIGINT NOT NULL, rev INT NOT NULL)",
            "m2p_room_members (room CHAR(16) NOT NULL, account VARCHAR(36) NOT NULL, player CHAR(64) NOT NULL, tab VARCHAR(64) NULL, role VARCHAR(10) NOT NULL, since BIGINT NOT NULL, pos INT NOT NULL, seen BIGINT NOT NULL, PRIMARY KEY (room, account))",
            "m2p_room_waiting (id $auto, room CHAR(16) NOT NULL, account VARCHAR(36) NOT NULL, player CHAR(64) NOT NULL, seen BIGINT NOT NULL, UNIQUE (room, account))",
            // Per room: banned (b) and invited (i) accounts.
            "m2p_room_lists (room CHAR(16) NOT NULL, kind CHAR(1) NOT NULL, account VARCHAR(36) NOT NULL, PRIMARY KEY (room, kind, account))",
            "m2p_room_revoked (id $auto, room CHAR(16) NOT NULL, player CHAR(64) NOT NULL, cutoff BIGINT NOT NULL, sig CHAR(128) NOT NULL)",
            "m2p_room_links (id CHAR(24) PRIMARY KEY, room CHAR(16) NOT NULL, uses INT NULL, expires BIGINT NOT NULL)",
        ];
        foreach ($tables as $t) {
            $this->pdo->exec("CREATE TABLE IF NOT EXISTS $t$suffix");
        }
        if ($this->driver === 'mysql') {
            // Tables made before schema 16 kept the server's default collation: convert them once.
            $old = $this->all("SELECT TABLE_NAME AS t FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME LIKE 'm2p\\_%' AND TABLE_COLLATION <> 'utf8mb4_bin'");
            foreach ($old as $r) {
                $this->pdo->exec('ALTER TABLE `' . $r['t'] . '` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_bin');
            }
        }
        // Columns added to a table after it shipped: [table, column, definition]. CREATE TABLE IF
        // NOT EXISTS leaves existing tables alone, so new columns are added here (they need a
        // DEFAULT, or NULL, so existing rows stay valid). Bump SCHEMA when adding one.
        $columns = [
            ['m2p_messages', 'party', 'VARCHAR(36) NULL'],
            ['m2p_messages', 'channel', 'VARCHAR(32) NULL'],
            ['m2p_shared', 'size', 'INT NOT NULL DEFAULT 0'],
            // When it was last written (ms; 0: before schema 28): values of committee spaces lapse (`committee_keep_days`).
            ['m2p_shared', 'at', 'BIGINT NOT NULL DEFAULT 0'],
            // Keys retired to make room for a new device (NULL = active), and when each was added.
            ['m2p_keys', 'retired', 'BIGINT NULL'],
            ['m2p_keys', 'added', 'BIGINT NOT NULL DEFAULT 0'],
            // Length of each offline session head, to accept a proven extension of it.
            ['m2p_offline', 'len', 'BIGINT NOT NULL DEFAULT 0'],
            // Roles (comma-separated, sorted), temporary bans and mutes (ms; 0 = none / until lifted).
            ['m2p_accounts', 'roles', "VARCHAR(255) NOT NULL DEFAULT ''"],
            ['m2p_accounts', 'banned_until', 'BIGINT NOT NULL DEFAULT 0'],
            ['m2p_accounts', 'muted_until', 'BIGINT NOT NULL DEFAULT 0'],
            // When it was banned (ms): the newest go first in the signed list of who may not play.
            ['m2p_accounts', 'banned_at', 'BIGINT NOT NULL DEFAULT 0'],
            // Guest accounts (HubOptions.guests) and a guest's last request (ms), to delete unused ones.
            ['m2p_accounts', 'guest', 'INT NOT NULL DEFAULT 0'],
            ['m2p_accounts', 'seen', 'BIGINT NOT NULL DEFAULT 0'],
            // Markets, seller notes and auctions (ends = 0: a fixed price).
            ['m2p_listings', 'market', "VARCHAR(32) NOT NULL DEFAULT 'global'"],
            ['m2p_listings', 'note', "VARCHAR(800) NOT NULL DEFAULT ''"],
            ['m2p_listings', 'ends', 'BIGINT NOT NULL DEFAULT 0'],
            ['m2p_listings', 'bid', 'BIGINT NOT NULL DEFAULT 0'],
            ['m2p_listings', 'bidder', 'VARCHAR(36) NULL'],
            ['m2p_listings', 'buyout', 'BIGINT NOT NULL DEFAULT 0'],
            // On hold until then (ms); and, as JSON, the receipts it is there thanks to and each time somebody paid for it.
            ['m2p_items', 'held', 'BIGINT NOT NULL DEFAULT 0'],
            ['m2p_items', 'src', "$text NULL"],
            ['m2p_items', 'sold', "$text NULL"],
            ['m2p_vouched', 'signed', 'BIGINT NOT NULL DEFAULT 0'],
            ['m2p_vouched', 'refused', 'INT NOT NULL DEFAULT 0'],
            // The tab each member of a room plays from: an account is in a room once.
            ['m2p_room_members', 'tab', 'VARCHAR(64) NULL'],
            // What each player says about its device and connections (GET /v1/admin/online).
            ['m2p_presence', 'info', "VARCHAR(128) NOT NULL DEFAULT ''"],
            // The edge hub a player is in the room through (its `run`; empty: by itself).
            ['m2p_presence', 'edge', "VARCHAR(32) NOT NULL DEFAULT ''"],
            // A match starts with `min_size` players once its oldest has waited `wait_s` seconds.
            ['m2p_tickets', 'min_size', 'INT NOT NULL DEFAULT 0'],
            ['m2p_tickets', 'wait_s', 'INT NOT NULL DEFAULT 0'],
        ];
        foreach ($columns as [$table, $column, $definition]) {
            try {
                $this->pdo->query("SELECT $column FROM $table WHERE 1 = 0");
            } catch (\PDOException) {
                $this->pdo->exec("ALTER TABLE $table ADD COLUMN $column $definition");
            }
        }
        if ($this->driver === 'pgsql') {
            // PostgreSQL compares text with the database locale. Linguistic ones (en_US.UTF-8, the
            // default of many hosts and of the official image) ignore punctuation and case at first:
            // shared-data ranges such as `k < '<space>;'` came back empty, and "Lobby" sorted like
            // "lobby". COLLATE "C" compares byte by byte, as the other databases and the Node hub do.
            $old = $this->all("SELECT table_name AS t, column_name AS c, data_type AS ty, character_maximum_length AS n FROM information_schema.columns WHERE table_schema = current_schema() AND table_name LIKE 'm2p\\_%' AND data_type IN ('character varying', 'character', 'text') AND (collation_name IS NULL OR collation_name <> 'C')");
            foreach ($old as $r) {
                $type = match ($r['ty']) {
                    'character varying' => 'VARCHAR(' . (int) $r['n'] . ')',
                    'character' => 'CHAR(' . (int) $r['n'] . ')',
                    default => 'TEXT',
                };
                $this->pdo->exec('ALTER TABLE "' . $r['t'] . '" ALTER COLUMN "' . $r['c'] . "\" TYPE $type COLLATE \"C\"");
            }
        }
        $indexes = [
            'm2p_signals_inbox ON m2p_signals (room, to_peer, id)',
            'm2p_keys_account ON m2p_keys (account)',
            'm2p_characters_account ON m2p_characters (account, pos)',
            'm2p_boards_rank ON m2p_boards (board, score)',
            'm2p_guild_members_guild ON m2p_guild_members (guild)',
            'm2p_ledger_player ON m2p_ledger (player, seq)',
            'm2p_items_owner ON m2p_items (owner)',
            'm2p_said_account ON m2p_said (account, at)',
            'm2p_verdicts_account ON m2p_verdicts (account, at)',
            'm2p_verdicts_waiting ON m2p_verdicts (waiting, at)',
            'm2p_accounts_banned ON m2p_accounts (banned)',
            'm2p_accounts_created ON m2p_accounts (created, id)',
            'm2p_accounts_roles ON m2p_accounts (roles)',
            'm2p_accounts_muted ON m2p_accounts (muted_until)',
            'm2p_undo_board ON m2p_undo (board, who)',
            'm2p_undo_at ON m2p_undo (at)',
            'm2p_used_at ON m2p_used (at)',
            'm2p_trades_open ON m2p_trades (status, expires)',
            'm2p_listings_open ON m2p_listings (status, kind, created)',
            'm2p_orders_account ON m2p_orders (account, product, status)',
            'm2p_listings_recent ON m2p_listings (status, created)',
            'm2p_listings_ends ON m2p_listings (status, ends)',
            'm2p_listings_seller ON m2p_listings (seller, status)',
            'm2p_trades_from ON m2p_trades (from_acc, status)',
            'm2p_presence_room ON m2p_presence (room, expires)',
            'm2p_presence_edge ON m2p_presence (edge)',
            'm2p_tickets_ticket ON m2p_tickets (ticket)',
            'm2p_tickets_queue ON m2p_tickets (queue, size, room)',
            'm2p_party_members_party ON m2p_party_members (party, pos)',
            'm2p_messages_to ON m2p_messages (to_acc, id)',
            'm2p_messages_guild ON m2p_messages (guild, id)',
            'm2p_messages_party ON m2p_messages (party, id)',
            'm2p_messages_channel ON m2p_messages (channel, id)',
            'm2p_messages_sender ON m2p_messages (sender, at)',
            // The cleanups of expired signals and presence scanned the whole table (23).
            'm2p_signals_at ON m2p_signals (at)',
            'm2p_presence_expires ON m2p_presence (expires)',
            'm2p_room_members_account ON m2p_room_members (account)',
            'm2p_rooms_list ON m2p_rooms (rtype, visibility)',
            'm2p_room_revoked_room ON m2p_room_revoked (room, id)',
            'm2p_room_links_room ON m2p_room_links (room)',
        ];
        foreach ($indexes as $i) {
            try {
                $this->pdo->exec($this->driver === 'mysql' ? "CREATE INDEX $i" : "CREATE INDEX IF NOT EXISTS $i");
            } catch (\PDOException) {
                // MySQL has no IF NOT EXISTS for indexes: an existing index is fine.
            }
        }
        // Before schema 37 a ticket did not say its least players: those waiting queue again by themselves.
        $this->pdo->exec('DELETE FROM m2p_tickets WHERE room IS NULL AND min_size = 0');
        // Before schema 35: the accounts whose edge tickets were void.
        $this->pdo->exec('DROP TABLE IF EXISTS m2p_revocations');
        // Before schema 30 a report against a node took its reputation with no proof: given back, once.
        $this->tx(function () use ($lowerIsBetter) {
            foreach ($this->all('SELECT node, SUM(value) AS n FROM m2p_reports WHERE value < 0 GROUP BY node') as $r) {
                $this->run('UPDATE m2p_reputation SET score = CASE WHEN score + ? > 10000 THEN 10000 ELSE score + ? END WHERE node = ?', [-(int) $r['n'], -(int) $r['n'], $r['node']]);
            }
            $this->run('DELETE FROM m2p_reports WHERE value <= 0');
            // And an erased account left an empty row, which still counted as an account.
            $this->run('DELETE FROM m2p_accounts WHERE banned = 1 AND email IS NULL AND hash IS NULL AND google_sub IS NULL AND id NOT IN (SELECT account FROM m2p_keys)');
            // Before schema 33 a score signed for one of a player's devices was that device's, apart from the player's others.
            foreach ($this->all('SELECT b.board, b.player, b.score, k.account FROM m2p_boards b JOIN m2p_keys k ON k.pk = b.player') as $r) {
                $had = $this->one('SELECT score FROM m2p_boards WHERE board = ? AND player = ?', [$r['board'], $r['account']]);
                $both = [(int) $r['score'], (int) ($had['score'] ?? $r['score'])];
                $this->run('DELETE FROM m2p_boards WHERE board = ? AND player = ?', [$r['board'], $r['player']]);
                $this->upsert('m2p_boards', ['board' => $r['board'], 'player' => $r['account'], 'score' => App::listed($lowerIsBetter, $r['board']) ? min($both) : max($both)], ['board', 'player']);
            }
            // Before schema 34 a rejected receipt was kept, whoever sent it: only those the staff turned down stay.
            $this->run("DELETE FROM m2p_receipts WHERE status = 'rejected' AND id NOT IN (SELECT target FROM m2p_staff_log WHERE action = 'resolve')");
        });
    }
}
