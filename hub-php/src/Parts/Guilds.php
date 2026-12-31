<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub\Parts;

use Mesh2Play\Hub\Db;
use Mesh2Play\Hub\Fail;

/** Guilds: found, join, leave. */
trait Guilds
{
    /** @return list<array{0:string,1:string,2:callable}> */
    private function guildsRoutes(): array
    {
        return [
            ['POST', '/guilds', fn ($c) => $this->guildCreate($c)],
            ['POST', '/guilds/([\w-]{1,36})/join', fn ($c, $id) => $this->guildJoin($c, $id)],
            ['POST', '/guilds/([\w-]{1,36})/leave', fn ($c, $id) => $this->guildLeave($c, $id)],
            ['GET', '/guilds/([\w-]{1,36})', fn ($c, $id) => [$this->authed($c), $this->guildView($id)][1]],
        ];
    }

    private function guildOf(string $account): ?string
    {
        $g = $this->db->one('SELECT guild FROM m2p_guild_members WHERE account = ?', [$account]);
        return $g === null ? null : (string) $g['guild'];
    }

    /** Members a guild may have (`guild_max_members`, as `guildMaxMembers` in Node; 0 = no limit). */
    private function guildMax(): int
    {
        return max(0, (int) ($this->cfg['guild_max_members'] ?? 500));
    }

    private function guildView(string $id): array
    {
        $g = $this->db->one('SELECT * FROM m2p_guilds WHERE id = ?', [$id]) ?? throw new Fail(404, 'not_found');
        $members = array_column($this->db->all('SELECT account FROM m2p_guild_members WHERE guild = ? ORDER BY joined, account', [$id]), 'account');
        return ['id' => $g['id'], 'name' => $g['name'], 'owner' => $g['owner'], 'members' => $members];
    }

    private function guildCreate(array $c): array
    {
        $a = $this->member($c);
        $name = $this->displayName($c); // "  a" used to pass here (3 bytes before trimming)
        if ($this->db->one('SELECT 1 FROM m2p_guild_members WHERE account = ?', [$a['id']])
            || $this->db->one('SELECT 1 FROM m2p_guilds WHERE lname = ?', [mb_strtolower($name)])) {
            throw new Fail(409, 'conflict');
        }
        $id = $this->uuid();
        $this->db->tx(function () use ($id, $name, $a) {
            $this->db->run('INSERT INTO m2p_guilds (id, name, lname, owner, created) VALUES (?, ?, ?, ?, ?)', [$id, $name, mb_strtolower($name), $a['id'], $this->now()]);
            $this->db->run('INSERT INTO m2p_guild_members (account, guild, joined) VALUES (?, ?, ?)', [$a['id'], $id, $this->now()]);
        });
        return $this->guildView($id);
    }

    private function guildJoin(array $c, string $id): array
    {
        $a = $this->authed($c);
        return $this->db->tx(function () use ($a, $id) {
            // Locked so the last member leaving cannot delete the guild under a new member.
            $this->db->lockRows('m2p_guilds', 'id', [$id]);
            $g = $this->guildView($id);
            if ($this->db->one('SELECT 1 FROM m2p_guild_members WHERE account = ?', [$a['id']])) {
                throw new Fail(409, 'conflict');
            }
            if ($this->guildMax() > 0 && count($g['members']) >= $this->guildMax()) {
                throw new Fail(409, 'limit_reached');
            }
            try {
                $this->db->run('INSERT INTO m2p_guild_members (account, guild, joined) VALUES (?, ?, ?)', [$a['id'], $id, $this->now()]);
            } catch (\PDOException $e) {
                if (!Db::isUniqueViolation($e)) {
                    throw $e;
                }
                throw new Fail(409, 'conflict'); // joined another guild concurrently
            }
            return $this->guildView($id);
        });
    }

    private function guildLeave(array $c, string $id): array
    {
        $a = $this->authed($c);
        $this->db->tx(function () use ($a, $id) {
            // Read under the lock: two last members leaving at once must not leave an empty guild behind.
            $this->db->lockRows('m2p_guilds', 'id', [$id]);
            $g = $this->guildView($id);
            if (!in_array($a['id'], $g['members'], true)) {
                throw new Fail(409, 'conflict');
            }
            $this->db->run('DELETE FROM m2p_guild_members WHERE account = ?', [$a['id']]);
            $rest = array_values(array_diff($g['members'], [$a['id']]));
            if (!$rest) {
                $this->db->run('DELETE FROM m2p_guilds WHERE id = ?', [$id]);
                $this->db->run('DELETE FROM m2p_messages WHERE guild = ?', [$id]);
            } elseif ($g['owner'] === $a['id']) {
                $this->db->run('UPDATE m2p_guilds SET owner = ? WHERE id = ?', [$rest[0], $id]);
            }
        });
        return ['ok' => true];
    }
}
