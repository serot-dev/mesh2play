<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub\Parts;

use Mesh2Play\Hub;
use Mesh2Play\Hub\Canonical;
use Mesh2Play\Hub\Fail;

/** Staff: roles and permissions, bans, mutes, kicks, and what they did. */
trait Staff
{
    private const ROLE = '/^[a-z][a-z0-9_-]{0,23}$/D';

    /** @return list<array{0:string,1:string,2:callable}> */
    private function staffRoutes(): array
    {
        return [
            ['GET', '/admin/me', fn ($c) => $this->adminMe($c)],
            ['GET', '/admin/account', fn ($c) => $this->adminAccount($c)],
            ['GET', '/admin/accounts', fn ($c) => $this->adminAccounts($c)],
            ['GET', '/admin/roles', fn ($c) => $this->adminRoleList($c)],
            ['POST', '/admin/ban', fn ($c) => $this->adminBan($c)],
            ['POST', '/admin/mute', fn ($c) => $this->adminMute($c)],
            ['POST', '/admin/kick', fn ($c) => $this->adminKick($c)],
            ['POST', '/admin/roles', fn ($c) => $this->adminRoles($c)],
            ['GET', '/admin/flags', fn ($c) => $this->adminFlags($c)],
            ['GET', '/admin/log', fn ($c) => $this->adminLog($c)],
            ['GET', '/admin/online', fn ($c) => $this->adminOnline($c)],
        ];
    }

    /** The admin token, or a staff session with `$perm`: ['actor' => 'token' | account id, 'all' => may do everything]. */
    private function staff(array $c, string ...$any): array
    {
        if (array_key_exists('x-admin-token', $c['headers'])) {
            $t = (string) $this->cfg['admin_token'];
            if ($t === '' || !hash_equals($t, (string) $c['headers']['x-admin-token'])) {
                throw new Fail(403, 'forbidden');
            }
            return ['actor' => 'token', 'all' => true, 'may' => ['*']];
        }
        if (!array_key_exists('authorization', $c['headers'])) {
            throw new Fail(403, 'forbidden');
        }
        $p = $this->permsOf(self::rolesOf($this->authed($c)));
        if (!in_array('*', $p, true) && !array_intersect($any, $p)) {
            throw new Fail(403, 'forbidden');
        }
        return ['actor' => $this->authed($c)['id'], 'all' => in_array('*', $p, true), 'may' => $p];
    }

    /** Who asks, and what it may do (`*`: everything): what the staff page shows. */
    private function adminMe(array $c): array
    {
        $token = array_key_exists('x-admin-token', $c['headers']);
        $may = $token ? $this->staff($c)['may'] : (array_key_exists('authorization', $c['headers']) ? array_values(array_unique($this->permsOf(self::rolesOf($this->authed($c))))) : []);
        if (!$may) {
            throw new Fail(403, 'forbidden');
        }
        sort($may, SORT_STRING);
        return ['actor' => $token ? 'token' : $this->authed($c)['id'], 'may' => $may];
    }

    /** An account, by its id, one of its keys or its email: what the staff needs to help or judge it. */
    private function adminAccount(array $c): array
    {
        $may = $this->staff($c, 'flags', 'judge', 'ban', 'mute', 'kick', 'grant', 'undo', 'roles', 'accounts')['may'];
        $q = $c['query']['q'] ?? '';
        $q = is_string($q) ? trim($q) : '';
        if ($q === '' || mb_strlen($q) > 254) {
            throw new Fail(400, 'bad_request');
        }
        $a = str_contains($q, '@') ? $this->db->one('SELECT * FROM m2p_accounts WHERE email = ?', [mb_strtolower($q)])
            : $this->db->one('SELECT * FROM m2p_accounts WHERE id = ?', [$this->db->one('SELECT account FROM m2p_keys WHERE pk = ?', [$q])['account'] ?? $q]);
        if (!$a) {
            throw new Fail(404, 'not_found');
        }
        $id = $a['id'];
        $out = [
            'account' => $this->view($a), 'bannedUntil' => $this->isBanned($a) ? (int) ($a['banned_until'] ?? 0) : null, 'mutedUntil' => (int) ($a['muted_until'] ?? 0) > $this->now() ? (int) $a['muted_until'] : null,
            'balances' => $this->economy()->assets($id, null, 1)['balances'], 'items' => $this->economy()->itemsOf($id),
        ];
        return array_intersect(['*', 'judge'], $may)
            ? $out + ['reports' => $this->justice()->about($id), 'verdicts' => array_map(static fn ($v) => Hub\Justice::view($v), $this->justice()->list($id, false))]
            : $out;
    }

