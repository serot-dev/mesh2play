<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub\Parts;

use Mesh2Play\Hub\Canonical;
use Mesh2Play\Hub\Db;
use Mesh2Play\Hub\Fail;

/**
 * Saves, and characters: several per account, each with its own name and save.
 * Several per account (`max_characters`, default 3), each with a hub-wide unique name and its
 * own save. Same rules as the Node hub.
 */
trait Characters
{
    /** @return list<array{0:string,1:string,2:callable}> */
    private function charactersRoutes(): array
    {
        return [
            ['GET', '/save', fn ($c) => $this->load($c)],
            ['PUT', '/save', fn ($c) => $this->save($c)],
            ['GET', '/characters', fn ($c) => $this->characters($c)],
            ['POST', '/characters', fn ($c) => $this->characterCreate($c)],
            ['POST', '/characters/([\w-]{1,36})/rename', fn ($c, $id) => $this->characterRename($c, $id)],
            ['DELETE', '/characters/([\w-]{1,36})', fn ($c, $id) => $this->characterDelete($c, $id)],
            ['GET', '/characters/([\w-]{1,36})/save', fn ($c, $id) => $this->characterLoad($c, $id)],
            ['PUT', '/characters/([\w-]{1,36})/save', fn ($c, $id) => $this->characterSave($c, $id)],
        ];
    }

    private function load(array $c): array
    {
        $a = $this->authed($c);
        $s = $this->db->one('SELECT version, data FROM m2p_saves WHERE account = ?', [$a['id']]);
        return $s ? ['version' => (int) $s['version'], 'data' => json_decode($s['data'], false)] : ['version' => 0, 'data' => null];
    }

    /** `{ version, data }` of a save write: [version read, data, data as stored] (64 KiB at most). */
    private function saveBody(array $c): array
    {
        $b = $this->json($c, 81920);
        $version = self::int($b->version ?? null);
        if ($version < 0) {
            throw new Fail(400, 'bad_request');
        }
        $data = property_exists($b, 'data') ? $b->data : null;
        $encoded = Canonical::encode($data);
        if (strlen($encoded) > 65536) {
            throw new Fail(413, 'too_large');
        }
        return [$version, $data, $encoded];
    }

    private function save(array $c): array
    {
        $a = $this->member($c);
        [$version, $data, $encoded] = $this->saveBody($c);
        return $this->db->tx(function () use ($a, $version, $data, $encoded) {
            $cur = $this->db->one('SELECT version FROM m2p_saves WHERE account = ?', [$a['id']]);
            if ((int) ($cur['version'] ?? 0) !== $version) {
                throw new Fail(409, 'conflict');
            }
            if ($cur) {
                $n = $this->db->run('UPDATE m2p_saves SET version = ?, data = ? WHERE account = ? AND version = ?', [$version + 1, $encoded, $a['id'], $version])->rowCount();
                if ($n !== 1) {
                    throw new Fail(409, 'conflict');
                }
            } else {
                try {
                    $this->db->run('INSERT INTO m2p_saves (account, version, data) VALUES (?, ?, ?)', [$a['id'], 1, $encoded]);
                } catch (\PDOException $e) {
                    if (Db::isUniqueViolation($e)) {
                        throw new Fail(409, 'conflict'); // another device saved first
                    }
                    throw $e;
                }
            }
            return ['version' => $version + 1, 'data' => $data];
        });
    }

    private function maxCharacters(): int
    {
        return min(100, max(1, (int) ($this->cfg['max_characters'] ?? 3)));
    }

    /** A guild or character name: 3–24 characters of letters, digits, spaces, `_` and `-` (as in the Node hub). */
    private function displayName(array $c): string
    {
        $name = trim(self::str($this->json($c)->name ?? null, 96, 3));
        // Latin, Greek and Cyrillic are not mixed in one name ("Аdmin" with a Cyrillic А looks like "Admin"), as in Node.
        $scripts = count(array_filter(['Latin', 'Greek', 'Cyrillic'], static fn ($sc) => preg_match('/\p{' . $sc . '}/u', $name) === 1));
        // Up to 3 combining marks per letter (Hindi, Bengali, Tamil, Arabic names), none after a Latin,
        // Greek or Cyrillic letter (those have precomposed forms: a second, look-alike "José"), as in Node.
        if (mb_strlen($name) < 3 || mb_strlen($name) > 24 || !preg_match('/^(?:\p{L}\p{M}{0,3}|[\p{N} _-])+$/uD', $name)
            || preg_match('/[\p{Latin}\p{Greek}\p{Cyrillic}]\p{M}/u', $name) || $scripts > 1) {
            throw new Fail(400, 'bad_request');
        }
        return $name;
    }

