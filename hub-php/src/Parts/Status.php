<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub\Parts;

use Mesh2Play\Hub\Fail;

/** The hub's status: maintenance, the newest client version, and who gets in meanwhile. */
trait Status
{
    private ?array $statusCache = null;

    /** @return list<array{0:string,1:string,2:callable}> */
    private function statusRoutes(): array
    {
        return [
            ['GET', '/health', fn () => ['ok' => true, 'version' => 'v1', 'time' => $this->now(), 'st' => $this->status()['rev']]],
            ['GET', '/status', fn () => $this->publicStatus() + ['signIn' => ['guests' => is_array($this->cfg['guests'])] + ((string) $this->cfg['google_client_id'] === '' ? [] : ['google' => (string) $this->cfg['google_client_id']])]],
            ['POST', '/admin/status', fn ($c) => $this->adminStatus($c)],
        ];
    }

    private function status(): array
    {
        if ($this->statusCache === null) {
            // Every signed-in request needs it: with APCu it is read from memory, refreshed every 2 s
            // (a change made on this server is seen at once; on another server of the same hub within 2 s).
            $apcu = function_exists('apcu_fetch') && apcu_enabled();
            $key = 'm2p:status:' . md5((string) $this->cfg['secret']);
            $v = $apcu ? apcu_fetch($key) : false;
            if (!is_string($v)) {
                $v = $this->db->one("SELECT v FROM m2p_kv WHERE k = 'status'")['v'] ?? '';
                if ($apcu) {
                    apcu_store($key, (string) $v, 2);
                }
            }
            $this->statusCache = self::statusOf((string) $v);
        }
        return $this->statusCache;
    }

    private static function statusOf(string $json): array
    {
        $new = ['rev' => 0, 'maintenance' => false, 'message' => '', 'allowRoles' => ['admin', 'gm', 'moderator'], 'allowAccounts' => [], 'clientVersion' => '', 'published' => 0, 'bans' => 0];
        $s = json_decode($json, true);
        return array_intersect_key(is_array($s) ? $s : [], $new) + $new;
    }

    /** Changes the status, one at a time: `$change` gets it as it is now and gives it changed. */
    private function changeStatus(callable $change): void
    {
        $s = $this->db->tx(function () use ($change) {
            $this->db->upsert('m2p_kv', ['k' => 'status', 'v' => ''], ['k'], []);
            $s = $change(self::statusOf((string) $this->db->one("SELECT v FROM m2p_kv WHERE k = 'status'" . $this->db->forUpdate())['v']));
            $s['rev'] = (int) $s['rev'] + 1;
            $this->db->upsert('m2p_kv', ['k' => 'status', 'v' => json_encode($s)], ['k']);
            return $s;
        });
        $this->statusCache = $s;
        $this->forgetStatus();
    }

    /** The other processes read the status again. */
    private function forgetStatus(): void
    {
        if (function_exists('apcu_delete') && apcu_enabled()) {
            apcu_delete('m2p:status:' . md5((string) $this->cfg['secret']));
        }
    }

    private function publicStatus(): array
    {
        $s = $this->status();
        return ['rev' => (int) $s['rev'], 'maintenance' => (bool) $s['maintenance'], 'message' => $s['maintenance'] ? (string) $s['message'] : '', 'clientVersion' => (string) $s['clientVersion'], 'published' => (int) $s['published'], 'bans' => (int) $s['bans']];
    }

    /** During maintenance only allowed accounts and roles get in. */
    private function mayEnter(string $id, array $roles): bool
    {
        $s = $this->status();
        // Full admins (`*`) always get in: nobody can lock the admins out with maintenance.
        return !$s['maintenance'] || in_array($id, $s['allowAccounts'], true) || (bool) array_intersect($roles, $s['allowRoles'])
            || in_array('*', $this->permsOf($roles), true);
    }

    private function gate(array $a): void
    {
        // (Edge hubs go on: their players' games do, and wait there for it to end.)
        if (!$this->mayEnter($a['id'], self::rolesOf($a)) && !$this->isEdge($a['id'])) {
            throw new Fail(503, 'maintenance');
        }
    }

    /** Maintenance, the notice and the client version (see the Node hub's `/admin/status`). */
    private function adminStatus(array $c): array
    {
        $b = $this->json($c);
        if (!array_filter(['maintenance', 'message', 'allowRoles', 'allowAccounts', 'clientVersion'], fn ($k) => property_exists($b, $k))) {
            throw new Fail(400, 'bad_request');
        }
        $bool = fn ($k) => property_exists($b, $k) && !is_bool($b->$k) ? throw new Fail(400, 'bad_request') : null;
        $bool('maintenance');
        $message = !property_exists($b, 'message') ? null : ($b->message === '' ? '' : self::cleanText(self::str($b->message, 8000), 500));
        $list = function (string $k, int $max, callable $each) use ($b) {
            if (!property_exists($b, $k)) {
                return null;
            }
            if (!is_array($b->$k) || count($b->$k) > $max) {
                throw new Fail(400, 'bad_request');
            }
            return array_map($each, $b->$k);
        };
        $allowRoles = $list('allowRoles', 16, fn ($r) => self::match(self::ROLE, $r));
        $allowAccounts = $list('allowAccounts', 100, fn ($x) => self::str($x, 36));
        $version = property_exists($b, 'clientVersion') ? self::str($b->clientVersion, 32) : null;
        if ($version !== null && $version !== '' && !preg_match('/^[0-9A-Za-z._+-]{1,32}$/D', $version)) {
            throw new Fail(400, 'bad_request');
        }
        $who = $this->staff($c, 'maintenance');
        $change = array_filter(['maintenance' => $b->maintenance ?? null, 'message' => $message, 'allowRoles' => $allowRoles, 'allowAccounts' => $allowAccounts, 'clientVersion' => $version], static fn ($v) => $v !== null);
        $this->changeStatus(static fn ($s) => $change + $s);
        $this->staffLog($who, 'status', '', $b);
        return $this->publicStatus();
    }
}
