<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub\Parts;

use Mesh2Play\Hub\Canonical;
use Mesh2Play\Hub\Fail;
use Mesh2Play\Hub\Jwt;

/** Accounts: signing up and in (password, Google, guest, edge hub), and device keys. */
trait Accounts
{
    private const COMMON = ['12345678', '123456789', 'password', 'password1', 'qwertyui', '11111111', 'iloveyou', 'contraseña'];

    /** The one email rule of both hubs (see validEmail in server.ts). */
    private const EMAIL = '/^(?=.{1,64}@)[a-z0-9!#$%&\'*+\/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&\'*+\/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/D';

    /** @return list<array{0:string,1:string,2:callable}> */
    private function accountsRoutes(): array
    {
        return [
            ['POST', '/auth/register', fn ($c) => $this->register($c)],
            ['POST', '/auth/login', fn ($c) => $this->login($c)],
            ['POST', '/auth/renew', fn ($c) => $this->renew($c)],
            ['POST', '/auth/logout-all', fn ($c) => $this->logoutAll($c)],
            ['POST', '/auth/password', fn ($c) => $this->changePassword($c)],
            ['POST', '/auth/google', fn ($c) => $this->google($c)],
            ['POST', '/auth/guest', fn ($c) => $this->guest($c)],
            ['POST', '/auth/edge', fn ($c) => $this->edgeIn($c)],
            ['POST', '/auth/upgrade', fn ($c) => $this->upgrade($c)],
            ['GET', '/me', fn ($c) => $this->view($this->authed($c))],
            ['POST', '/keys', fn ($c) => $this->addKey($c)],
        ];
    }

    private function guestTtl(): int
    {
        return max(1, (int) ($this->cfg['guests']['ttl_days'] ?? 7)) * 86400000;
    }

    /** Deletes a guest for good: its data, its names, its account. */
    private function dropGuest(string $id): void
    {
        $this->economy()->sweep();
        $this->db->tx(function () use ($id) {
            $this->erase($id);
        });
    }

    /** Deletes the guests unused for `ttl_days` (at most once a minute, unless `$force`), as the Node hub. */
    private function sweepGuests(bool $force = false): void
    {
        if (!is_array($this->cfg['guests'])) {
            return;
        }
        $at = (int) ($this->db->one("SELECT v FROM m2p_kv WHERE k = 'guests_swept'")['v'] ?? 0);
        if (!$force && $this->now() - $at < 60000) {
            return;
        }
        $this->db->upsert('m2p_kv', ['k' => 'guests_swept', 'v' => (string) $this->now()], ['k']);
        $this->db->run("DELETE FROM m2p_kv WHERE k LIKE 'guestip:%' AND v < ?", ['[' . ($this->now() - 3600000)]); // addresses, kept an hour
        foreach ($this->db->all('SELECT id FROM m2p_accounts WHERE guest = 1 AND seen < ? LIMIT 1000', [$this->now() - $this->guestTtl()]) as $r) {
            $this->dropGuest($r['id']);
        }
    }

    /** A guest account: no email or password, nothing kept on the hub until it upgrades. */
    private function guest(array $c): array
    {
        $g = $this->cfg['guests'];
        if (!is_array($g)) {
            throw new Fail(400, 'guests_disabled');
        }
        if ($this->status()['maintenance']) {
            throw new Fail(503, 'maintenance');
        }
        $this->sweepGuests(true);
        if ((int) $this->db->one('SELECT COUNT(*) AS n FROM m2p_accounts WHERE guest = 1')['n'] >= max(1, (int) ($g['max'] ?? 100000))) {
            throw new Fail(503, 'guests_full');
        }
        // Guests made from this address in the last hour, the latest first (`sweepGuests` forgets old ones by it).
        $this->db->tx(function () use ($g) {
            $k = 'guestip:' . self::rateKey($this->ip);
            $this->db->upsert('m2p_kv', ['k' => $k, 'v' => '[]'], ['k'], []);
            $made = json_decode((string) $this->db->one('SELECT v FROM m2p_kv WHERE k = ?' . $this->db->forUpdate(), [$k])['v'], true);
            $recent = array_values(array_filter(is_array($made) ? $made : [], fn ($at) => is_int($at) && $at > $this->now() - 3600000));
            if (count($recent) >= max(1, (int) ($g['per_ip_per_hour'] ?? 5))) {
                throw new Fail(429, 'rate_limited');
            }
            $this->db->upsert('m2p_kv', ['k' => $k, 'v' => json_encode([$this->now(), ...$recent])], ['k']);
        });
        $a = ['id' => $this->uuid(), 'email' => null, 'banned' => 0, 'sv' => 0, 'guest' => 1, 'seen' => $this->now()];
        $this->db->run('INSERT INTO m2p_accounts (id, email, banned, sv, created, guest, seen) VALUES (?, NULL, 0, 0, ?, 1, ?)', [$a['id'], $this->now(), $this->now()]);
        return ['token' => $this->issue($a), 'account' => $this->view($a)];
    }

