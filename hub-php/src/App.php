<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub;

/**
 * Mesh2Play hub, PHP edition. Same HTTP contract (v1) as the TypeScript
 * reference hub; both pass the same conformance suite. Here, how a request comes
 * in and goes out; each topic is in `Parts`, by the same names as the parts of
 * the Node hub (`packages/hub/src/parts`).
 */
final class App
{
    use Parts\Accounts;
    use Parts\Characters;
    use Parts\Economy;
    use Parts\Friends;
    use Parts\Guilds;
    use Parts\Ice;
    use Parts\Judging;
    use Parts\Justice;
    use Parts\Leaderboards;
    use Parts\Limits;
    use Parts\Matchmaking;
    use Parts\Messages;
    use Parts\Offline;
    use Parts\Parties;
    use Parts\Privacy;
    use Parts\Publications;
    use Parts\Receipts;
    use Parts\Requests;
    use Parts\Rooms;
    use Parts\Sessions;
    use Parts\Shared;
    use Parts\Signalling;
    use Parts\Staff;
    use Parts\State;
    use Parts\Status;
    use Parts\Store;
    use Parts\Undo;

    /** The Mesh2Play release this hub belongs to (the same as the npm packages). */
    public const VERSION = '0.5.0';

    /** @var array<string, mixed> */
    private array $cfg;

    /** @param array<string, mixed> $cfg see config.example.php */
    public function __construct(private readonly Db $db, array $cfg)
    {
        if (strlen((string) ($cfg['secret'] ?? '')) < 32) {
            throw new \RuntimeException('config: secret must be at least 32 characters');
        }
        $this->cfg = $cfg + [
            'admin_token' => '', 'google_client_id' => '', 'google_jwks' => 'https://www.googleapis.com/oauth2/v3/certs',
            'audit_above_value' => 1000, 'required_audits' => 1,
            'rate_per_minute' => 120, 'allowed_origins' => [], 'session_ttl' => 7 * 24 * 3600, 'bcrypt_cost' => 12,
            'data_dir' => sys_get_temp_dir(), 'edge_only' => false, 'edge_ticket_ttl' => 900, 'worlds' => [], 'catalog' => [], 'market_fee_bp' => 0, 'trade_ttl_ms' => 600000, 'store' => [], 'judge_min_reputation' => 100, 'committee_value_per_hour' => 0, 'witnessed_value_per_hour' => 0, 'committee_hold_seconds' => 60, 'undo_days' => 30, 'committee_boards' => [], 'committee_spaces' => [], 'committee_keep_days' => 90, 'trusted_auditors_only' => false, 'economy_values' => [], 'on_receipt_final' => null, 'on_receipt_undone' => null,
            'max_devices' => 3, 'max_tabs_per_device' => 3,
            // Guest accounts (off with null): ['ttl_days' => 7, 'per_ip_per_hour' => 5, 'max' => 100000] (HubOptions.guests).
            'guests' => null,
            'max_room_peers' => 64,
            'room_limits' => [],
            // STUN/TURN for the players' direct connections, served by GET /v1/ice (HubOptions.iceServers):
            // free public STUN by default; [] for none (the game then uses its own default).
            'ice_servers' => self::DEFAULT_ICE,
            // Your TURN with time-limited credentials (coturn use-auth-secret; HubOptions.turn):
            // ['urls' => ['turn:turn.example.com:3478'], 'secret' => '...', 'ttl' => 43200], or null.
            'turn' => null,
            // TURN from a provider's API, per player and short-lived (HubOptions.turnProvider):
            // ['provider' => 'cloudflare', 'key_id' => '...', 'api_token' => '...', 'ttl' => 14400], or null.
            'turn_provider' => null,
            // Your edge hubs (@mesh2play/edge; HubOptions.edges), handed to the players by GET /v1/ice:
            // [['url' => 'https://edge.example.com', 'key' => '64 hex characters', 'region' => 'eu']].
            'edges' => [],
            'max_items' => 100000,
            // Staff roles → permissions on /v1/admin/* with their own session (see HubOptions.staffRoles).
            'staff_roles' => ['admin' => ['*'], 'gm' => ['grant', 'resolve', 'undo', 'judge', 'kick', 'announce', 'maintenance', 'flags', 'rooms'], 'moderator' => ['ban', 'judge', 'mute', 'kick', 'flags', 'rooms']],
            // Kinds of room players may create (HubOptions.roomTypes); null: one type `default`
            // (8 players, every visibility). ['race' => ['max' => 8, 'visibility' => ['public', 'private'], 'hold_seconds' => 60], …]
            'room_types' => null,
            'home_url' => '', 'revocation_poll_seconds' => 10, 'signal_wait_max' => 0, 'signal_wait_slots' => 2, 'public_holdings' => 'items', 'public_ledger' => false,
        ];
        $this->checkIce();
        if ($this->cfg['room_types'] !== null) {
            Rooms::checkTypes((array) $this->cfg['room_types']); // a mistake fails at once, as in the Node hub
        }
    }