    /**
     * The accounts, the newest first, a page at a time (`after` = the `next` of the page before):
     * those whose email, id or character's name starts with `q`, or with that device key; and of
     * them (`is`) those with a role, banned or muted.
     */
    private function adminAccounts(array $c): array
    {
        [$raw, $is, $after] = array_map(static fn ($k) => (string) ($c['query'][$k] ?? ''), ['q', 'is', 'after']);
        $this->staff($c, 'accounts', ...($is === 'roles' ? ['roles'] : []));
        $limit = min(100, max(1, self::qInt($c['query'], 'limit', 50)));
        $t = $this->now();
        $which = ['' => ['1 = 1', []], 'roles' => ["a.roles > ''", []], 'banned' => ['a.banned = 1 AND (a.banned_until = 0 OR a.banned_until > ?)', [$t]], 'muted' => ['a.muted_until > ?', [$t]]][$is] ?? null;
        if (!mb_check_encoding($raw, 'UTF-8') || mb_strlen($raw) > 254 || preg_match('/[\0\x{FFFD}]/u', $raw) || !$which || ($after !== '' && !preg_match('/^(\d{1,15})\.([\w-]{1,36})$/D', $after, $from))) {
            throw new Fail(400, 'bad_request');
        }
        [$where, $args] = $which;
        $found = '';
        $q = strtolower(trim($raw));
        if ($q !== '') {
            // From `q` to the last text that starts with it: a range, which every database takes from its index. (Joined: MariaDB would look
            // through an `IN (… UNION …)` again for each account.)
            $to = static fn (string $s): array => [$s, $s . "\u{10FFFF}"];
            $found = ' JOIN (SELECT id FROM m2p_accounts WHERE email >= ? AND email < ? UNION SELECT id FROM m2p_accounts WHERE id >= ? AND id < ?'
                . ' UNION SELECT account FROM m2p_characters WHERE lname >= ? AND lname < ? UNION SELECT account FROM m2p_keys WHERE pk = ?) f ON f.id = a.id';
            $args = [...$to($q), ...$to($q), ...$to(mb_strtolower($q)), $q, ...$args];
        }
        if (isset($from[2])) {
            $where .= ' AND (a.created < ? OR (a.created = ? AND a.id < ?))';
            array_push($args, (int) $from[1], (int) $from[1], $from[2]);
        }
        $rows = $this->db->all("SELECT a.* FROM m2p_accounts a$found WHERE $where ORDER BY a.created DESC, a.id DESC LIMIT " . ($limit + 1), $args);
        $more = count($rows) > $limit;
        $rows = array_slice($rows, 0, $limit);
        $names = [];
        if ($rows) {
            foreach ($this->db->all('SELECT account, name FROM m2p_characters WHERE account IN (' . implode(', ', array_fill(0, count($rows), '?')) . ') ORDER BY account, pos', array_column($rows, 'id')) as $r) {
                $names[$r['account']][] = $r['name'];
            }
        }
        $last = end($rows);
        return [
            'accounts' => array_map(function (array $a) use ($names, $t): array {
                $roles = self::rolesOf($a);
                sort($roles, SORT_STRING);
                return [
                    'id' => $a['id'], 'email' => $a['email'], 'created' => (int) $a['created'], 'guest' => (int) $a['guest'] === 1, 'roles' => $roles, 'characters' => $names[$a['id']] ?? [],
                    'bannedUntil' => $this->bannedRow($a) ? (int) $a['banned_until'] : null, 'mutedUntil' => (int) $a['muted_until'] > $t ? (int) $a['muted_until'] : null,
                ];
            }, $rows),
            'next' => $more && $last ? $last['created'] . '.' . $last['id'] : null,
        ];
    }