    /**
     * An edge hub of `edges` comes in by its key: an account of its own, made the first time, with
     * neither email nor password. What it signs is for this hub and this minute.
     */
    private function edgeIn(array $c): array
    {
        $b = $this->json($c);
        $key = self::match(self::HEX64, $b->key ?? null);
        $at = self::int($b->at ?? null);
        $sig = self::str($b->sig ?? null, 256);
        $hub = bin2hex(sodium_crypto_sign_publickey($this->hubKeyPair()));
        if (!isset($this->edges()[$key]) || abs($this->now() - $at) > 60000 || !Canonical::verify($key, (object) ['t' => 'm2p.edge', 'hub' => $hub, 'at' => $at], $sig)) {
            throw new Fail(401, 'unauthorized');
        }
        $find = fn () => $this->db->one('SELECT a.* FROM m2p_keys k JOIN m2p_accounts a ON a.id = k.account WHERE k.pk = ? AND k.retired IS NULL', [$key]);
        $a = $find();
        if (!$a) {
            try {
                $this->db->tx(function () use ($key) {
                    $id = $this->uuid();
                    $this->db->run('INSERT INTO m2p_accounts (id, email, banned, sv, created) VALUES (?, NULL, 0, 0, ?)', [$id, $this->now()]);
                    $this->db->run('INSERT INTO m2p_keys (pk, account, added) VALUES (?, ?, ?)', [$key, $id, $this->now()]);
                });
            } catch (\PDOException) {
                // It came in twice at once: the other one made it.
            }
            $a = $find() ?? throw new Fail(401, 'unauthorized');
        }
        $this->notBanned($a);
        return ['token' => $this->issue($a), 'account' => $this->view($a)];
    }

    /**
     * A guest becomes a full account, with an email and a password or with Google (`credential`): the
     * same account, characters and friends. A Google user that has an account here already: `google_taken`.
     */
    private function upgrade(array $c): array
    {
        $a = $this->authed($c);
        if (!(int) ($a['guest'] ?? 0)) {
            throw new Fail(409, 'not_guest');
        }
        $b = $this->json($c);
        $sub = $hash = null;
        if (isset($b->credential)) {
            [$claims, $has] = $this->googleUser($b->credential);
            if ($has) {
                throw new Fail(409, 'google_taken');
            }
            $sub = $claims['sub'];
            $email = $this->googleEmail($claims);
        } else {
            $email = strtolower(trim(self::str($b->email ?? null, 254)));
            $pw = self::str($b->password ?? null, 200);
            if (!self::validEmail($email)) {
                throw new Fail(400, 'invalid_email');
            }
            self::checkPassword($pw);
            if ($this->db->one('SELECT 1 FROM m2p_accounts WHERE email = ?', [$email])) {
                throw new Fail(409, 'email_taken');
            }
            $hash = password_hash($pw, PASSWORD_BCRYPT, ['cost' => (int) $this->cfg['bcrypt_cost']]);
        }
        try {
            $n = $this->db->run('UPDATE m2p_accounts SET email = ?, hash = ?, google_sub = ?, guest = 0, seen = 0 WHERE id = ? AND guest = 1', [$email, $hash, $sub, $a['id']])->rowCount();
        } catch (\PDOException) {
            throw new Fail(409, $sub === null ? 'email_taken' : 'google_taken'); // race on the unique index
        }
        if ($n === 0) {
            throw new Fail(409, 'not_guest'); // upgraded (or expired) meanwhile
        }
        $a = $this->db->one('SELECT * FROM m2p_accounts WHERE id = ?', [$a['id']]);
        return ['token' => $this->issue($a), 'account' => $this->view($a)];
    }

