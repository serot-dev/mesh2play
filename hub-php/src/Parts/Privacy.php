<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub\Parts;

use Mesh2Play\Hub;
use Mesh2Play\Hub\Fail;

/** Privacy (GDPR art. 15, 17 and 20): export and erase an account. */
trait Privacy
{
    /** @return list<array{0:string,1:string,2:callable}> */
    private function privacyRoutes(): array
    {
        return [
            ['GET', '/me/export', fn ($c) => $this->exportMe($c)],
            ['DELETE', '/me', fn ($c) => $this->deleteMe($c)],
        ];
    }

    private function exportMe(array $c): array
    {
        $a = $this->authed($c);
        $this->economy()->sweep();
        $save = $this->db->one('SELECT version, data FROM m2p_saves WHERE account = ?', [$a['id']]);
        $guild = $this->db->one('SELECT guild FROM m2p_guild_members WHERE account = ?', [$a['id']]);
        $ledger = $this->db->all('SELECT l.seq, l.receipt, r.body FROM m2p_ledger l JOIN m2p_receipts r ON r.id = l.receipt WHERE l.player = ? ORDER BY l.seq DESC LIMIT 10000', [$a['id']]);
        return [
            'exportedAt' => $this->now(),
            'account' => $this->view($a) + ['google' => $a['google_sub'] !== null],
            'save' => $save ? ['version' => (int) $save['version'], 'data' => json_decode($save['data'], false)] : null,
            'characters' => array_map(static fn ($r) => self::characterView($r) + ['save' => ['version' => (int) $r['version'], 'data' => $r['data'] === null ? null : json_decode($r['data'], false)]],
                $this->db->all('SELECT * FROM m2p_characters WHERE account = ? ORDER BY pos', [$a['id']])),
        ] + $this->economy()->exportAccount($a['id']) + [
            'friends' => $this->friendList($a['id'])['friends'],
            'guild' => $guild ? $this->guildView($guild['guild']) : null,
            'messages' => array_map(fn ($m) => $this->mailView($m), $this->db->all('SELECT * FROM m2p_messages WHERE sender = ? OR to_acc = ? ORDER BY id', [$a['id'], $a['id']])),
            'reports' => $this->justice()->by($a['id']),
            'verdicts' => array_map(static fn ($v) => Hub\Justice::view($v, true), $this->justice()->list($a['id'], false)),
            'shared' => $this->ownShared($a['id']),
            'ledger' => array_map(static fn ($l) => ['seq' => (int) $l['seq'], 'id' => $l['receipt'], 'receipt' => json_decode($l['body'], false)], array_reverse($ledger)),
        ];
    }

    /**
     * Erases an account's personal data and everything it holds (GDPR art. 17); the pseudonymous id
     * stays only in receipts and orders. Runs inside a transaction: `DELETE /me` and expired guests.
     */
    private function erase(string $id): void
    {
        $this->economy()->eraseAccount($id);
        $this->justice()->erase($id);
        $this->db->run('DELETE FROM m2p_claims WHERE account = ?', [$id]);
        // Leaderboards are public: scores under the account id or one of its keys go with it.
        $this->db->run('DELETE FROM m2p_boards WHERE player = ? OR player IN (SELECT pk FROM m2p_keys WHERE account = ?)', [$id, $id]);
        $this->db->run('DELETE FROM m2p_presence WHERE peer IN (SELECT pk FROM m2p_keys WHERE account = ?)', [$id]);
        $this->db->run('DELETE FROM m2p_keys WHERE account = ?', [$id]);
        $this->db->run('DELETE FROM m2p_saves WHERE account = ?', [$id]);
        $this->db->run('DELETE FROM m2p_characters WHERE account = ?', [$id]);
        $this->db->run('DELETE FROM m2p_friends WHERE a = ? OR b = ?', [$id, $id]);
        $this->db->run('DELETE FROM m2p_invites WHERE to_acc = ? OR from_acc = ?', [$id, $id]);
        $this->leaveParty($id);
        $this->unqueue($id);
        $h = bin2hex('player:' . $id);
        $this->db->run("DELETE FROM m2p_shared WHERE k LIKE ? OR k LIKE ?", [$h . ':%', $h . '3a%']);
        $this->db->run('DELETE FROM m2p_party_invites WHERE account = ?', [$id]);
        $this->db->run('DELETE FROM m2p_messages WHERE sender = ? OR to_acc = ?', [$id, $id]);
        $this->db->run('DELETE FROM m2p_seats WHERE account = ?', [$id]);
        $this->rooms()->erase($id);
        $g = $this->db->one('SELECT guild FROM m2p_guild_members WHERE account = ?', [$id]);
        if ($g) {
            $this->db->run('DELETE FROM m2p_guild_members WHERE account = ?', [$id]);
            $next = $this->db->one('SELECT account FROM m2p_guild_members WHERE guild = ? ORDER BY joined, account LIMIT 1', [$g['guild']]);
            if (!$next) {
                $this->db->run('DELETE FROM m2p_guilds WHERE id = ?', [$g['guild']]);
                $this->db->run('DELETE FROM m2p_messages WHERE guild = ?', [$g['guild']]);
            } else {
                $this->db->run('UPDATE m2p_guilds SET owner = ? WHERE id = ? AND owner = ?', [$next['account'], $g['guild'], $id]);
            }
        }
        $this->db->run('DELETE FROM m2p_loot_counts WHERE account = ?', [$id]);
        $this->db->run('DELETE FROM m2p_vouched WHERE account IN (?, ?)', [$id, self::scoreKey($id)]);
        $this->db->run('DELETE FROM m2p_offline WHERE account = ?', [$id]);
        // The pseudonymous id stays only in receipts and orders (fraud and accounting records).
        $this->db->run('DELETE FROM m2p_accounts WHERE id = ?', [$id]);
        $this->revoke($id);
    }

    private function deleteMe(array $c): array
    {
        $a = $this->authed($c);
        $b = $this->json($c);
        if (($b->confirm ?? null) !== 'DELETE') {
            throw new Fail(400, 'bad_request');
        }
        if ($a['hash'] !== null) {
            // Re-authenticate, under the same brake as a password change: a stolen session must
            // not be able to guess the password here without limit.
            $k = 'password:' . $a['id'];
            $this->throttle($k);
            if (!password_verify(self::str($b->password ?? '', 200), $a['hash'])) {
                throw new Fail(401, 'invalid_credentials');
            }
            $this->db->run('DELETE FROM m2p_throttle WHERE k = ?', [$k]);
        }
        $this->economy()->sweep();
        $this->db->tx(fn () => $this->erase($a['id']));
        return ['deleted' => true];
    }
}