    /** The roles this hub knows, and what each may do. */
    private function adminRoleList(array $c): array
    {
        $this->staff($c, 'roles');
        return ['roles' => (object) array_map(array_values(...), array_filter((array) $this->cfg['staff_roles'], is_array(...)))];
    }

    /** @return list<string> */
    private function permsOf(array $roles): array
    {
        $out = [];
        foreach ($roles as $r) {
            if (is_array($this->cfg['staff_roles'][$r] ?? null)) {
                array_push($out, ...$this->cfg['staff_roles'][$r]);
            }
        }
        return $out;
    }

    /** Only a full admin acts on another member of staff (a moderator cannot ban an admin). */
    private function staffTarget(array $who, mixed $id): array
    {
        $a = $this->db->one('SELECT * FROM m2p_accounts WHERE id = ?', [self::str($id, 36)]) ?? throw new Fail(404, 'not_found');
        if (!$who['all'] && $this->permsOf(self::rolesOf($a))) {
            throw new Fail(403, 'forbidden');
        }
        return $a;
    }

    private function staffLog(array $who, string $action, string $target, mixed $detail = ''): void
    {
        $d = is_string($detail) ? $detail : Canonical::encode(self::toObj($detail));
        $this->db->run('INSERT INTO m2p_staff_log (at, actor, action, target, detail) VALUES (?, ?, ?, ?, ?)', [$this->now(), $who['actor'], $action, $target, mb_substr($d, 0, 512)]);
        if (random_int(0, 99) === 0) {
            $max = (int) ($this->db->one('SELECT MAX(id) AS m FROM m2p_staff_log')['m'] ?? 0);
            $this->db->run('DELETE FROM m2p_staff_log WHERE id <= ?', [$max - 1000]);
        }
    }

    /** Ends the account's sessions (and its edge pass) and frees its seats (it can sign in again unless banned). */
    private function kickAccount(string $id): void
    {
        $this->db->run('UPDATE m2p_accounts SET sv = sv + 1 WHERE id = ?', [$id]);
        $this->db->run('DELETE FROM m2p_seats WHERE account = ?', [$id]);
    }

    private function adminBan(array $c): array
    {
        $who = $this->staff($c, 'ban');
        $b = $this->json($c);
        if (!is_bool($b->banned ?? null)) {
            throw new Fail(400, 'bad_request');
        }
        $until = property_exists($b, 'until') ? self::int($b->until) : 0;
        if ($until < 0 || ($b->banned && property_exists($b, 'until') && $until <= $this->now())) {
            throw new Fail(400, 'bad_request');
        }
        $a = $this->staffTarget($who, $b->accountId ?? null);
        $id = $a['id'];
        $this->setBan($who, $id, $b->banned, $b->banned ? $until : 0);
        return $this->view($this->db->one('SELECT * FROM m2p_accounts WHERE id = ?', [$id]));
    }

    private function adminMute(array $c): array
    {
        $who = $this->staff($c, 'mute');
        $b = $this->json($c);
        $until = self::int($b->until ?? null);
        if ($until < 0) {
            throw new Fail(400, 'bad_request');
        }
        $a = $this->staffTarget($who, $b->accountId ?? null);
        $muted = $until > $this->now() ? $until : 0;
        $this->db->run('UPDATE m2p_accounts SET muted_until = ? WHERE id = ?', [$muted, $a['id']]);
        $this->staffLog($who, $muted ? 'mute' : 'unmute', $a['id'], (string) $until);
        return ['id' => $a['id'], 'mutedUntil' => $muted];
    }

    private function adminKick(array $c): array
    {
        $who = $this->staff($c, 'kick');
        $b = $this->json($c);
        $a = $this->staffTarget($who, $b->accountId ?? null);
        $this->kickAccount($a['id']);
        $this->staffLog($who, 'kick', $a['id']);
        return ['ok' => true];
    }

