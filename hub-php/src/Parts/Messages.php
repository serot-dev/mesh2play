<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub\Parts;

use Mesh2Play\Hub\Fail;

/**
 * Messages: to a friend, your guild, your party, or a public channel; kept for their readers.
 * 500 characters, 30 days, 200 per box, 30 a minute per sender. Same rules as the Node hub.
 */
trait Messages
{
    public const UNSAFE_TEXT = '/[\x{0000}-\x{001F}\x{007F}-\x{009F}\x{200B}\x{2028}\x{2029}\x{202A}-\x{202E}\x{2066}-\x{2069}\x{FEFF}]/u';

    /** @return list<array{0:string,1:string,2:callable}> */
    private function messagesRoutes(): array
    {
        return [
            ['POST', '/messages', fn ($c) => $this->messageSend($c)],
            ['GET', '/messages', fn ($c) => $this->messageList($c)],
        ];
    }

    /** Text that may be left empty. */
    private static function optionalText(mixed $t, int $max): string
    {
        if ($t === null) {
            return '';
        }
        return is_string($t) && strlen($t) <= 16000 && trim((string) preg_replace(self::UNSAFE_TEXT, ' ', $t), ' ') === '' ? '' : self::cleanText($t, $max);
    }

    /** Chat limits (option `chat_limits`, as the Node hub's `chatLimits`). */
    private function chatLimit(string $k): int
    {
        [$def, $max] = ['maxLength' => [500, 4000], 'perMinute' => [30, 10000], 'keep' => [200, 2000], 'keepDays' => [30, 365]][$k];
        $v = $this->cfg['chat_limits'][$k] ?? $def;
        if (!is_int($v) || $v < 1 || $v > $max) {
            throw new \RuntimeException('Invalid chat_limits');
        }
        return $v;
    }

    /** Text people will read: control and direction characters become spaces, outer spaces go, 1–$max characters. */
    private static function cleanText(mixed $t, int $max): string
    {
        if (!is_string($t) || strlen($t) > 4000 * 4) {
            throw new Fail(400, 'bad_request');
        }
        // ZWJ/ZWNJ and the left/right marks stay (Persian, Indic conjuncts, emoji such as 👨‍👩‍👧), as in Node.
        $c = preg_replace(self::UNSAFE_TEXT, ' ', $t);
        $c = $c === null ? '' : preg_replace('/^ +| +$/D', '', $c);
        if ($c === '' || mb_strlen($c, 'UTF-8') > $max) {
            throw new Fail(400, 'bad_request');
        }
        return $c;
    }

    private function mailView(array $m): array
    {
        $where = match (true) {
            $m['to_acc'] !== null => ['to' => $m['to_acc']],
            $m['guild'] !== null => ['guild' => $m['guild']],
            $m['party'] !== null => ['party' => $m['party']],
            default => ['channel' => $m['channel']],
        };
        return ['id' => (int) $m['id'], 'from' => $m['sender']] + $where + ['text' => $m['text'], 'at' => (int) $m['at']];
    }

    /** Public chat channels this hub offers (config `chat_channels`, default ['global']). */
    private function channels(): array
    {
        return array_values((array) ($this->cfg['chat_channels'] ?? ['global']));
    }

