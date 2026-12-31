<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub\Parts;

use Mesh2Play\Hub\TurnProvider;

/** STUN and TURN for the players, and the edge hubs. */
trait Ice
{
    private const ICE_URL = '/^(stun|stuns|turn|turns):\S{1,250}$/D';

    /** Free public STUN servers: the default list of both hubs (HubOptions.iceServers). */
    public const DEFAULT_ICE = [
        ['urls' => ['stun:stun.cloudflare.com:3478']],
        ['urls' => ['stun:stun.l.google.com:19302']],
    ];

    /** Problems already written to the error log by this process (each once, not on every request). */
    private static array $iceLogged = [];

    private ?array $edges = null;

    /** @return list<array{0:string,1:string,2:callable}> */
    private function iceRoutes(): array
    {
        return [
            ['GET', '/ice', fn ($c) => $this->ice($c)],
        ];
    }

    /**
     * STUN/TURN settings, checked on every request (PHP has no start-up). A part that is wrong is left
     * out and written once to the error log, and the hub goes on: a typo in an optional TURN used to
     * stop every request, logins and saves included. Wrong `ice_servers` fall back to the free public
     * STUN servers.
     */
    private function checkIce(): void
    {
        $drop = function (string $key, string $why, $fallback): void {
            $this->cfg[$key] = $fallback;
            if (!isset(self::$iceLogged[$key])) {
                self::$iceLogged[$key] = true;
                error_log("Mesh2Play hub: $why. Left out until config.php is fixed; the hub goes on without it.");
            }
        };
        foreach ((array) $this->cfg['ice_servers'] as $s) {
            $urls = (array) ($s['urls'] ?? []);
            if (!$urls || array_filter($urls, fn ($u) => !is_string($u) || !preg_match(self::ICE_URL, $u))) {
                $drop('ice_servers', 'ice_servers: each url must start with stun:, stuns:, turn: or turns:', self::DEFAULT_ICE);
                break;
            }
        }
        $turn = $this->cfg['turn'];
        if ($turn !== null) {
            $urls = (array) ($turn['urls'] ?? []);
            if (!$urls || array_filter($urls, fn ($u) => !is_string($u) || !preg_match('/^turns?:/', $u) || !preg_match(self::ICE_URL, $u))
                || strlen((string) ($turn['secret'] ?? '')) < 16) {
                $drop('turn', 'turn: urls must start with turn: or turns:, and the secret needs at least 16 characters', null);
            }
        }
        if ($this->cfg['turn_provider'] !== null) {
            try {
                TurnProvider::check((array) $this->cfg['turn_provider']);
            } catch (\RuntimeException $e) {
                $drop('turn_provider', $e->getMessage(), null);
            }
        }
    }

    /** @return array<string, array{url: string, key: string, region?: string}> the edge hubs by key; a wrong one is left out and logged once. */
    private function edges(): array
    {
        if ($this->edges === null) {
            $this->edges = [];
            foreach ((array) $this->cfg['edges'] as $a) {
                $url = is_array($a) ? ($a['url'] ?? null) : null;
                $key = is_array($a) ? ($a['key'] ?? null) : null;
                if (!is_string($url) || !preg_match('/^(https?|wss?):\/\/[^\s"<>]{1,250}$/D', $url) || !is_string($key) || !preg_match('/^[0-9a-f]{64}$/D', $key)) {
                    if (!isset(self::$iceLogged['edges'])) {
                        self::$iceLogged['edges'] = true;
                        error_log('Mesh2Play hub: edges: each one needs its url (https:// or wss://) and its key (64 hex characters). A wrong one is left out until config.php is fixed.');
                    }
                    continue;
                }
                $this->edges[$key] = ['url' => $url, 'key' => $key] + (($a['region'] ?? '') !== '' ? ['region' => mb_substr((string) $a['region'], 0, 32)] : []);
            }
        }
        return $this->edges;
    }

    /**
     * GET /v1/ice: the STUN/TURN servers for the game's direct connections (HubOptions.iceServers,
     * turn, turnProvider). A TURN with `turn` gets coturn's time-limited credentials: user
     * `<expiry>:<account>`, password base64(HMAC-SHA1(secret, user)); `turn_provider` adds the
     * provider's, per account (see TurnProvider).
     */
    private function ice(array $c): array
    {
        $a = $this->authed($c);
        $out = [];
        foreach ((array) $this->cfg['ice_servers'] as $s) {
            $e = ['urls' => array_values((array) $s['urls'])];
            if (isset($s['username'])) {
                $e['username'] = (string) $s['username'];
            }
            if (isset($s['credential'])) {
                $e['credential'] = (string) $s['credential'];
            }
            $out[] = $e;
        }
        $turn = $this->cfg['turn'];
        $ttl = 0;
        if ($turn !== null) {
            $ttl = max(60, min(7 * 86400, (int) ($turn['ttl'] ?? 43200)));
            $user = (intdiv($this->now(), 1000) + $ttl) . ':' . $a['id'];
            $out[] = [
                'urls' => array_values((array) $turn['urls']),
                'username' => $user,
                'credential' => base64_encode(hash_hmac('sha1', $user, (string) $turn['secret'], true)),
            ];
        }
        if ($this->cfg['turn_provider'] !== null) {
            $p = new TurnProvider((array) $this->cfg['turn_provider'], (string) $this->cfg['data_dir'], (string) $this->cfg['secret']);
            $got = $p->credentials((string) $a['id'], $this->now());
            if ($got !== null) {
                array_push($out, ...$got[0]);
                $ttl = $ttl > 0 ? min($ttl, $got[1]) : $got[1];
            }
        }
        // How long, in seconds, until the shortest-lived credentials expire (0: none expire).
        return ['iceServers' => $out, 'ttl' => $ttl] + ($this->edges() ? ['edges' => array_values($this->edges()), 'pass' => $this->edgePass($a)] : []);
    }
}