    private function adminRoles(array $c): array
    {
        $who = $this->staff($c, 'roles');
        $b = $this->json($c);
        $id = self::str($b->accountId ?? null, 36);
        if (!is_array($b->roles ?? null) || count($b->roles) > 8) {
            throw new Fail(400, 'bad_request');
        }
        $roles = array_map(fn ($r) => self::match(self::ROLE, $r), $b->roles);
        $roles = array_values(array_unique($roles));
        sort($roles, SORT_STRING);
        $this->staffTarget($who, $id); // only a full admin changes another member of staff
        if (!$who['all']) {
            // Nobody hands out more than they have: every permission of the new roles must be the caller's own.
            $mine = $this->permsOf(self::rolesOf($this->db->one('SELECT roles FROM m2p_accounts WHERE id = ?', [$who['actor']]) ?? []));
            if (array_diff($this->permsOf($roles), $mine)) {
                throw new Fail(403, 'forbidden');
            }
        }
        $this->db->run('UPDATE m2p_accounts SET roles = ? WHERE id = ?', [implode(',', $roles), $id]);
        $this->kickAccount($id); // the new roles count from the next sign-in
        $this->staffLog($who, 'roles', $id, implode(',', $b->roles));
        return $this->view($this->db->one('SELECT * FROM m2p_accounts WHERE id = ?', [$id]));
    }

    private function adminFlags(array $c): array
    {
        $this->staff($c, 'flags');
        $rows = $this->db->all('SELECT account, kind, detail, at FROM m2p_flags ORDER BY id DESC LIMIT 500');
        return ['flags' => array_map(static fn ($r) => ['account' => $r['account'], 'kind' => $r['kind'], 'detail' => $r['detail'], 'at' => (int) $r['at']], $rows)];
    }

    /**
     * Who is online on this hub: every player present in a room, by room and key, a page at a time
     * (`after` = the `next` of the previous page). The work is done only when staff ask.
     */
    private function adminOnline(array $c): array
    {
        $this->staff($c, 'flags');
        $q = $c['query'];
        $limit = min(1000, max(1, self::qInt($q, 'limit', 500)));
        $after = $q['after'] ?? '';
        if (!is_string($after) || strlen($after) > 129) {
            throw new Fail(400, 'bad_request');
        }
        $cut = strrpos($after, '/'); // '/' is in no room name
        [$ar, $ap] = $after === '' || $cut === false ? ['', ''] : [substr($after, 0, $cut), substr($after, $cut + 1)];
        $t = $this->now();
        $total = (int) $this->db->one('SELECT COUNT(*) AS n FROM m2p_presence WHERE expires >= ?', [$t])['n'];
        $rows = $this->db->all(
            'SELECT p.room, p.peer, p.info, k.account, a.guest FROM m2p_presence p LEFT JOIN m2p_keys k ON k.pk = p.peer LEFT JOIN m2p_accounts a ON a.id = k.account'
            . ' WHERE p.expires >= ? AND (p.room > ? OR (p.room = ? AND p.peer > ?)) ORDER BY p.room, p.peer LIMIT ' . ($limit + 1),
            [$t, $ar, $ar, $ap]
        );
        $more = count($rows) > $limit;
        $rows = array_slice($rows, 0, $limit);
        $last = end($rows);
        return [
            'total' => $total,
            'players' => array_map(static fn ($r) => [
                'room' => (string) $r['room'], 'peer' => (string) $r['peer'], 'account' => $r['account'] === null ? null : (string) $r['account'],
                'guest' => (int) ($r['guest'] ?? 0) === 1, 'info' => (string) $r['info'],
            ], $rows),
            'next' => $more && $last ? $last['room'] . '/' . $last['peer'] : null,
        ];
    }

    /** What staff did, newest first. */
    private function adminLog(array $c): array
    {
        $this->staff($c, 'flags');
        $rows = $this->db->all('SELECT at, actor, action, target, detail FROM m2p_staff_log ORDER BY id DESC LIMIT 500');
        return ['log' => array_map(static fn ($r) => ['at' => (int) $r['at'], 'actor' => $r['actor'], 'action' => $r['action'], 'target' => $r['target'], 'detail' => $r['detail']], $rows)];
    }
}