    public static function validEmail(string $email): bool
    {
        return strlen($email) <= 254 && preg_match(self::EMAIL, $email) === 1;
    }

    private static function checkPassword(string $pw): void
    {
        if (str_contains($pw, "\0")) {
            throw new Fail(400, 'bad_request'); // bcrypt refuses NUL characters
        }
        if (mb_strlen($pw) < 8) {
            throw new Fail(400, 'too_short');
        }
        if (strlen($pw) > 72) {
            throw new Fail(400, 'too_long');
        }
        if (in_array(mb_strtolower($pw), self::COMMON, true)) {
            throw new Fail(400, 'too_common');
        }
    }

    /** A fresh token for a session that is still valid (rolling sessions); same rules as the Node hub. */
    private function renew(array $c): array
    {
        $a = $this->authed($c);
        return ['token' => $this->issue($a), 'account' => $this->view($a)];
    }

    /** Ends every session of the account, on every device (tokens are stateless: the session version moves on). */
    private function logoutAll(array $c): array
    {
        $a = $this->authed($c);
        $this->db->run('UPDATE m2p_accounts SET sv = sv + 1 WHERE id = ?', [$a['id']]);
        return ['ok' => true];
    }

    /** Changes the password (current one required); every other session ends. */
    private function changePassword(array $c): array
    {
        $a = $this->authed($c);
        $b = $this->json($c);
        $pw = self::str($b->password ?? null, 200);
        $next = self::str($b->newPassword ?? null, 200);
        $row = $this->db->one('SELECT * FROM m2p_accounts WHERE id = ?', [$a['id']]);
        $k = 'password:' . $a['id'];
        $this->throttle($k);
        if (!$row || $row['hash'] === null || !password_verify($pw, (string) $row['hash'])) {
            throw new Fail(401, 'invalid_credentials');
        }
        self::checkPassword($next);
        $hash = password_hash($next, PASSWORD_BCRYPT, ['cost' => (int) $this->cfg['bcrypt_cost']]);
        $this->db->run('UPDATE m2p_accounts SET hash = ?, sv = sv + 1 WHERE id = ?', [$hash, $a['id']]);
        $this->db->run('DELETE FROM m2p_throttle WHERE k = ?', [$k]);
        $row = $this->db->one('SELECT * FROM m2p_accounts WHERE id = ?', [$a['id']]);
        return ['token' => $this->issue($row), 'account' => $this->view($row)];
    }

    private function register(array $c): array
    {
        if ($this->status()['maintenance']) {
            throw new Fail(503, 'maintenance');
        }
        $b = $this->json($c);
        $email = strtolower(trim(self::str($b->email ?? null, 254)));
        $pw = self::str($b->password ?? null, 200);
        if (!self::validEmail($email)) {
            throw new Fail(400, 'invalid_email');
        }
        self::checkPassword($pw);
        if ($this->db->one('SELECT 1 FROM m2p_accounts WHERE email = ?', [$email])) {
            throw new Fail(409, 'email_taken');
        }
        $hash = password_hash($pw, PASSWORD_BCRYPT, ['cost' => (int) $this->cfg['bcrypt_cost']]);
        $a = ['id' => $this->uuid(), 'email' => $email, 'hash' => $hash, 'banned' => 0, 'sv' => 0];
        try {
            $this->db->run('INSERT INTO m2p_accounts (id, email, hash, banned, sv, created) VALUES (?, ?, ?, 0, 0, ?)', [$a['id'], $email, $hash, $this->now()]);
        } catch (\PDOException) {
            throw new Fail(409, 'email_taken'); // race on the unique index
        }
        return ['token' => $this->issue($a), 'account' => $this->view($a)];
    }