    /** Handles one request and returns [status, headers, body]. */
    public function handle(string $method, string $uri, array $headers, string $raw, string $ip): array
    {
        $headers = array_change_key_case($headers, CASE_LOWER);
        $this->ip = $ip;
        $origin = $headers['origin'] ?? '';
        $cors = in_array($origin, (array) $this->cfg['allowed_origins'], true)
            ? ['Access-Control-Allow-Origin' => $origin, 'Access-Control-Allow-Headers' => 'authorization, content-type', 'Access-Control-Allow-Methods' => 'GET, POST, PUT, DELETE', 'Access-Control-Max-Age' => '600', 'Vary' => 'Origin']
            : [];
        if ($method === 'OPTIONS') {
            return [204, $cors, ''];
        }
        $out = static fn (int $s, mixed $data) => [$s, $cors + ['Content-Type' => 'application/json', 'Cache-Control' => 'no-store', 'X-Content-Type-Options' => 'nosniff'], Canonical::encode(self::toObj($data))];
        try {
            // Signed in: the account's limit, three times the rate (a player in a room polls every 2 s,
            // bridges and handshakes on top), and the address's at 128 times the rate (players behind
            // one address, as on a mobile carrier or a school network, each have their own). Otherwise
            // the address's, at the rate itself: sign-ups and logins cost a password hash each.
            $who = $this->signedInAs((string) ($headers['authorization'] ?? ''));
            $this->rateLimit($who === null ? [[self::rateKey($ip), 1.0]] : [
                // The address's share in 8 rows (by the account's last hex digit), all checked in one
                // transaction: one row for every player behind an address was locked by each of their
                // requests in turn, and PostgreSQL stopped answering with 200 players on one address.
                // 16 times each: five players whose accounts share a row still each get their own pace.
                ['ip+' . self::rateKey($ip) . '#' . (hexdec(ctype_xdigit(substr($who, -1)) ? substr($who, -1) : '0') % 8), 16.0],
                ['a:' . $who, 3.0],
            ]);
            $path = (string) parse_url($uri, PHP_URL_PATH);
            // The staff page for `GET /v1/admin/online` (from a sub-folder too): static, it asks for the
            // token and keeps it in memory only.
            if (!$this->cfg['edge_only'] && ($method === 'GET' || $method === 'HEAD') && preg_match('#^(/[^/]+)*/admin$#', $path) && !str_contains($path, '/v1/')) {
                return self::adminPage();
            }
            $query = self::parseQuery((string) parse_url($uri, PHP_URL_QUERY));
            $path = preg_replace('#^.*?(/v1/)#', '/v1/', $path) ?? $path; // works from a sub-folder too
            if (strlen($raw) > 512 * 1024) {
                throw new Fail(413, 'too_large');
            }
            $this->body = null;
            $ctx = ['raw' => $raw, 'headers' => $headers, 'query' => $query];
            // Edge hubs also answer /status (they follow the anchor hub's) and public rooms (their
            // presence lives on the edge), as in the Node hub.
            if ($this->cfg['edge_only'] && !preg_match('#^/v1/(health|status$|worlds$|key$|signal/)#', $path)) {
                return $out(404, ['error' => 'not_found']);
            }
            foreach ($this->routes() as [$m, $pattern, $fn]) {
                // HEAD is answered as GET (load balancers and uptime monitors check /v1/health with it).
                if (($m === $method || ($m === 'GET' && $method === 'HEAD')) && preg_match("#^/v1$pattern$#", $path, $mm)) {
                    return $out(200, $fn($ctx, ...array_map(self::decodeParam(...), array_slice($mm, 1))));
                }
            }
            return $out(404, ['error' => 'not_found']);
        } catch (Fail $f) {
            return $out($f->status, ['error' => $f->codeName] + $f->more);
        } catch (Retry) {
            return $out(409, ['error' => 'conflict']); // a race lost outside any transaction
        } catch (\PDOException $e) {
            if (Db::isUniqueViolation($e)) {
                // Two requests passed the same "is it free?" check at once and the database kept one
                // (two guilds with one name, an account founding two guilds): the other lost a race.
                return $out(409, ['error' => 'conflict']);
            }
            error_log('mesh2play hub: PDOException at ' . basename($e->getFile()) . ':' . $e->getLine() . ': ' . preg_replace("/'[^']*'/", "'…'", $e->getMessage()));
            return $out(500, ['error' => 'internal']);
        } catch (\Throwable $e) {
            // Database errors quote the values involved (an email, a token…): keep them out of the logs.
            error_log('mesh2play hub: ' . get_class($e) . ' at ' . basename($e->getFile()) . ':' . $e->getLine() . ': ' . preg_replace("/'[^']*'/", "'…'", $e->getMessage()));
            return $out(500, ['error' => 'internal']);
        }
    }

