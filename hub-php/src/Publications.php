<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub;

/**
 * What the staff publishes: news, events, settings and notices, in one signed document, with the
 * same rules as the Node hub (`publications.ts`, which says why).
 */
final class Publications
{
    /** Limits shared with the Node hub (`PUBLICATION_RULES`). */
    public const ID = '/^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/D';
    public const TYPES = ['news', 'event', 'config', 'notice'];
    public const LEAD_MS = 60000;
    public const AHEAD_MS = 3600000;
    public const BEHIND_MS = 600000;
    public const TITLE = 200;
    public const BODY = 4000;
    public const LANGUAGES = 40;
    public const BYTES = 16384;
    public const TOTAL = 131072;
    public const KEPT = 200;

    public function __construct(private readonly Db $db)
    {
    }

    /** When it starts, changes or ends at the earliest if it is said now. */
    public static function soonest(string $type, int $now): int
    {
        return $now + ($type === 'event' || $type === 'config' ? self::LEAD_MS : 0);
    }

    /**
     * What the staff sent, checked and with its texts cleaned; throws 400 if something is not right.
     * @return \stdClass a publication without its version, and `from` only if it was given
     */
    public static function read(\stdClass $b): \stdClass
    {
        $p = new \stdClass();
        foreach (array_keys(get_object_vars($b)) as $k) {
            self::need(in_array($k, ['id', 'type', 'from', 'until', 'audience', 'title', 'body', 'content', 'gift'], true));
        }
        self::need(is_string($b->id ?? null) && preg_match(self::ID, $b->id) && in_array($b->type ?? null, self::TYPES, true));
        [$p->id, $p->type] = [$b->id, $b->type];
        foreach (['from', 'until'] as $k) {
            if (property_exists($b, $k)) {
                self::need(is_int($b->$k) && $b->$k >= 0 && $b->$k <= 9007199254740991);
                $p->$k = $b->$k;
            }
        }
        if (property_exists($b, 'audience')) {
            $a = self::audience($b->audience);
            if (get_object_vars($a)) {
                $p->audience = $a;
            }
        }
        foreach (['title' => self::TITLE, 'body' => self::BODY] as $k => $max) {
            if (property_exists($b, $k)) {
                $t = self::texts($b->$k, $max, $k === 'body');
                if ($t !== '') {
                    $p->$k = $t;
                }
            }
        }
        foreach (['content', 'gift'] as $k) {
            if (property_exists($b, $k)) {
                self::need($b->$k instanceof \stdClass);
                $p->$k = $b->$k;
            }
        }
        return $p;
    }

    private static function need(mixed $ok): void
    {
        if (!$ok) {
            throw new Fail(400, 'bad_request');
        }
    }

    private static function audience(mixed $a): \stdClass
    {
        self::need($a instanceof \stdClass);
        foreach (get_object_vars($a) as $k => $v) {
            if ($k === 'percent') {
                self::need((is_int($v) || is_float($v)) && $v >= 0 && $v <= 100);
                continue;
            }
            self::need(in_array($k, ['languages', 'devices', 'versions', 'roles', 'worlds', 'tags'], true) && is_array($v) && $v && count($v) <= ($k === 'devices' ? 3 : 50));
            foreach ($v as $x) {
                self::need(is_string($x) && ($k === 'devices' ? in_array($x, ['phone', 'tablet', 'computer'], true) : $x !== '' && mb_strlen($x, 'UTF-8') <= 64));
            }
        }
        return $a;
    }

    /** A text for players, in one language or several, cleaned as chat is (a body keeps its lines); '' if empty. */
    private static function texts(mixed $t, int $max, bool $lines): string|\stdClass
    {
        if (!$t instanceof \stdClass) {
            return self::text($t, $max, $lines);
        }
        $all = get_object_vars($t);
        self::need(count($all) <= self::LANGUAGES);
        foreach ($all as $k => $x) {
            self::need(preg_match('/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}$/D', (string) $k));
            $t->$k = self::text($x, $max, $lines);
            self::need($t->$k !== '');
        }
        return $all ? $t : '';
    }