    /**
     * One more try at a password: 5 failures lock for 1 min, doubling on every lock up to 1 h (same
     * as the Node hub). Counted before the slow comparison, or many at once would all be let
     * through; the right password deletes the row.
     */
    private function throttle(string $k): void
    {
        $this->db->ephemeralTx(function () use ($k) {
            $this->db->upsert('m2p_throttle', ['k' => $k, 'failures' => 0, 'locked_until' => 0, 'locks' => 0], ['k'], []);
            ['failures' => $failures, 'locked_until' => $until, 'locks' => $locks] = array_map('intval', $this->db->one('SELECT failures, locked_until, locks FROM m2p_throttle WHERE k = ?' . $this->db->forUpdate(), [$k]));
            if ($until > $this->now()) {
                throw new Fail(429, 'locked');
            }
            if (++$failures >= 5) {
                $until = $this->now() + min(3600000, 60000 * (2 ** $locks));
                $locks++;
                $failures = 0;
            }
            $this->db->run('UPDATE m2p_throttle SET failures = ?, locked_until = ?, locks = ? WHERE k = ?', [$failures, $until, $locks, $k]);
        });
        if (random_int(0, 99) === 0 && (int) $this->db->one('SELECT COUNT(*) AS n FROM m2p_throttle')['n'] > 100000) {
            // Many keys = someone trying random emails. Forget every key that was never locked (at
            // most 4 failures: forgetting them gives an attacker who paid 100,000 requests 4 more
            // guesses), and locks that ended a day ago. Keys locked now, or lately, stay. Two
            // failures per random email used to be kept forever, so the table grew without end.
            $this->db->run('DELETE FROM m2p_throttle WHERE locked_until < ? AND (locks = 0 OR locked_until < ?)', [$this->now(), $this->now() - 86400000]);
        }
    }

    private function login(array $c): array
    {
        $b = $this->json($c);
        $email = strtolower(trim(self::str($b->email ?? null, 254)));
        $pw = self::str($b->password ?? null, 200);
        $k = 'email:' . $email;
        $this->throttle($k);
        $a = $this->db->one('SELECT * FROM m2p_accounts WHERE email = ?', [$email]);
        // Always run a bcrypt comparison so timing does not reveal which emails exist.
        // At the configured cost: a fixed 12 told missing emails apart on hubs set to another cost.
        $dummy = sprintf('$2y$%02d$abcdefghijklmnopqrstuuJ3k1PE0lUo0Uq7l2V4Xk8sPS0yYq1C2', min(31, max(4, (int) $this->cfg['bcrypt_cost'])));
        $ok = password_verify($pw, $a['hash'] ?? $dummy);
        if (!$ok || !$a) {
            throw new Fail(401, 'invalid_credentials');
        }
        $this->db->run('DELETE FROM m2p_throttle WHERE k = ?', [$k]);
        $this->notBanned($a);
        $this->gate($a);
        return ['token' => $this->issue($a), 'account' => $this->view($a)];
    }

    /**
     * Who a Google credential says it is (an ID token, RS256, checked against Google's public keys);
     * its claims, and the account that Google user has here, if any.
     *
     * @return array{array<string, mixed>, array<string, mixed>|null}
     */
    private function googleUser(mixed $credential): array
    {
        $clientId = (string) $this->cfg['google_client_id'];
        if ($clientId === '') {
            throw new Fail(400, 'google_disabled');
        }
        $jwt = self::str($credential, 4096);
        $claims = Jwt::verifyRs256($jwt, Jwt::jwks((string) $this->cfg['google_jwks'], (string) $this->cfg['data_dir']));
        if (!$claims || ($claims['aud'] ?? null) !== $clientId || !in_array($claims['iss'] ?? '', ['https://accounts.google.com', 'accounts.google.com'], true)
            || (int) ($claims['exp'] ?? 0) < intdiv($this->now(), 1000) || !is_string($claims['sub'] ?? null)) {
            throw new Fail(401, 'google_invalid');
        }
        return [$claims, $this->db->one('SELECT * FROM m2p_accounts WHERE google_sub = ?', [$claims['sub']]) ?: null];
    }