    /** To a friend, your guild, your party, or a public channel. */
    private function messageSend(array $c): array
    {
        $a = $this->authed($c);
        $b = $this->json($c);
        if ((int) ($a['muted_until'] ?? 0) > $this->now()) {
            throw new Fail(403, 'muted');
        }
        $text = self::cleanText($b->text ?? null, $this->chatLimit('maxLength'));
        $given = array_values(array_filter(['to', 'guild', 'party', 'channel'], fn ($f) => property_exists($b, $f)));
        if (count($given) !== 1) {
            throw new Fail(400, 'bad_request'); // exactly one
        }
        $f = $given[0];
        $v = $b->$f;
        if (($f === 'to' && (!is_string($v) || strlen($v) > 36)) || (($f === 'guild' || $f === 'party') && $v !== true) || ($f === 'channel' && (!is_string($v) || strlen($v) > 32))) {
            throw new Fail(400, 'bad_request');
        }
        $g = $this->db->one('SELECT guild FROM m2p_guild_members WHERE account = ?', [$a['id']]);
        $p = $this->db->one('SELECT party FROM m2p_party_members WHERE account = ?', [$a['id']]);
        // Not a friend looks like an unknown account, as everywhere else.
        $missing = match ($f) {
            'to' => $this->friendStatus($a['id'], $v) !== 'friends',
            'guild' => !$g,
            'party' => !$p,
            'channel' => !in_array($v, $this->channels(), true),
        };
        if ($missing) {
            throw new Fail(404, 'not_found');
        }
        $t = $this->now();
        [$col, $val] = match ($f) {
            'to' => ['to_acc', $v],
            'guild' => ['guild', $g['guild']],
            'party' => ['party', $p['party']],
            'channel' => ['channel', $v],
        };
        return $this->db->tx(function () use ($a, $t, $col, $val, $text) {
            // Lock the sender first: requests sent at once are counted one after another.
            $this->db->lockRows('m2p_accounts', 'id', [$a['id']]);
            $this->db->run('DELETE FROM m2p_messages WHERE at <= ?', [$t - $this->chatLimit('keepDays') * 86400000]);
            if ((int) $this->db->one('SELECT COUNT(*) AS n FROM m2p_messages WHERE sender = ? AND at > ?', [$a['id'], $t - 60000])['n'] >= $this->chatLimit('perMinute')) {
                throw new Fail(429, 'rate_limited');
            }
            $this->db->run("INSERT INTO m2p_messages (sender, $col, text, at) VALUES (?, ?, ?, ?)", [$a['id'], $val, $text, $t]);
            $id = (int) $this->db->pdo->lastInsertId();
            // Keep the newest 200 of that box.
            $edge = $this->db->one("SELECT id FROM m2p_messages WHERE $col = ? ORDER BY id DESC LIMIT 1 OFFSET " . $this->chatLimit('keep'), [$val]);
            if ($edge) {
                $this->db->run("DELETE FROM m2p_messages WHERE $col = ? AND id <= ?", [$val, (int) $edge['id']]);
            }
            return ['id' => $id];
        });
    }

    /**
     * Messages to me, my guild and my party, and the public `channels` I ask for, after `after`,
     * oldest first (100 at most). Lines from players I blocked are left out.
     */
    private function messageList(array $c): array
    {
        $a = $this->authed($c);
        $q = $c['query'];
        $after = max(0, self::qInt($q, 'after', 0));
        $raw = $q['channels'] ?? '';
        if (!is_string($raw) || strlen($raw) > 300) {
            throw new Fail(400, 'bad_request');
        }
        $asked = array_values(array_unique(array_filter(explode(',', $raw), fn ($x) => $x !== '')));
        if (count(array_filter(explode(',', $raw), fn ($x) => $x !== '')) > 8 || array_diff($asked, $this->channels())) {
            throw new Fail(400, 'bad_request');
        }
        $g = $this->db->one('SELECT guild FROM m2p_guild_members WHERE account = ?', [$a['id']]);
        $p = $this->db->one('SELECT party FROM m2p_party_members WHERE account = ?', [$a['id']]);
        $in = $asked ? implode(',', array_fill(0, count($asked), '?')) : "''";
        $rows = $this->db->all(
            "SELECT * FROM m2p_messages m WHERE (to_acc = ? OR guild = ? OR party = ? OR channel IN ($in)) AND id > ? AND at > ?
             AND NOT EXISTS (SELECT 1 FROM m2p_friends f WHERE f.a = ? AND f.b = m.sender AND f.status = 'blocked') ORDER BY id LIMIT 100",
            [$a['id'], $g['guild'] ?? '', $p['party'] ?? '', ...$asked, $after, $this->now() - $this->chatLimit('keepDays') * 86400000, $a['id']],
        );
        $list = array_map(fn ($m) => $this->mailView($m), $rows);
        return ['messages' => $list, 'cursor' => $list ? end($list)['id'] : $after];
    }

    /** The newest message waiting for an account: to it, its guild or its party. */
    private function latestMail(string $id): int
    {
        return (int) ($this->db->one(
            'SELECT MAX(id) AS m FROM m2p_messages WHERE to_acc = ? OR guild = (SELECT guild FROM m2p_guild_members WHERE account = ?) OR party = (SELECT party FROM m2p_party_members WHERE account = ?)',
            [$id, $id, $id],
        )['m'] ?? 0);
    }
}
