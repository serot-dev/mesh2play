<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub;

/**
 * TURN whose credentials come from a provider's API (`turn_provider` in config.php), as the Node
 * hub's `turnProvider`: each signed-in player gets its own short-lived ones, cached per account for
 * half their life (one call to the provider per player and session), and the provider's key never
 * leaves the hub. If the provider fails, players get STUN only and it is left alone for 30 s.
 *
 * Providers: `cloudflare` (Cloudflare Realtime TURN). Another one is one more case in `fetch()`.
 */
final class TurnProvider
{
    public const PROVIDERS = ['cloudflare'];
    private const ICE_URL = '/^(stun|stuns|turn|turns):\S{1,250}$/D';

    /** @param array<string, mixed> $cfg `turn_provider`: provider, key_id, api_token, ttl, endpoint */
    public function __construct(private array $cfg, private string $dir, private string $salt)
    {
    }

    /** The settings, checked once (a typo stops the hub at start-up, as in Node). */
    public static function check(array $cfg): void
    {
        $p = (string) ($cfg['provider'] ?? '');
        if (!in_array($p, self::PROVIDERS, true)) {
            throw new \RuntimeException('turn_provider: provider must be one of ' . implode(', ', self::PROVIDERS));
        }
        if (!preg_match('/^[A-Za-z0-9_-]{1,128}$/D', (string) ($cfg['key_id'] ?? '')) || strlen((string) ($cfg['api_token'] ?? '')) < 16) {
            throw new \RuntimeException('turn_provider: key_id or api_token looks wrong');
        }
        $endpoint = (string) ($cfg['endpoint'] ?? 'https://rtc.live.cloudflare.com');
        if (!preg_match('#^https?://[^\s/]+(/\S*)?$#D', $endpoint)) {
            throw new \RuntimeException('turn_provider: endpoint must be an http(s) address');
        }
    }

    /** How long credentials last, in seconds (default 14,400: 4 h; 600 to 172,800). */
    public function ttl(): int
    {
        return max(600, min(172800, (int) ($this->cfg['ttl'] ?? 14400)));
    }

    /**
     * TURN servers with credentials for `$account`, and the seconds they have left, or null when the
     * provider failed (STUN still works).
     *
     * @return array{0: list<array{urls: list<string>, username: string, credential: string}>, 1: int}|null
     */
    public function credentials(string $account, int $nowMs): ?array
    {
        $ttl = $this->ttl();
        $file = $this->dir . '/turn-' . hash('sha256', $this->salt . '|' . $account) . '.json';
        $hit = is_file($file) ? json_decode((string) @file_get_contents($file), true) : null;
        if (is_array($hit) && isset($hit['at'], $hit['expires'], $hit['servers']) && $nowMs < (int) $hit['at'] + $ttl * 500) {
            return [$hit['servers'], intdiv((int) $hit['expires'] - $nowMs, 1000)];
        }
        $down = $this->dir . '/turn-down';
        if (is_file($down) && $nowMs < (int) @file_get_contents($down)) {
            return null;
        }
        try {
            $servers = $this->fetch($ttl);
        } catch (\RuntimeException $e) {
            @file_put_contents($down, (string) ($nowMs + 30000), LOCK_EX);
            error_log('mesh2play hub: TURN provider ' . $this->cfg['provider'] . ' failed (' . $e->getMessage() . '); players get STUN only for 30 s');
            return null;
        }
        // Written whole or not at all, readable only by the hub (the passwords are in it).
        $tmp = $file . '.' . bin2hex(random_bytes(4));
        if (@file_put_contents($tmp, json_encode(['servers' => $servers, 'at' => $nowMs, 'expires' => $nowMs + $ttl * 1000])) !== false) {
            @chmod($tmp, 0600);
            @rename($tmp, $file);
        }
        if (random_int(0, 99) === 0) {
            $this->sweep($nowMs);
        }
        return [$servers, $ttl];
    }

    /** Asks the provider. @return list<array{urls: list<string>, username: string, credential: string}> */
    private function fetch(int $ttl): array
    {
        // `cloudflare`, the only provider for now.
        $base = rtrim((string) ($this->cfg['endpoint'] ?? 'https://rtc.live.cloudflare.com'), '/');
        [$status, $body] = Http::json(
            'POST',
            $base . '/v1/turn/keys/' . $this->cfg['key_id'] . '/credentials/generate-ice-servers',
            ['Authorization: Bearer ' . $this->cfg['api_token'], 'Content-Type: application/json'],
            (string) json_encode(['ttl' => $ttl]),
            5,
        );
        if ($status !== 201 && $status !== 200) {
            throw new \RuntimeException("cloudflare TURN answered $status");
        }
        $list = $body['iceServers'] ?? [];
        $servers = self::turnOnly(array_is_list($list) ? $list : [$list]);
        if (!$servers) {
            throw new \RuntimeException('cloudflare TURN answered no TURN server');
        }
        return $servers;
    }

    /**
     * TURN servers only, checked (what a provider answers is outside data), as the Node hub's turnOnly.
     *
     * @return list<array{urls: list<string>, username: string, credential: string}>
     */
    public static function turnOnly(array $list): array
    {
        $out = [];
        foreach (array_slice($list, 0, 8) as $s) {
            if (!is_array($s) || !is_string($s['username'] ?? null) || !is_string($s['credential'] ?? null)) {
                continue;
            }
            if (strlen($s['username']) > 512 || strlen($s['credential']) > 512) {
                continue;
            }
            $urls = array_values(array_filter(
                is_array($s['urls'] ?? null) ? $s['urls'] : [$s['urls'] ?? null],
                static fn ($u) => is_string($u) && preg_match(self::ICE_URL, $u) && preg_match('/^turns?:/', $u),
            ));
            if ($urls) {
                $out[] = ['urls' => array_slice($urls, 0, 8), 'username' => $s['username'], 'credential' => $s['credential']];
            }
        }
        return $out;
    }

    /** Removes the cached credentials that expired. */
    private function sweep(int $nowMs): void
    {
        foreach (glob($this->dir . '/turn-*.json') ?: [] as $f) {
            $j = json_decode((string) @file_get_contents($f), true);
            if (!is_array($j) || (int) ($j['expires'] ?? 0) < $nowMs) {
                @unlink($f);
            }
        }
    }
}