    private static function characterView(array $r): array
    {
        return ['id' => $r['id'], 'name' => $r['name'], 'created' => (int) $r['created']];
    }

    private function myCharacter(array $a, string $id): array
    {
        return $this->db->one('SELECT * FROM m2p_characters WHERE id = ? AND account = ?', [$id, $a['id']]) ?? throw new Fail(404, 'not_found');
    }

    private function characters(array $c): array
    {
        $a = $this->authed($c);
        $rows = $this->db->all('SELECT * FROM m2p_characters WHERE account = ? ORDER BY pos', [$a['id']]);
        return ['characters' => array_map(self::characterView(...), $rows), 'max' => $this->maxCharacters()];
    }

    private function characterCreate(array $c): array
    {
        $a = $this->authed($c);
        $name = $this->displayName($c);
        $id = bin2hex(random_bytes(8));
        $t = $this->now();
        $this->db->tx(function () use ($a, $name, $id, $t) {
            $this->db->lockRows('m2p_accounts', 'id', [$a['id']]); // before counting: two at once must not both fit
            if ((int) $this->db->one('SELECT COUNT(*) AS n FROM m2p_characters WHERE account = ?', [$a['id']])['n'] >= $this->maxCharacters()) {
                throw new Fail(409, 'limit_reached');
            }
            // The order they were made in (several can share a millisecond); the account is locked.
            $pos = (int) ($this->db->one('SELECT MAX(pos) AS m FROM m2p_characters WHERE account = ?', [$a['id']])['m'] ?? 0) + 1;
            $this->insertCharacterName(fn () => $this->db->run('INSERT INTO m2p_characters (id, account, name, lname, created, pos) VALUES (?, ?, ?, ?, ?, ?)', [$id, $a['id'], $name, mb_strtolower($name), $t, $pos]), $name);
        });
        return ['id' => $id, 'name' => $name, 'created' => $t];
    }

    /** Runs a write that sets a character name: a name already used (now, or by a racing request) is `name_taken`. */
    private function insertCharacterName(callable $write, string $name): void
    {
        $this->sweepGuests(); // expired guests let their names go first
        if ($this->db->one('SELECT 1 FROM m2p_characters WHERE lname = ?', [mb_strtolower($name)])) {
            throw new Fail(409, 'name_taken');
        }
        try {
            $write();
        } catch (\PDOException $e) {
            throw Db::isUniqueViolation($e) ? new Fail(409, 'name_taken') : $e;
        }
    }

    private function characterRename(array $c, string $id): array
    {
        $a = $this->authed($c);
        $name = $this->displayName($c);
        $ch = $this->myCharacter($a, $id);
        if ($ch['lname'] === mb_strtolower($name)) {
            $this->db->run('UPDATE m2p_characters SET name = ? WHERE id = ?', [$name, $id]); // only the case changes
        } else {
            $this->insertCharacterName(fn () => $this->db->run('UPDATE m2p_characters SET name = ?, lname = ? WHERE id = ?', [$name, mb_strtolower($name), $id]), $name);
        }
        return ['id' => $id, 'name' => $name, 'created' => (int) $ch['created']];
    }

    private function characterDelete(array $c, string $id): array
    {
        $a = $this->authed($c);
        $this->myCharacter($a, $id);
        $this->db->run('DELETE FROM m2p_characters WHERE id = ? AND account = ?', [$id, $a['id']]);
        return ['ok' => true];
    }

    private function characterLoad(array $c, string $id): array
    {
        $ch = $this->myCharacter($this->authed($c), $id);
        return ['version' => (int) $ch['version'], 'data' => $ch['data'] === null ? null : json_decode($ch['data'], false)];
    }

    private function characterSave(array $c, string $id): array
    {
        $a = $this->member($c);
        $this->myCharacter($a, $id);
        [$version, $data, $encoded] = $this->saveBody($c);
        $n = $this->db->run('UPDATE m2p_characters SET version = ?, data = ? WHERE id = ? AND account = ? AND version = ?', [$version + 1, $encoded, $id, $a['id'], $version])->rowCount();
        if ($n !== 1) {
            $this->myCharacter($a, $id); // deleted meanwhile: not_found
            throw new Fail(409, 'conflict');
        }
        return ['version' => $version + 1, 'data' => $data];
    }
}