    /** Converts assoc arrays to objects so canonical JSON prints `{}` correctly. */
    private static function toObj(mixed $v): mixed
    {
        if (is_array($v)) {
            if (array_is_list($v)) {
                return array_map([self::class, 'toObj'], $v);
            }
            $o = new \stdClass();
            foreach ($v as $k => $x) {
                $o->{$k} = self::toObj($x);
            }
            return $o;
        }
        return $v;
    }

    /**
     * Each part's routes, and then your own.
     *
     * @return list<array{0:string,1:string,2:callable}>
     */
    private function routes(): array
    {
        return [
            ...$this->statusRoutes(),
            ...$this->accountsRoutes(),
            ...$this->privacyRoutes(),
            ...$this->sessionsRoutes(),
            ...$this->signallingRoutes(),
            ...$this->iceRoutes(),
            ...$this->roomsRoutes(),
            ...$this->charactersRoutes(),
            ...$this->receiptsRoutes(),
            ...$this->judgingRoutes(),
            ...$this->undoRoutes(),
            ...$this->economyRoutes(),
            ...$this->storeRoutes(),
            ...$this->justiceRoutes(),
            ...$this->publicationsRoutes(),
            ...$this->offlineRoutes(),
            ...$this->leaderboardsRoutes(),
            ...$this->friendsRoutes(),
            ...$this->matchmakingRoutes(),
            ...$this->sharedRoutes(),
            ...$this->partiesRoutes(),
            ...$this->messagesRoutes(),
            ...$this->guildsRoutes(),
            ...$this->staffRoutes(),
            // Your own endpoints (config 'extra_routes'), after every built-in one so they can never
            // shadow it (as in the Node hub): [[method, '/path/(regex)', fn ($ctx, $db, $app, ...$params) => array]]
            ...array_map(fn ($r) => [$r[0], $r[1], fn ($c, ...$p) => ($r[2])($c, $this->db, $this, ...$p)], (array) ($this->cfg['extra_routes'] ?? [])),
        ];
    }

    /** For custom routes: the logged-in account of the request (throws 401/403 otherwise). */
    public function requireAccount(array $ctx): array
    {
        return $this->view($this->authed($ctx));
    }

    /** The staff page: never cached, never framed, it may only talk to this hub, and only its own script and style run (by their hash). */
    private static function adminPage(): array
    {
        $page = (string) file_get_contents(__DIR__ . '/admin.html');
        $only = static fn (string $tag): string => preg_match("#<$tag>(.*?)</$tag>#s", $page, $m) ? "'sha256-" . base64_encode(hash('sha256', $m[1], true)) . "'" : "'none'";
        return [200, [
            'Content-Type' => 'text/html; charset=utf-8',
            'Cache-Control' => 'no-store',
            'X-Content-Type-Options' => 'nosniff',
            'Referrer-Policy' => 'no-referrer',
            'X-Frame-Options' => 'DENY',
            'Content-Security-Policy' => "default-src 'none'; script-src {$only('script')}; style-src {$only('style')}; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        ], $page];
    }
}