    private static function text(mixed $t, int $max, bool $lines): string
    {
        self::need(is_string($t) && mb_strlen($t, 'UTF-8') <= $max * 4);
        $rows = $lines ? explode("\n", (string) preg_replace('/\r\n?/', "\n", $t)) : [$t];
        $all = trim(implode("\n", array_map(static fn ($l) => trim((string) preg_replace(App::UNSAFE_TEXT, ' ', $l), ' '), $rows)), "\n");
        self::need(mb_strlen($all, 'UTF-8') <= $max);
        return $all;
    }

    /** A publication as it is in the document. */
    private static function view(array $r): \stdClass
    {
        $p = json_decode($r['body'], false);
        [$p->id, $p->version, $p->type, $p->from] = [$r['id'], (int) $r['version'], $r['type'], (int) $r['from_at']];
        if ((int) $r['until_at']) {
            $p->until = (int) $r['until_at'];
        }
        return $p;
    }

    /** @return list<\stdClass> every version kept, in the order they start */
    public function all(): array
    {
        return array_map(self::view(...), $this->db->all('SELECT * FROM m2p_publications ORDER BY from_at, id, version'));
    }

    /** Its newest version. */
    public function last(string $id): ?\stdClass
    {
        $r = $this->db->one('SELECT * FROM m2p_publications WHERE id = ? ORDER BY version DESC LIMIT 1', [$id]);
        return $r ? self::view($r) : null;
    }

    /** The one of that id going on now. */
    public function now(string $id, int $now): ?\stdClass
    {
        $r = $this->db->one('SELECT * FROM m2p_publications WHERE id = ? AND from_at <= ? AND (until_at = 0 OR until_at > ?)', [$id, $now, $now]);
        return $r ? self::view($r) : null;
    }

    /** Adds one, or a new version of it: the one before goes on until this one starts. */
    public function publish(\stdClass $p): void
    {
        $this->withdraw($p->id, $p->from);
        $rest = clone $p;
        unset($rest->id, $rest->version, $rest->type, $rest->from, $rest->until);
        $this->db->run('INSERT INTO m2p_publications (id, version, type, from_at, until_at, body) VALUES (?, ?, ?, ?, ?, ?)', [$p->id, $p->version, $p->type, $p->from, $p->until ?? 0, Canonical::encode($rest)]);
        $over = (int) $this->db->one('SELECT COUNT(*) AS n FROM m2p_publications')['n'] - self::KEPT;
        if ($over > 0) {
            foreach ($this->db->all("SELECT id, version FROM m2p_publications ORDER BY CASE WHEN until_at = 0 THEN 1 ELSE 0 END, until_at, from_at, id, version LIMIT $over") as $r) {
                $this->db->run('DELETE FROM m2p_publications WHERE id = ? AND version = ?', [$r['id'], $r['version']]);
            }
        }
    }

    /** Ends one as soon as it may; one that has not started by then goes. */
    public function withdraw(string $id, int $at): bool
    {
        $n = $this->db->run('DELETE FROM m2p_publications WHERE id = ? AND from_at >= ?', [$id, $at])->rowCount();
        return $n + $this->db->run('UPDATE m2p_publications SET until_at = ? WHERE id = ? AND (until_at = 0 OR until_at > ?)', [$at, $id, $at])->rowCount() > 0;
    }

    /** What the signed document holds now, and when something else will be in it. */
    public function document(int $now): \stdClass
    {
        $list = [];
        $next = PHP_INT_MAX;
        foreach ($this->all() as $p) {
            if (isset($p->until) && $p->until <= $now - self::BEHIND_MS) {
                continue;
            }
            if ($p->from - self::AHEAD_MS <= $now) {
                $list[] = $p;
            } else {
                $next = min($next, $p->from - self::AHEAD_MS);
            }
        }
        return (object) (['list' => $list] + ($next < PHP_INT_MAX ? ['next' => $next] : []));
    }

    /** Whether the hub knows it is for that account: its roles and its share (the rest is the player's word). */
    public static function isFor(\stdClass $p, string $account, array $roles): bool
    {
        $a = $p->audience ?? new \stdClass();
        return (!isset($a->roles) || array_intersect($a->roles, $roles)) && (!isset($a->percent) || self::share($p->id, $account) < $a->percent);
    }

    /** Where an account falls between 0 and 100 for a publication: always the same place. */
    private static function share(string $id, string $account): float
    {
        return hexdec(substr(hash('sha256', "m2p.share|$id|$account"), 0, 8)) / 4294967296 * 100;
    }
}