    /**
     * The email an account gets from Google, as the Node hub: a verified one (`email_verified` may come
     * as true or "true"), valid by the one rule of both hubs (trimmed, A–Z lowered), that no account
     * has (never merged with it); null otherwise.
     *
     * @param array<string, mixed> $claims
     */
    private function googleEmail(array $claims): ?string
    {
        $verified = in_array($claims['email_verified'] ?? false, [true, 'true'], true);
        $email = $verified && is_string($claims['email'] ?? null) ? strtolower(trim($claims['email'])) : '';
        return self::validEmail($email) && !$this->db->one('SELECT 1 FROM m2p_accounts WHERE email = ?', [$email]) ? $email : null;
    }

    /** Signs in with Google; the first time, an account of its own. */
    private function google(array $c): array
    {
        [$claims, $a] = $this->googleUser($this->json($c)->credential ?? null);
        if (!$a && $this->status()['maintenance']) {
            throw new Fail(503, 'maintenance');
        }
        if (!$a) {
            $email = $this->googleEmail($claims);
            $a = ['id' => $this->uuid(), 'email' => $email, 'banned' => 0, 'sv' => 0];
            $this->db->run('INSERT INTO m2p_accounts (id, email, google_sub, banned, sv, created) VALUES (?, ?, ?, 0, 0, ?)', [$a['id'], $email, $claims['sub'], $this->now()]);
        }
        $this->notBanned($a);
        $this->gate($a);
        return ['token' => $this->issue($a), 'account' => $this->view($a)];
    }

    private function addKey(array $c): array
    {
        $a = $this->authed($c);
        $b = $this->json($c);
        $pk = self::match(self::HEX64, $b->publicKey ?? null);
        $proof = self::str($b->proof ?? null, 256);
        $msg = (object) ['t' => 'mesh2play-key', 'account' => $a['id']];
        if (!Canonical::verify($pk, $msg, $proof)) {
            throw new Fail(400, 'bad_signature');
        }
        $owner = $this->db->one('SELECT account FROM m2p_keys WHERE pk = ?', [$pk]);
        if ($owner && $owner['account'] !== $a['id']) {
            throw new Fail(409, 'conflict');
        }
        $active = $owner && $this->db->one('SELECT 1 FROM m2p_keys WHERE pk = ? AND retired IS NULL', [$pk]);
        if (!$active) {
            $this->db->tx(function () use ($a, $pk) {
                $this->db->lockRows('m2p_accounts', 'id', [$a['id']]);
                // A sixth device (or a browser whose data was cleared: a new key) used to be refused
                // with too_many_keys, locking the player out. The oldest key is retired instead;
                // that device registers again when it comes back. Same rule as the Node hub.
                $live = $this->db->all('SELECT pk FROM m2p_keys WHERE account = ? AND retired IS NULL ORDER BY added, pk', [$a['id']]);
                if (count($live) >= 5) {
                    $old = $live[0]['pk'];
                    $this->db->run('UPDATE m2p_keys SET retired = ? WHERE pk = ?', [$this->now(), $old]);
                    $this->db->run('DELETE FROM m2p_presence WHERE peer = ?', [$old]);
                    foreach ($this->db->all('SELECT pk FROM m2p_keys WHERE account = ? AND retired IS NOT NULL ORDER BY retired DESC, added DESC, pk LIMIT 100 OFFSET 100', [$a['id']]) as $r) {
                        $this->db->run('DELETE FROM m2p_keys WHERE pk = ?', [$r['pk']]);
                    }
                }
                $this->db->upsert('m2p_keys', ['pk' => $pk, 'account' => $a['id'], 'retired' => null, 'added' => $this->now()], ['pk']);
            });
        }
        return $this->view($a);
    }
}
