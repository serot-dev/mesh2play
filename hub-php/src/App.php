<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub;

/** Thrown at the end of a transaction that was only to see what it would do: nothing of it stays. */
final class Previewed extends \Exception
{
}

/** Thrown by handlers: becomes `{ "error": code }` with an HTTP status. */
final class Fail extends \Exception
{
    /** @param array<string, mixed> $more said with the code */
    public function __construct(public readonly int $status, public readonly string $codeName, public readonly array $more = [])
    {
        parent::__construct($codeName);
    }
}

/**
 * Mesh2Play hub, PHP edition. Same HTTP contract (v1) as the TypeScript
 * reference hub; both pass the same conformance suite.
 */
final class App
{
    /** The Mesh2Play release this hub belongs to (the same as the npm packages). */
    public const VERSION = '0.5.0';
    private const HEX64 = '/^[0-9a-f]{64}$/D';
    /** Flags kept for the admin (newest); same number as the Node hub. */
    private const MAX_FLAGS = 10000;
    /** More accounts than this that signalled the same attacked hosts: it points to nobody. */
    private const ATTACK_SUSPECTS = 5;
    /** Offline branches remembered per checkpoint; more than one is already flagged. */
    private const MAX_BRANCHES = 16;
    /** Loot boxes and offline sessions remembered per account (as the Node hub). */
    private const MAX_MARKS = 10000;
    private const ROOM = '/^[\w.:-]{1,64}$/D';
    /** A player's short note about its device and connections (`describeConnections` in @mesh2play/weave). */
    private const INFO = '/^[\w=;.,-]{0,120}$/D';
    private const COMMON = ['12345678', '123456789', 'password', 'password1', 'qwertyui', '11111111', 'iloveyou', 'contraseña'];

    /** @var array<string, mixed> */
    private array $cfg;
    private ?array $body = null;
    private ?Economy $economy = null;
    private ?Rooms $rooms = null;
    /** The hub's Ed25519 key pair (sodium), made once per request from the secret. */
    private ?string $hubKeyPair = null;
    /** The client address of the request being handled. */
    private string $ip = '';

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

    private const ICE_URL = '/^(stun|stuns|turn|turns):\S{1,250}$/D';

    /** Free public STUN servers: the default list of both hubs (HubOptions.iceServers). */
    public const DEFAULT_ICE = [
        ['urls' => ['stun:stun.cloudflare.com:3478']],
        ['urls' => ['stun:stun.l.google.com:19302']],
    ];

    /** Problems already written to the error log by this process (each once, not on every request). */
    private static array $iceLogged = [];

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

    private ?array $edges = null;

    /**
     * GET /v1/ice: the STUN/TURN servers for the game's direct connections (HubOptions.iceServers,
     * turn, turnProvider). A TURN with `turn` gets coturn's time-limited credentials: user
     * `<expiry>:<account>`, password base64(HMAC-SHA1(secret, user)); `turn_provider` adds the
     * provider's, per account (see TurnProvider).
     */
    private function ice(array $c): array
    {
        $a = $this->signalAuth($c);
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
        return ['iceServers' => $out, 'ttl' => $ttl] + ($this->edges() ? ['edges' => array_values($this->edges())] : []);
    }

    private function now(): int
    {
        return (int) floor(microtime(true) * 1000);
    }

    // ------------------------------------------------------------------ HTTP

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

    /** @return list<array{0:string,1:string,2:callable}> */
    private function routes(): array
    {
        return [
            ['GET', '/health', fn () => ['ok' => true, 'version' => 'v1', 'time' => $this->now(), 'st' => $this->status()['rev']]],
            ['GET', '/status', fn () => $this->publicStatus() + ['signIn' => ['guests' => is_array($this->cfg['guests'])] + ((string) $this->cfg['google_client_id'] === '' ? [] : ['google' => (string) $this->cfg['google_client_id']])]],
            ['POST', '/auth/register', fn ($c) => $this->register($c)],
            ['POST', '/auth/login', fn ($c) => $this->login($c)],
            ['POST', '/auth/renew', fn ($c) => $this->renew($c)],
            ['POST', '/auth/logout-all', fn ($c) => $this->logoutAll($c)],
            ['POST', '/auth/password', fn ($c) => $this->changePassword($c)],
            ['POST', '/auth/google', fn ($c) => $this->google($c)],
            ['POST', '/auth/guest', fn ($c) => $this->guest($c)],
            ['POST', '/auth/edge', fn ($c) => $this->edgeIn($c)],
            ['POST', '/auth/upgrade', fn ($c) => $this->upgrade($c)],
            ['GET', '/me', fn ($c) => $this->view($this->authed($c))],
            ['POST', '/keys', fn ($c) => $this->addKey($c)],
            ['POST', '/signal/announce', fn ($c) => $this->announce($c)],
            ['POST', '/signal/leave', fn ($c) => $this->leaveRoom($c)],
            ['POST', '/signal/witness', fn ($c) => $this->drawWitnesses($c)],
            ['GET', '/rooms', fn ($c) => $this->roomList($c)],
            ['GET', '/ice', fn ($c) => $this->ice($c)],
            ['POST', '/rooms/quick', fn ($c) => $this->roomQuick($c)],
            ['GET', '/key', fn () => ['key' => bin2hex(sodium_crypto_sign_publickey($this->hubKeyPair()))]],
            ['POST', '/rooms', fn ($c) => $this->roomCreate($c)],
            ['POST', '/rooms/match', fn ($c) => $this->roomMatch($c)],
            ['POST', '/rooms/join', fn ($c) => $this->roomJoin($c)],
            ['GET', '/rooms/([\w-]{1,36})', fn ($c, $id) => $this->rooms()->get($this->roomCaller($c), self::match(self::ROOM_ID, $id))],
            ['POST', '/rooms/([\w-]{1,36})/seat', fn ($c, $id) => $this->roomSeat($c, $id)],
            ['POST', '/rooms/([\w-]{1,36})/leave', fn ($c, $id) => $this->rooms()->leave($this->roomCaller($c), self::match(self::ROOM_ID, $id), self::tabOf($this->json($c)))],
            ['POST', '/rooms/([\w-]{1,36})/kick', fn ($c, $id) => $this->roomKick($c, $id)],
            ['POST', '/rooms/([\w-]{1,36})/lock', fn ($c, $id) => $this->roomLock($c, $id)],
            ['POST', '/rooms/([\w-]{1,36})/transfer', fn ($c, $id) => $this->roomTransfer($c, $id)],
            ['POST', '/rooms/([\w-]{1,36})/settings', fn ($c, $id) => $this->roomSettings($c, $id)],
            ['POST', '/rooms/([\w-]{1,36})/invite', fn ($c, $id) => $this->roomInvite($c, $id)],
            ['POST', '/rooms/([\w-]{1,36})/link', fn ($c, $id) => $this->roomLink($c, $id)],
            ['POST', '/signal/send', fn ($c) => $this->signalSend($c)],
            ['POST', '/signal/attacked', fn ($c) => $this->signalAttacked($c)],
            ['GET', '/signal/poll', fn ($c) => $this->poll($c)],
            ['GET', '/save', fn ($c) => $this->load($c)],
            ['PUT', '/save', fn ($c) => $this->save($c)],
            ['GET', '/characters', fn ($c) => $this->characters($c)],
            ['POST', '/characters', fn ($c) => $this->characterCreate($c)],
            ['POST', '/characters/([\w-]{1,36})/rename', fn ($c, $id) => $this->characterRename($c, $id)],
            ['DELETE', '/characters/([\w-]{1,36})', fn ($c, $id) => $this->characterDelete($c, $id)],
            ['GET', '/characters/([\w-]{1,36})/save', fn ($c, $id) => $this->characterLoad($c, $id)],
            ['PUT', '/characters/([\w-]{1,36})/save', fn ($c, $id) => $this->characterSave($c, $id)],
            ['POST', '/receipts', fn ($c) => $this->receipts($c)],
            ['GET', '/worlds', fn () => $this->worlds()],
            ['GET', '/assets', fn ($c) => $this->eco($c, fn ($e, $a) => $this->assetsView($e, $a, $c['query']))],
            ['GET', '/shop', fn ($c) => $this->eco($c, fn ($e) => $e->shop(isset($c['query']['category']) ? self::str($c['query']['category'], 64) : null, isset($c['query']['currency']) ? self::str($c['query']['currency'], 32) : null))],
            ['POST', '/shop/buy', fn ($c) => $this->ecoWrite($c, fn ($e, $a) => $e->buy($a['id'], self::str($this->json($c)->sku ?? null, 128, 1)))],
            ['GET', '/trades', fn ($c) => $this->eco($c, fn ($e, $a) => $e->myTrades($a['id']))],
            // A player you blocked (or who blocked you) cannot send you offers: it looks like an unknown account.
            ['POST', '/trades', fn ($c) => $this->ecoWrite($c, fn ($e, $a) => $e->offer($a['id'], $this->json($c), fn (string $x, string $y) => $this->anyBlocked([$x], [$y])))],
            ['POST', '/trades/([\w-]{1,36})/accept', fn ($c, $id) => $this->ecoWrite($c, fn ($e, $a) => $e->accept($a['id'], $id))],
            ['POST', '/trades/([\w-]{1,36})/cancel', fn ($c, $id) => $this->eco($c, fn ($e, $a) => $e->cancelTrade($a['id'], $id))],
            ['GET', '/market', fn ($c) => $this->eco($c, fn ($e, $a) => $e->market(
                isset($c['query']['kind']) ? self::str($c['query']['kind'], 64) : null,
                self::qInt($c['query'], 'limit', 50) ?: 50,
                isset($c['query']['after']) ? self::str($c['query']['after'], 64) : null,
                isset($c['query']['category']) ? self::str($c['query']['category'], 64) : null,
                isset($c['query']['currency']) ? self::str($c['query']['currency'], 32) : null,
                array_key_exists('minPrice', $c['query']) ? self::qInt($c['query'], 'minPrice', 0) : null,
                array_key_exists('maxPrice', $c['query']) ? self::qInt($c['query'], 'maxPrice', 0) : null,
                isset($c['query']['market']) ? self::str($c['query']['market'], 32) : null,
                isset($c['query']['type']) ? self::match('/^(fixed|auction)$/D', $c['query']['type']) : null,
                $a['id'],
            ))],
            ['POST', '/market', fn ($c) => $this->ecoWrite($c, function ($e, $a) use ($c) {
                $b = $this->json($c);
                $note = $b->note ?? '';
                if (!is_string($note)) {
                    throw new Fail(400, 'bad_request');
                }
                return $e->list($a['id'], $b, $note === '' ? '' : self::cleanText(self::str($note, 8000), 2000));
            })],
            ['GET', '/market/([\w-]{1,36})', fn ($c, $id) => $this->eco($c, fn ($e, $a) => $e->listing($id, $a['id']))],
            ['POST', '/market/([\w-]{1,36})/bid', fn ($c, $id) => $this->ecoWrite($c, function ($e, $a) use ($c, $id) {
                $amount = $this->json($c)->amount ?? null;
                if (!is_int($amount) && !is_float($amount)) {
                    throw new Fail(400, 'bad_request'); // the body first, as in the Node hub
                }
                return $e->bid($a['id'], $id, $amount);
            })],
            ['GET', '/economy', fn () => $this->economy()->config()],
            ['POST', '/exchange', fn ($c) => $this->ecoWrite($c, function ($e, $a) use ($c) {
                $b = $this->json($c);
                $from = self::str($b->from ?? null, 32);
                $to = self::str($b->to ?? null, 32);
                if (!is_int($b->amount ?? null) && !is_float($b->amount ?? null)) {
                    throw new Fail(400, 'bad_request');
                }
                return $e->exchange($a['id'], $from, $to, $b->amount);
            })],
            ['POST', '/market/([\w-]{1,36})/buy', fn ($c, $id) => $this->ecoWrite($c, fn ($e, $a) => $e->buyListing($a['id'], $id))],
            ['POST', '/market/([\w-]{1,36})/cancel', fn ($c, $id) => $this->eco($c, fn ($e, $a) => $e->cancelListing($a['id'], $id))],
            ['GET', '/assets/([^/]{1,200})/contents', fn ($c, $uid) => $this->eco($c, function ($e, $a) use ($uid) {
                // What is inside someone else's container is part of their holdings: hidden when the game hides them.
                $r = $e->contents($uid);
                if ($r['owner'] !== $a['id'] && ($this->cfg['public_holdings'] ?? 'items') === 'none') {
                    throw new Fail(404, 'not_found');
                }
                return $r;
            })],
            ['PUT', '/assets/([^/]{1,200})/contents', fn ($c, $uid) => $this->ecoWrite($c, fn ($e, $a) => $e->setContents($a['id'], $uid, $this->json($c)))],
            ['GET', '/store', fn () => $this->storeList()],
            ['GET', '/store/orders', fn ($c) => $this->economy()->myOrders($this->authed($c)['id'])],
            ['POST', '/store/checkout', fn ($c) => $this->checkout($c)],
            ['POST', '/store/webhook/stripe', fn ($c) => $this->stripeWebhook($c)],
            ['POST', '/store/webhook/custom', fn ($c) => $this->customWebhook($c)],
            ['POST', '/store/iap', fn ($c) => $this->iap($c)],
            ['POST', '/store/webhook/apple', fn ($c) => $this->appleNotification($c)],
            ['POST', '/admin/grant', fn ($c) => $this->adminGrant($c)],
            ['POST', '/admin/trust', fn ($c) => $this->adminTrust($c)],
            ['POST', '/admin/resolve', fn ($c) => $this->adminResolve($c)],
            ['POST', '/admin/undo', fn ($c) => $this->adminUndo($c)],
            ['POST', '/admin/restore', fn ($c) => $this->adminRestore($c)],
            ['GET', '/admin/reports', fn ($c) => $this->adminReports($c)],
            ['GET', '/admin/me', fn ($c) => $this->adminMe($c)],
            ['GET', '/admin/account', fn ($c) => $this->adminAccount($c)],
            ['POST', '/admin/verdict', fn ($c) => $this->adminVerdict($c)],
            ['GET', '/admin/verdicts', fn ($c) => $this->adminVerdicts($c)],
            ['POST', '/admin/appeal', fn ($c) => $this->adminAppeal($c)],
            ['POST', '/loot/claim', fn ($c) => $this->lootClaim($c)],
            ['GET', '/me/export', fn ($c) => $this->exportMe($c)],
            ['DELETE', '/me', fn ($c) => $this->deleteMe($c)],
            ['GET', '/ledger', fn ($c) => $this->ledger($c)],
            ['POST', '/receipts/batch', fn ($c) => $this->receiptBatch($c)],
            ['POST', '/edge/ticket', fn ($c) => $this->edgeTicket($c)],
            ['GET', '/edge/revocations', fn ($c) => $this->revocations($c)],
            ['GET', '/receipts/([0-9a-f]{64})', fn ($c, $id) => $this->receiptStatus($c, $id)],
            ['POST', '/audits', fn ($c) => $this->audit($c)],
            ['GET', '/nodes/([0-9a-f]{64})', fn ($c, $k) => [$this->authed($c), $this->nodeView($k)][1]],
            ['POST', '/reports', fn ($c) => $this->report($c)],
            ['POST', '/appeals', fn ($c) => $this->appeal($c)],
            ['GET', '/bans', fn ($c) => $this->bans($c)],
            ['GET', '/publications', fn ($c) => $this->publications($c)],
            ['POST', '/publications/claim', fn ($c) => $this->claimGift($c)],
            ['GET', '/publications/claimed', fn ($c) => $this->claimedGifts($c)],
            ['GET', '/admin/publications', fn ($c) => $this->adminPublications($c)],
            ['POST', '/admin/publications', fn ($c) => $this->adminPublish($c)],
            ['DELETE', '/admin/publications/([\w.:-]{1,128})', fn ($c, $id) => $this->adminWithdraw($c, $id)],
            ['GET', '/beacon', fn () => $this->beacon()],
            ['POST', '/loot/reveal', fn ($c) => $this->loot($c)],
            ['POST', '/offline/sync', fn ($c) => $this->offline($c)],
            ['GET', '/leaderboards/([^/]{1,64})', fn ($c, $id) => $this->leaderboard($c, $id)],
            ['GET', '/friends', fn ($c) => $this->friendList($this->authed($c)['id'])],
            ['GET', '/shared/([\w.:-]{1,64})/([\w.:-]{1,128})', fn ($c, $space, $key) => $this->sharedGet($c, $space, $key)],
            ['GET', '/shared/([\w.:-]{1,64})', fn ($c, $space) => $this->sharedList($c, $space)],
            ['PUT', '/shared/([\w.:-]{1,64})/([\w.:-]{1,128})', fn ($c, $space, $key) => $this->sharedPut($c, $space, $key)],
            ['POST', '/messages', fn ($c) => $this->messageSend($c)],
            ['GET', '/messages', fn ($c) => $this->messageList($c)],
            ['POST', '/match', fn ($c) => $this->matchJoin($c)],
            ['GET', '/match', fn ($c) => $this->matchPoll($c)],
            ['DELETE', '/match', fn ($c) => $this->matchLeave($c)],
            ['POST', '/party', fn ($c) => $this->partyCreate($c)],
            ['GET', '/party', fn ($c) => $this->partyGet($c)],
            ['POST', '/party/invite', fn ($c) => $this->partyInvite($c)],
            ['POST', '/party/join', fn ($c) => $this->partyJoin($c)],
            ['POST', '/party/leave', fn ($c) => $this->partyLeave($c)],
            ['POST', '/party/kick', fn ($c) => $this->partyKick($c)],
            ['POST', '/party/lead', fn ($c) => $this->partyLead($c)],
            ['POST', '/invites', fn ($c) => $this->invite($c)],
            ['GET', '/invites', fn ($c) => $this->inviteList($c)],
            ['DELETE', '/invites/([\w-]{1,36})', fn ($c, $from) => $this->inviteDismiss($c, $from)],
            ['POST', '/friends/([\w-]{1,36})', fn ($c, $id) => $this->friendRequest($c, $id)],
            ['DELETE', '/friends/([\w-]{1,36})', fn ($c, $id) => $this->friendRemove($c, $id)],
            ['POST', '/friends/([\w-]{1,36})/block', fn ($c, $id) => $this->friendBlock($c, $id)],
            ['POST', '/guilds', fn ($c) => $this->guildCreate($c)],
            ['POST', '/guilds/([\w-]{1,36})/join', fn ($c, $id) => $this->guildJoin($c, $id)],
            ['POST', '/guilds/([\w-]{1,36})/leave', fn ($c, $id) => $this->guildLeave($c, $id)],
            ['GET', '/guilds/([\w-]{1,36})', fn ($c, $id) => [$this->authed($c), $this->guildView($id)][1]],
            ['POST', '/admin/ban', fn ($c) => $this->adminBan($c)],
            ['POST', '/admin/mute', fn ($c) => $this->adminMute($c)],
            ['POST', '/admin/kick', fn ($c) => $this->adminKick($c)],
            ['POST', '/admin/roles', fn ($c) => $this->adminRoles($c)],
            ['POST', '/admin/status', fn ($c) => $this->adminStatus($c)],
            ['GET', '/admin/flags', fn ($c) => $this->adminFlags($c)],
            ['GET', '/admin/log', fn ($c) => $this->adminLog($c)],
            ['GET', '/admin/online', fn ($c) => $this->adminOnline($c)],
            ['GET', '/admin/rooms', fn ($c) => $this->adminRooms($c)],
            ['POST', '/admin/rooms/close', fn ($c) => $this->adminCloseRoom($c)],
            // Your own endpoints (config 'extra_routes'), after every built-in one so they can never
            // shadow it (as in the Node hub): [[method, '/path/(regex)', fn ($ctx, $db, $app, ...$params) => array]]
            ...array_map(fn ($r) => [$r[0], $r[1], fn ($c, ...$p) => ($r[2])($c, $this->db, $this, ...$p)], (array) ($this->cfg['extra_routes'] ?? [])),
        ];
    }

    // ------------------------------------------------------------- helpers

    /** Percent-decodes a path parameter like JavaScript's decodeURIComponent ('+' stays '+'), refusing invalid UTF-8. */
    private static function decodeParam(string $v): string
    {
        $d = rawurldecode($v);
        if (preg_match('/%(?![0-9A-Fa-f]{2})/', $v) || !mb_check_encoding($d, 'UTF-8')) {
            throw new Fail(400, 'bad_request');
        }
        return $d;
    }

    /** Parsed JSON body as stdClass (so canonical JSON keeps `{}` vs `[]`). */
    private static function hasProtoKey(mixed $v): bool
    {
        if ($v instanceof \stdClass) {
            foreach (get_object_vars($v) as $k => $x) {
                if ($k === '__proto__' || self::hasProtoKey($x)) {
                    return true;
                }
            }
        } elseif (is_array($v)) {
            foreach ($v as $x) {
                if (self::hasProtoKey($x)) {
                    return true;
                }
            }
        }
        return false;
    }

    /** Parsed JSON body. `$max` is the body size in bytes (64 KiB, 80 KiB for saves and purchases: same as the Node hub). */
    private function json(array $c, int $max = 65536): \stdClass
    {
        if (strlen($c['raw']) > $max) {
            throw new Fail(413, 'too_large');
        }
        if ($this->body === null) {
            try {
                $raw = str_starts_with($c['raw'], "\xEF\xBB\xBF") ? substr($c['raw'], 3) : $c['raw']; // a byte-order mark, skipped as in the Node hub
                $v = json_decode($raw === '' ? '{}' : $raw, false, 32, JSON_THROW_ON_ERROR);
            } catch (\JsonException) {
                throw new Fail(400, 'bad_request');
            }
            if (!$v instanceof \stdClass || self::hasProtoKey($v)) {
                throw new Fail(400, 'bad_request'); // `__proto__` keys are refused, as in the Node hub
            }
            $this->body = [$v];
        }
        return $this->body[0];
    }

    /**
     * Query string read as the Node hub (URLSearchParams) reads it: names taken literally (no
     * `a[]` arrays, no `.` turned into `_`), and the first of repeated names wins.
     */
    private static function parseQuery(string $qs): array
    {
        $out = [];
        foreach ($qs === '' ? [] : explode('&', $qs) as $pair) {
            if ($pair === '') {
                continue;
            }
            [$k, $v] = array_pad(explode('=', $pair, 2), 2, '');
            $k = urldecode($k);
            if (!array_key_exists($k, $out)) {
                $out[$k] = urldecode($v);
            }
        }
        return $out;
    }

    /** Integer query parameter, same rule as the Node hub: missing → `$def`, not an integer → 400. */
    private static function qInt(array $q, string $name, int $def): int
    {
        if (!array_key_exists($name, $q)) {
            return $def;
        }
        $v = $q[$name];
        if (!is_string($v) || !preg_match('/^-?\d{1,15}$/D', $v)) {
            throw new Fail(400, 'bad_request');
        }
        return (int) $v;
    }

    private static function str(mixed $v, int $max, int $min = 0): string
    {
        if (!is_string($v) || strlen($v) > $max || mb_strlen($v) < $min) {
            throw new Fail(400, 'bad_request');
        }
        return $v;
    }

    private static function int(mixed $v): int
    {
        if (!is_int($v)) {
            throw new Fail(400, 'bad_request');
        }
        return $v;
    }

    private static function match(string $re, mixed $v): string
    {
        if (!is_string($v) || !preg_match($re, $v)) {
            throw new Fail(400, 'bad_request');
        }
        return $v;
    }

    private function hmac(string $msg): string
    {
        return hash_hmac('sha256', $msg, (string) $this->cfg['secret']);
    }

    private static function b64url(string $s): string
    {
        return rtrim(strtr(base64_encode($s), '+/', '-_'), '=');
    }

    private function uuid(): string
    {
        $b = random_bytes(16);
        $b[6] = chr((ord($b[6]) & 0x0f) | 0x40);
        $b[8] = chr((ord($b[8]) & 0x3f) | 0x80);
        return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($b), 4));
    }

    private function flag(string $account, string $kind, string $detail): void
    {
        $this->db->run('INSERT INTO m2p_flags (account, kind, detail, at) VALUES (?, ?, ?, ?)', [$account, $kind, mb_substr($detail, 0, 500), $this->now()]);
        if (random_int(0, 99) === 0) {
            // Keep the newest flags only (same number as the Node hub).
            $max = (int) ($this->db->one('SELECT MAX(id) AS m FROM m2p_flags')['m'] ?? 0);
            $this->db->run('DELETE FROM m2p_flags WHERE id <= ?', [$max - self::MAX_FLAGS]);
        }
    }

    /**
     * Rate-limit key for an address. IPv6 is limited per /64 (the block one home
     * or server gets), IPv4-mapped IPv6 counts as the IPv4 address. Same rule as the Node hub.
     */
    public static function rateKey(string $addr): string
    {
        $s = strtolower(trim($addr));
        if (str_starts_with($s, '[')) {
            $end = strpos($s, ']');
            $s = $end === false ? substr($s, 1) : substr($s, 1, $end - 1);
        }
        $s = (string) preg_replace('/%.*$/D', '', $s);
        if (!str_contains($s, ':')) {
            return $s;
        }
        $bin = @inet_pton($s);
        if ($bin === false || strlen($bin) !== 16) {
            return $s;
        }
        if (str_starts_with($bin, str_repeat("\0", 10) . "\xff\xff")) {
            return (string) inet_ntop(substr($bin, 12));
        }
        return bin2hex(substr($bin, 0, 8)) . '::/64';
    }

    /** The account a request is signed in as (session token or edge ticket, signature checked), or null. */
    private function signedInAs(string $authorization): ?string
    {
        $parts = explode('.', (string) preg_replace('/^Bearer /', '', $authorization));
        if (count($parts) !== 2 || strlen($parts[0]) > 4096
            || (!hash_equals($this->hmac('token|' . $parts[0]), $parts[1]) && !hash_equals($this->hmac('edge|' . $parts[0]), $parts[1]))) {
            return null;
        }
        $claims = json_decode((string) base64_decode(strtr($parts[0], '-_', '+/')), true);
        $sub = is_array($claims) ? ($claims['sub'] ?? null) : null;
        return is_string($sub) && strlen($sub) <= 64 ? $sub : null;
    }

    /**
     * Takes one token from each bucket, or none if any is empty (429). A bucket is
     * [key, times]: an address key, `ip+address#n` or `a:account`, and how many times
     * `rate_per_minute` it holds.
     *
     * @param list<array{0: string, 1: float}> $buckets
     */
    private function rateLimit(array $buckets): void
    {
        $t = $this->now();
        $caps = [];
        foreach ($buckets as [$key, $times]) {
            $caps[$key] = (float) $this->cfg['rate_per_minute'] * $times;
        }
        if (function_exists('apcu_fetch') && apcu_enabled()) {
            $taken = [];
            $ok = true;
            foreach ($caps as $key => $cap) {
                $cost = (int) ceil(60_000_000 / $cap); // of a minute, in µs
                if (!self::takeCached("m2p_rate:$key", $cost, $t * 1000)) {
                    $ok = false;
                    break;
                }
                $taken["m2p_rate:$key"] = $cost;
            }
            foreach ($ok ? [] : $taken as $key => $cost) {
                apcu_dec($key, $cost); // all or none
            }
        } else {
            // One conditional UPDATE per bucket: atomic, so parallel requests from one address cannot
            // all read the same bucket and get through together (they did, several times the limit),
            // and the row is locked only for that statement. Reading and writing in a transaction
            // with the row locked made every player behind one address wait for each other's
            // requests in turn: PostgreSQL stopped answering with 200 players on one address.
            $taken = [];
            $ok = true;
            foreach ($caps as $key => $cap) {
                if (!$this->takeToken($key, $cap, $t)) {
                    $ok = false;
                    break;
                }
                $taken[] = $key;
            }
            if (!$ok && $taken) {
                $in = implode(',', array_fill(0, count($taken), '?'));
                $this->db->ephemeralTx(fn () => $this->db->run("UPDATE m2p_rate SET tokens = tokens + 1 WHERE ip IN ($in)", $taken)); // all or none
            }
            if (random_int(0, 199) === 0) {
                // A bucket idle for a minute is full again, the same as no row: keeps the table small.
                $this->db->run('DELETE FROM m2p_rate WHERE at < ?', [$t - 60000]);
            }
        }
        if (!$ok) {
            throw new Fail(429, 'rate_limited');
        }
    }

    /**
     * Takes a token from one bucket in APCu, by compare-and-swap: parallel requests cannot take the
     * same one. What is kept is when the bucket will be full again, at most a minute from now.
     */
    private static function takeCached(string $key, int $cost, int $now): bool
    {
        for ($i = 0; $i < 100; $i++) {
            apcu_add($key, $now, 600);
            $full = apcu_fetch($key);
            if (!is_int($full)) {
                continue; // it expired just now
            }
            $next = min(max($full, $now), $now + 60_000_000) + $cost; // (a clock set back does not block for longer)
            if ($next > $now + 60_000_000) {
                return false;
            }
            if (apcu_cas($key, $full, $next)) {
                return true;
            }
        }
        return false;
    }

    /** Takes a token from one bucket in a single statement (see rateLimit). */
    private function takeToken(string $key, float $cap, int $t): bool
    {
        $d = $this->db->driver;
        [$least, $greatest] = $d === 'sqlite' ? ['MIN', 'MAX'] : ['LEAST', 'GREATEST'];
        [$real, $int] = match ($d) { 'mysql' => ['DOUBLE', 'SIGNED'], 'pgsql' => ['DOUBLE PRECISION', 'BIGINT'], default => ['REAL', 'INTEGER'] };
        // A clock set back (NTP) must not drain the bucket: the time since the last request is never negative.
        // Numbers cast in SQL: PDO binds them as text, and SQLite's MIN() ranks any number below any
        // text, so the cap was ignored and the bucket never emptied.
        $refill = "$least(CAST(? AS $real), tokens + ($greatest(0, CAST(? AS $int) - at) / 60000.0) * CAST(? AS $real))";
        $update = fn () => $this->db->ephemeralTx(fn () => $this->db->run(
            "UPDATE m2p_rate SET tokens = $refill - 1, at = $greatest(at, CAST(? AS $int)) WHERE ip = ? AND $refill >= 1",
            [$cap, $t, $cap, $t, $key, $cap, $t, $cap],
        )->rowCount() === 1);
        if ($update()) {
            return true;
        }
        if ($this->db->one('SELECT 1 FROM m2p_rate WHERE ip = ?', [$key])) {
            return false; // empty
        }
        try {
            $this->db->ephemeralTx(fn () => $this->db->run('INSERT INTO m2p_rate (ip, tokens, at) VALUES (?, ?, ?)', [$key, $cap - 1, $t])); // a full bucket, less this one
            return true;
        } catch (\PDOException $e) {
            if (!Db::isUniqueViolation($e)) {
                throw $e;
            }
            return $update(); // another request made the row first
        }
    }

    // ------------------------------------------------------------ accounts

    private function view(array $a): array
    {
        $keys = array_column($this->db->all('SELECT pk FROM m2p_keys WHERE account = ? AND retired IS NULL ORDER BY pk', [$a['id']]), 'pk');
        $roles = self::rolesOf($a);
        sort($roles, SORT_STRING);
        return ['id' => $a['id'], 'email' => $a['email'], 'keys' => $keys, 'banned' => $this->isBanned($a), 'roles' => $roles, 'guest' => (bool) (int) ($a['guest'] ?? 0), 'hasPassword' => ($a['hash'] ?? null) !== null];
    }

    /** A board where the lowest score wins (`lower_is_better`, as the Node hub's `lowerIsBetter`). */
    private function ascending(string $board): bool
    {
        return $this->boardIn($board, 'lower_is_better');
    }

    /** A board that adds up (`sum_boards`, as the Node hub's `sumBoards`). */
    private function summed(string $board): bool
    {
        return $this->boardIn($board, 'sum_boards');
    }

    private function boardIn(string $board, string $option): bool
    {
        return self::listed($this->cfg[$option] ?? [], $board);
    }

    /**
     * Whether a list of names, or prefixes ending in `*`, has this one.
     * @param list<string> $list
     */
    public static function listed(array $list, string $name): bool
    {
        foreach ($list as $p) {
            if (str_ends_with($p, '*') ? str_starts_with($name, substr($p, 0, -1)) : $name === $p) {
                return true;
            }
        }
        return false;
    }

    /** @return list<string> */
    private static function rolesOf(array $a): array
    {
        return ($a['roles'] ?? '') === '' ? [] : explode(',', (string) $a['roles']);
    }

    /** Banned now? A temporary ban that ran out is lifted here (as in the Node hub). */
    private function isBanned(array &$a): bool
    {
        if ((int) $a['banned'] && (int) ($a['banned_until'] ?? 0) > 0 && (int) $a['banned_until'] <= $this->now()) {
            $this->db->run('UPDATE m2p_accounts SET banned = 0, banned_until = 0 WHERE id = ?', [$a['id']]);
            $a['banned'] = 0;
            $a['banned_until'] = 0;
        }
        return (bool) (int) $a['banned'];
    }

    private function notBanned(array &$a): void
    {
        if ($this->isBanned($a)) {
            throw new Fail(403, 'banned', ['account' => $a['id']]);
        }
    }

    /** A row with `banned` and `banned_until`: banned now? (read only; the lift happens on sign-in). */
    private function bannedRow(array $r): bool
    {
        return (int) $r['banned'] && ((int) ($r['banned_until'] ?? 0) === 0 || (int) $r['banned_until'] > $this->now());
    }

    // -------------------------------------------------- status (maintenance, client version, when something was last published or somebody banned)

    private ?array $statusCache = null;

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
        if (!$this->mayEnter($a['id'], self::rolesOf($a))) {
            throw new Fail(503, 'maintenance');
        }
    }

    private function issue(array $a): string
    {
        $payload = self::b64url(json_encode(['sub' => $a['id'], 'v' => (int) $a['sv'], 'exp' => intdiv($this->now(), 1000) + (int) $this->cfg['session_ttl']]));
        return $payload . '.' . $this->hmac('token|' . $payload);
    }

    private function authed(array $c): array
    {
        $token = preg_replace('/^Bearer /', '', (string) ($c['headers']['authorization'] ?? ''));
        $parts = explode('.', (string) $token);
        if (count($parts) !== 2 || !hash_equals($this->hmac('token|' . $parts[0]), $parts[1])) {
            throw new Fail(401, 'unauthorized');
        }
        $claims = json_decode((string) base64_decode(strtr($parts[0], '-_', '+/')), true);
        $a = is_array($claims) ? $this->db->one('SELECT * FROM m2p_accounts WHERE id = ?', [(string) ($claims['sub'] ?? '')]) : null;
        if (!$a || (int) ($claims['exp'] ?? 0) * 1000 < $this->now()) {
            throw new Fail(401, 'unauthorized');
        }
        $this->notBanned($a); // (a ban ends its sessions: it is told why, not only that this one is over)
        if ((int) $a['sv'] !== (int) ($claims['v'] ?? -1)) {
            throw new Fail(401, 'unauthorized');
        }
        if ((int) ($a['guest'] ?? 0)) {
            // A guest unused for too long is gone, whatever its token says.
            if ((int) $a['seen'] + $this->guestTtl() < $this->now()) {
                $this->dropGuest($a['id']);
                throw new Fail(401, 'unauthorized');
            }
            if ($this->now() - (int) $a['seen'] > 60000) { // one write a minute at most
                $this->db->run('UPDATE m2p_accounts SET seen = ? WHERE id = ?', [$this->now(), $a['id']]);
            }
        }
        $this->gate($a);
        return $a;
    }

    /** Signed in with a full account: what keeps progress on the hub is not for guests (403 `guest`). */
    private function member(array $c): array
    {
        $a = $this->authed($c);
        if ((int) ($a['guest'] ?? 0)) {
            throw new Fail(403, 'guest');
        }
        return $a;
    }

    // ------------------------------------------------------------ guests

    private function guestTtl(): int
    {
        return max(1, (int) ($this->cfg['guests']['ttl_days'] ?? 7)) * 86400000;
    }

    /** Deletes a guest for good: its data, its names, its account. */
    private function dropGuest(string $id): void
    {
        $this->economy()->sweep();
        $this->db->tx(function () use ($id) {
            $this->erase($id);
        });
    }

    /** Deletes the guests unused for `ttl_days` (at most once a minute, unless `$force`), as the Node hub. */
    private function sweepGuests(bool $force = false): void
    {
        if (!is_array($this->cfg['guests'])) {
            return;
        }
        $at = (int) ($this->db->one("SELECT v FROM m2p_kv WHERE k = 'guests_swept'")['v'] ?? 0);
        if (!$force && $this->now() - $at < 60000) {
            return;
        }
        $this->db->upsert('m2p_kv', ['k' => 'guests_swept', 'v' => (string) $this->now()], ['k']);
        $this->db->run("DELETE FROM m2p_kv WHERE k LIKE 'guestip:%' AND v < ?", ['[' . ($this->now() - 3600000)]); // addresses, kept an hour
        foreach ($this->db->all('SELECT id FROM m2p_accounts WHERE guest = 1 AND seen < ? LIMIT 1000', [$this->now() - $this->guestTtl()]) as $r) {
            $this->dropGuest($r['id']);
        }
    }

    /** A guest account: no email or password, nothing kept on the hub until it upgrades. */
    private function guest(array $c): array
    {
        $g = $this->cfg['guests'];
        if (!is_array($g)) {
            throw new Fail(400, 'guests_disabled');
        }
        if ($this->status()['maintenance']) {
            throw new Fail(503, 'maintenance');
        }
        $this->sweepGuests(true);
        if ((int) $this->db->one('SELECT COUNT(*) AS n FROM m2p_accounts WHERE guest = 1')['n'] >= max(1, (int) ($g['max'] ?? 100000))) {
            throw new Fail(503, 'guests_full');
        }
        // Guests made from this address in the last hour, the latest first (`sweepGuests` forgets old ones by it).
        $this->db->tx(function () use ($g) {
            $k = 'guestip:' . self::rateKey($this->ip);
            $this->db->upsert('m2p_kv', ['k' => $k, 'v' => '[]'], ['k'], []);
            $made = json_decode((string) $this->db->one('SELECT v FROM m2p_kv WHERE k = ?' . $this->db->forUpdate(), [$k])['v'], true);
            $recent = array_values(array_filter(is_array($made) ? $made : [], fn ($at) => is_int($at) && $at > $this->now() - 3600000));
            if (count($recent) >= max(1, (int) ($g['per_ip_per_hour'] ?? 5))) {
                throw new Fail(429, 'rate_limited');
            }
            $this->db->upsert('m2p_kv', ['k' => $k, 'v' => json_encode([$this->now(), ...$recent])], ['k']);
        });
        $a = ['id' => $this->uuid(), 'email' => null, 'banned' => 0, 'sv' => 0, 'guest' => 1, 'seen' => $this->now()];
        $this->db->run('INSERT INTO m2p_accounts (id, email, banned, sv, created, guest, seen) VALUES (?, NULL, 0, 0, ?, 1, ?)', [$a['id'], $this->now(), $this->now()]);
        return ['token' => $this->issue($a), 'account' => $this->view($a)];
    }

    /**
     * An edge hub of `edges` comes in by its key: an account of its own, made the first time, with
     * neither email nor password. What it signs is for this hub and this minute.
     */
    private function edgeIn(array $c): array
    {
        $b = $this->json($c);
        $key = self::match(self::HEX64, $b->key ?? null);
        $at = self::int($b->at ?? null);
        $sig = self::str($b->sig ?? null, 256);
        $hub = bin2hex(sodium_crypto_sign_publickey($this->hubKeyPair()));
        if (!isset($this->edges()[$key]) || abs($this->now() - $at) > 60000 || !Canonical::verify($key, (object) ['t' => 'm2p.edge', 'hub' => $hub, 'at' => $at], $sig)) {
            throw new Fail(401, 'unauthorized');
        }
        $find = fn () => $this->db->one('SELECT a.* FROM m2p_keys k JOIN m2p_accounts a ON a.id = k.account WHERE k.pk = ? AND k.retired IS NULL', [$key]);
        $a = $find();
        if (!$a) {
            try {
                $this->db->tx(function () use ($key) {
                    $id = $this->uuid();
                    $this->db->run('INSERT INTO m2p_accounts (id, email, banned, sv, created) VALUES (?, NULL, 0, 0, ?)', [$id, $this->now()]);
                    $this->db->run('INSERT INTO m2p_keys (pk, account, added) VALUES (?, ?, ?)', [$key, $id, $this->now()]);
                });
            } catch (\PDOException) {
                // It came in twice at once: the other one made it.
            }
            $a = $find() ?? throw new Fail(401, 'unauthorized');
        }
        $this->notBanned($a);
        return ['token' => $this->issue($a), 'account' => $this->view($a)];
    }

    /**
     * A guest becomes a full account, with an email and a password or with Google (`credential`): the
     * same account, characters and friends. A Google user that has an account here already: `google_taken`.
     */
    private function upgrade(array $c): array
    {
        $a = $this->authed($c);
        if (!(int) ($a['guest'] ?? 0)) {
            throw new Fail(409, 'not_guest');
        }
        $b = $this->json($c);
        $sub = $hash = null;
        if (isset($b->credential)) {
            [$claims, $has] = $this->googleUser($b->credential);
            if ($has) {
                throw new Fail(409, 'google_taken');
            }
            $sub = $claims['sub'];
            $email = $this->googleEmail($claims);
        } else {
            $email = strtolower(trim(self::str($b->email ?? null, 254)));
            $pw = self::str($b->password ?? null, 200);
            if (!self::validEmail($email)) {
                throw new Fail(400, 'invalid_email');
            }
            self::checkPassword($pw);
            if ($this->db->one('SELECT 1 FROM m2p_accounts WHERE email = ?', [$email])) {
                throw new Fail(409, 'email_taken');
            }
            $hash = password_hash($pw, PASSWORD_BCRYPT, ['cost' => (int) $this->cfg['bcrypt_cost']]);
        }
        try {
            $n = $this->db->run('UPDATE m2p_accounts SET email = ?, hash = ?, google_sub = ?, guest = 0, seen = 0 WHERE id = ? AND guest = 1', [$email, $hash, $sub, $a['id']])->rowCount();
        } catch (\PDOException) {
            throw new Fail(409, $sub === null ? 'email_taken' : 'google_taken'); // race on the unique index
        }
        if ($n === 0) {
            throw new Fail(409, 'not_guest'); // upgraded (or expired) meanwhile
        }
        $a = $this->db->one('SELECT * FROM m2p_accounts WHERE id = ?', [$a['id']]);
        return ['token' => $this->issue($a), 'account' => $this->view($a)];
    }

    private function ownsKey(array $a, mixed $k): string
    {
        $ok = is_string($k) && (isset($a['keys'])
            ? in_array($k, $a['keys'], true) // edge ticket: keys travel inside the ticket
            : (bool) $this->db->one('SELECT 1 FROM m2p_keys WHERE pk = ? AND account = ? AND retired IS NULL', [$k, $a['id']]));
        if (!$ok) {
            throw new Fail(403, 'forbidden');
        }
        return $k;
    }

    /** Short-lived, stateless ticket for edge hubs (signalling only). */
    private function edgeTicket(array $c): array
    {
        $a = $this->authed($c);
        $keys = array_column($this->db->all('SELECT pk FROM m2p_keys WHERE account = ? AND retired IS NULL ORDER BY pk', [$a['id']]), 'pk');
        $exp = intdiv($this->now(), 1000) + (int) $this->cfg['edge_ticket_ttl'];
        $payload = self::b64url(json_encode(['t' => 'edge', 'sub' => $a['id'], 'keys' => $keys, 'iat' => $this->now(), 'exp' => $exp, 'r' => self::rolesOf($a)]));
        return ['ticket' => $payload . '.' . $this->hmac('edge|' . $payload), 'expires' => $exp];
    }

    /** Voids the edge tickets of an account (ban, erasure): edges pull this list. */
    private function revoke(string $account): void
    {
        $this->db->upsert('m2p_revocations', ['account' => $account, 'at' => $this->now()], ['account']);
    }

    /** Anchor hub → edges: accounts whose tickets are void. Authenticated with the shared secret. */
    private function revocations(array $c): array
    {
        if (!preg_match('/^Edge (\d{1,16})\.([0-9a-f]{64})$/D', (string) ($c['headers']['authorization'] ?? ''), $m)
            || abs($this->now() - (int) $m[1]) > 60000 || !hash_equals($this->hmac('revocations|' . $m[1]), $m[2])) {
            throw new Fail(401, 'unauthorized');
        }
        // Older revocations only cover expired tickets; 5 minutes more for an edge whose clock is behind.
        $this->db->run('DELETE FROM m2p_revocations WHERE at < ?', [$this->now() - (int) $this->cfg['edge_ticket_ttl'] * 1000 - 300000]);
        $since = max(0, self::qInt($c['query'], 'since', 0));
        $rows = $this->db->all('SELECT account, at FROM m2p_revocations WHERE at >= ? ORDER BY at LIMIT 100000', [$since]);
        return ['revocations' => array_map(static fn ($r) => ['account' => $r['account'], 'at' => (int) $r['at']], $rows), 'now' => $this->now(), 'status' => $this->status()];
    }

    /** Edge hubs: refresh revocations from the anchor hub at most every `revocation_poll_seconds` (fails open). */
    private function pullRevocations(): void
    {
        $home = rtrim((string) $this->cfg['home_url'], '/');
        if ($home === '') {
            return;
        }
        $last = (int) ($this->db->one("SELECT v FROM m2p_kv WHERE k = 'revocations_at'")['v'] ?? 0);
        // A clock set back (NTP, a machine without a battery-backed clock) must not stop the polls until it catches up.
        $elapsed = $this->now() - $last;
        if ($elapsed >= 0 && $elapsed < (int) $this->cfg['revocation_poll_seconds'] * 1000) {
            return;
        }
        $this->db->upsert('m2p_kv', ['k' => 'revocations_at', 'v' => (string) $this->now()], ['k']);
        // Signed with the anchor hub's time (its clock minus ours, learnt below): it accepts 60 s either
        // way, and an edge whose clock was further off was refused every time and stopped hearing of bans.
        $offset = (int) ($this->db->one("SELECT v FROM m2p_kv WHERE k = 'home_clock_offset'")['v'] ?? 0);
        // From the last answer that arrived, by the anchor hub's own clock: counting from the last
        // attempt lost every ban made during an outage longer than a minute.
        $since = (int) ($this->db->one("SELECT v FROM m2p_kv WHERE k = 'revocations_since'")['v'] ?? 0);
        $ask = function () use ($home, $since, &$offset): array {
            $ts = (string) ($this->now() + $offset);
            return Http::json('GET', $home . '/v1/edge/revocations?since=' . max(0, $since - 60000), ['Authorization: Edge ' . $ts . '.' . $this->hmac('revocations|' . $ts)], '', 2);
        };
        [$status, $data] = $ask();
        if ($status === 401) {
            // Perhaps our clock: read the anchor hub's (public /health) and try once more.
            [$hs, $health] = Http::json('GET', $home . '/v1/health', [], '', 2);
            if ($hs === 200 && is_int($health['time'] ?? null)) {
                $offset = $health['time'] - $this->now();
                if (abs($offset) > 30000) {
                    error_log('mesh2play edge hub: this server\'s clock is ' . intdiv($offset, 1000) . ' s off the anchor hub\'s; using the anchor hub\'s time (set up NTP)');
                }
                $this->db->upsert('m2p_kv', ['k' => 'home_clock_offset', 'v' => (string) $offset], ['k']);
                [$status, $data] = $ask();
            }
        }
        if ($status !== 200 || !is_array($data['revocations'] ?? null)) {
            return; // home unreachable: keep the last list (tickets still expire)
        }
        // An edge hub follows the anchor hub's status.
        $home = $data['status'] ?? null;
        if (is_array($home) && is_int($home['rev'] ?? null) && is_bool($home['maintenance'] ?? null)) {
            $this->statusCache = self::statusOf((string) json_encode($home));
            $this->db->upsert('m2p_kv', ['k' => 'status', 'v' => json_encode($this->statusCache)], ['k']);
            $this->forgetStatus();
        }
        $this->db->tx(function () use ($data) {
            foreach (array_slice($data['revocations'], 0, 100000) as $r) {
                if (is_string($r['account'] ?? null) && strlen($r['account']) <= 36 && is_int($r['at'] ?? null)) {
                    $old = (int) ($this->db->one('SELECT at FROM m2p_revocations WHERE account = ?', [$r['account']])['at'] ?? 0);
                    $this->db->upsert('m2p_revocations', ['account' => $r['account'], 'at' => max($old, $r['at'])], ['account']);
                }
            }
            if (is_int($data['now'] ?? null)) {
                $this->db->upsert('m2p_kv', ['k' => 'revocations_since', 'v' => (string) $data['now']], ['k']);
            }
        });
    }

    /** Session token (anchor hub) or edge ticket (any hub sharing the secret). */
    private function signalAuth(array $c): array
    {
        $token = (string) preg_replace('/^Bearer /', '', (string) ($c['headers']['authorization'] ?? ''));
        $parts = explode('.', $token);
        if (count($parts) === 2 && hash_equals($this->hmac('edge|' . $parts[0]), $parts[1])) {
            $t = json_decode((string) base64_decode(strtr($parts[0], '-_', '+/')), true);
            if (is_array($t) && ($t['t'] ?? '') === 'edge' && is_array($t['keys'] ?? null) && (int) ($t['exp'] ?? 0) * 1000 >= $this->now()) {
                $this->pullRevocations();
                $at = $this->db->one('SELECT at FROM m2p_revocations WHERE account = ?', [(string) $t['sub']])['at'] ?? null;
                if ($at === null || (int) $at < (int) ($t['iat'] ?? 0)) {
                    if (!$this->mayEnter((string) $t['sub'], is_array($t['r'] ?? null) ? array_values(array_filter($t['r'], 'is_string')) : [])) {
                        throw new Fail(503, 'maintenance');
                    }
                    return ['id' => (string) $t['sub'], 'keys' => array_values(array_filter($t['keys'], 'is_string'))];
                }
            }
            throw new Fail(401, 'unauthorized');
        }
        if ($this->cfg['edge_only']) {
            throw new Fail(401, 'unauthorized');
        }
        return $this->authed($c);
    }

    /** The one email rule of both hubs (see validEmail in server.ts). */
    private const EMAIL = '/^(?=.{1,64}@)[a-z0-9!#$%&\'*+\/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&\'*+\/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/D';

    public static function validEmail(string $email): bool
    {
        return strlen($email) <= 254 && preg_match(self::EMAIL, $email) === 1;
    }

    private static function checkPassword(string $pw): void
    {
        if (str_contains($pw, "\0")) {
            throw new Fail(400, 'bad_request'); // bcrypt refuses NUL characters
        }
        if (mb_strlen($pw) < 8) {
            throw new Fail(400, 'too_short');
        }
        if (strlen($pw) > 72) {
            throw new Fail(400, 'too_long');
        }
        if (in_array(mb_strtolower($pw), self::COMMON, true)) {
            throw new Fail(400, 'too_common');
        }
    }

    /** A fresh token for a session that is still valid (rolling sessions); same rules as the Node hub. */
    private function renew(array $c): array
    {
        $a = $this->authed($c);
        return ['token' => $this->issue($a), 'account' => $this->view($a)];
    }

    /** Ends every session of the account, on every device (tokens are stateless: the session version moves on). */
    private function logoutAll(array $c): array
    {
        $a = $this->authed($c);
        $this->db->run('UPDATE m2p_accounts SET sv = sv + 1 WHERE id = ?', [$a['id']]);
        return ['ok' => true];
    }

    /** Changes the password (current one required); every other session ends. */
    private function changePassword(array $c): array
    {
        $a = $this->authed($c);
        $b = $this->json($c);
        $pw = self::str($b->password ?? null, 200);
        $next = self::str($b->newPassword ?? null, 200);
        $row = $this->db->one('SELECT * FROM m2p_accounts WHERE id = ?', [$a['id']]);
        $k = 'password:' . $a['id'];
        $this->throttle($k);
        if (!$row || $row['hash'] === null || !password_verify($pw, (string) $row['hash'])) {
            throw new Fail(401, 'invalid_credentials');
        }
        self::checkPassword($next);
        $hash = password_hash($next, PASSWORD_BCRYPT, ['cost' => (int) $this->cfg['bcrypt_cost']]);
        $this->db->run('UPDATE m2p_accounts SET hash = ?, sv = sv + 1 WHERE id = ?', [$hash, $a['id']]);
        $this->db->run('DELETE FROM m2p_throttle WHERE k = ?', [$k]);
        $row = $this->db->one('SELECT * FROM m2p_accounts WHERE id = ?', [$a['id']]);
        return ['token' => $this->issue($row), 'account' => $this->view($row)];
    }

    private function register(array $c): array
    {
        if ($this->status()['maintenance']) {
            throw new Fail(503, 'maintenance');
        }
        $b = $this->json($c);
        $email = strtolower(trim(self::str($b->email ?? null, 254)));
        $pw = self::str($b->password ?? null, 200);
        if (!self::validEmail($email)) {
            throw new Fail(400, 'invalid_email');
        }
        self::checkPassword($pw);
        if ($this->db->one('SELECT 1 FROM m2p_accounts WHERE email = ?', [$email])) {
            throw new Fail(409, 'email_taken');
        }
        $hash = password_hash($pw, PASSWORD_BCRYPT, ['cost' => (int) $this->cfg['bcrypt_cost']]);
        $a = ['id' => $this->uuid(), 'email' => $email, 'hash' => $hash, 'banned' => 0, 'sv' => 0];
        try {
            $this->db->run('INSERT INTO m2p_accounts (id, email, hash, banned, sv, created) VALUES (?, ?, ?, 0, 0, ?)', [$a['id'], $email, $hash, $this->now()]);
        } catch (\PDOException) {
            throw new Fail(409, 'email_taken'); // race on the unique index
        }
        return ['token' => $this->issue($a), 'account' => $this->view($a)];
    }

    /**
     * One more try at a password: 5 failures lock for 1 min, doubling on every lock up to 1 h (same
     * as the Node hub). Counted before the slow comparison, or many at once would all be let
     * through; the right password deletes the row.
     */
    private function throttle(string $k): void
    {
        $this->db->ephemeralTx(function () use ($k) {
            $this->db->upsert('m2p_throttle', ['k' => $k, 'failures' => 0, 'locked_until' => 0, 'locks' => 0], ['k'], []);
            ['failures' => $failures, 'locked_until' => $until, 'locks' => $locks] = array_map('intval', $this->db->one('SELECT failures, locked_until, locks FROM m2p_throttle WHERE k = ?' . $this->db->forUpdate(), [$k]));
            if ($until > $this->now()) {
                throw new Fail(429, 'locked');
            }
            if (++$failures >= 5) {
                $until = $this->now() + min(3600000, 60000 * (2 ** $locks));
                $locks++;
                $failures = 0;
            }
            $this->db->run('UPDATE m2p_throttle SET failures = ?, locked_until = ?, locks = ? WHERE k = ?', [$failures, $until, $locks, $k]);
        });
        if (random_int(0, 99) === 0 && (int) $this->db->one('SELECT COUNT(*) AS n FROM m2p_throttle')['n'] > 100000) {
            // Many keys = someone trying random emails. Forget every key that was never locked (at
            // most 4 failures: forgetting them gives an attacker who paid 100,000 requests 4 more
            // guesses), and locks that ended a day ago. Keys locked now, or lately, stay. Two
            // failures per random email used to be kept forever, so the table grew without end.
            $this->db->run('DELETE FROM m2p_throttle WHERE locked_until < ? AND (locks = 0 OR locked_until < ?)', [$this->now(), $this->now() - 86400000]);
        }
    }

    private function login(array $c): array
    {
        $b = $this->json($c);
        $email = strtolower(trim(self::str($b->email ?? null, 254)));
        $pw = self::str($b->password ?? null, 200);
        $k = 'email:' . $email;
        $this->throttle($k);
        $a = $this->db->one('SELECT * FROM m2p_accounts WHERE email = ?', [$email]);
        // Always run a bcrypt comparison so timing does not reveal which emails exist.
        // At the configured cost: a fixed 12 told missing emails apart on hubs set to another cost.
        $dummy = sprintf('$2y$%02d$abcdefghijklmnopqrstuuJ3k1PE0lUo0Uq7l2V4Xk8sPS0yYq1C2', min(31, max(4, (int) $this->cfg['bcrypt_cost'])));
        $ok = password_verify($pw, $a['hash'] ?? $dummy);
        if (!$ok || !$a) {
            throw new Fail(401, 'invalid_credentials');
        }
        $this->db->run('DELETE FROM m2p_throttle WHERE k = ?', [$k]);
        $this->notBanned($a);
        $this->gate($a);
        return ['token' => $this->issue($a), 'account' => $this->view($a)];
    }

    /**
     * Who a Google credential says it is (an ID token, RS256, checked against Google's public keys);
     * its claims, and the account that Google user has here, if any.
     *
     * @return array{array<string, mixed>, array<string, mixed>|null}
     */
    private function googleUser(mixed $credential): array
    {
        $clientId = (string) $this->cfg['google_client_id'];
        if ($clientId === '') {
            throw new Fail(400, 'google_disabled');
        }
        $jwt = self::str($credential, 4096);
        $claims = Jwt::verifyRs256($jwt, Jwt::jwks((string) $this->cfg['google_jwks'], (string) $this->cfg['data_dir']));
        if (!$claims || ($claims['aud'] ?? null) !== $clientId || !in_array($claims['iss'] ?? '', ['https://accounts.google.com', 'accounts.google.com'], true)
            || (int) ($claims['exp'] ?? 0) < intdiv($this->now(), 1000) || !is_string($claims['sub'] ?? null)) {
            throw new Fail(401, 'google_invalid');
        }
        return [$claims, $this->db->one('SELECT * FROM m2p_accounts WHERE google_sub = ?', [$claims['sub']]) ?: null];
    }

    /**
     * The email an account gets from Google, as the Node hub: a verified one (`email_verified` may come
     * as true or "true"), valid by the one rule of both hubs (trimmed, A–Z lowered), that no account
     * has (never merged with it); null otherwise.
     *
     * @param array<string, mixed> $claims
     */
    private function googleEmail(array $claims): ?string
    {
        $verified = in_array($claims['email_verified'] ?? false, [true, 'true'], true);
        $email = $verified && is_string($claims['email'] ?? null) ? strtolower(trim($claims['email'])) : '';
        return self::validEmail($email) && !$this->db->one('SELECT 1 FROM m2p_accounts WHERE email = ?', [$email]) ? $email : null;
    }

    /** Signs in with Google; the first time, an account of its own. */
    private function google(array $c): array
    {
        [$claims, $a] = $this->googleUser($this->json($c)->credential ?? null);
        if (!$a && $this->status()['maintenance']) {
            throw new Fail(503, 'maintenance');
        }
        if (!$a) {
            $email = $this->googleEmail($claims);
            $a = ['id' => $this->uuid(), 'email' => $email, 'banned' => 0, 'sv' => 0];
            $this->db->run('INSERT INTO m2p_accounts (id, email, google_sub, banned, sv, created) VALUES (?, ?, ?, 0, 0, ?)', [$a['id'], $email, $claims['sub'], $this->now()]);
        }
        $this->notBanned($a);
        $this->gate($a);
        return ['token' => $this->issue($a), 'account' => $this->view($a)];
    }

    private function addKey(array $c): array
    {
        $a = $this->authed($c);
        $b = $this->json($c);
        $pk = self::match(self::HEX64, $b->publicKey ?? null);
        $proof = self::str($b->proof ?? null, 256);
        $msg = (object) ['t' => 'mesh2play-key', 'account' => $a['id']];
        if (!Canonical::verify($pk, $msg, $proof)) {
            throw new Fail(400, 'bad_signature');
        }
        $owner = $this->db->one('SELECT account FROM m2p_keys WHERE pk = ?', [$pk]);
        if ($owner && $owner['account'] !== $a['id']) {
            throw new Fail(409, 'conflict');
        }
        $active = $owner && $this->db->one('SELECT 1 FROM m2p_keys WHERE pk = ? AND retired IS NULL', [$pk]);
        if (!$active) {
            $this->db->tx(function () use ($a, $pk) {
                $this->db->lockRows('m2p_accounts', 'id', [$a['id']]);
                // A sixth device (or a browser whose data was cleared: a new key) used to be refused
                // with too_many_keys, locking the player out. The oldest key is retired instead;
                // that device registers again when it comes back. Same rule as the Node hub.
                $live = $this->db->all('SELECT pk FROM m2p_keys WHERE account = ? AND retired IS NULL ORDER BY added, pk', [$a['id']]);
                if (count($live) >= 5) {
                    $old = $live[0]['pk'];
                    $this->db->run('UPDATE m2p_keys SET retired = ? WHERE pk = ?', [$this->now(), $old]);
                    $this->db->run('DELETE FROM m2p_presence WHERE peer = ?', [$old]);
                    foreach ($this->db->all('SELECT pk FROM m2p_keys WHERE account = ? AND retired IS NOT NULL ORDER BY retired DESC, added DESC, pk LIMIT 100 OFFSET 100', [$a['id']]) as $r) {
                        $this->db->run('DELETE FROM m2p_keys WHERE pk = ?', [$r['pk']]);
                    }
                }
                $this->db->upsert('m2p_keys', ['pk' => $pk, 'account' => $a['id'], 'retired' => null, 'added' => $this->now()], ['pk']);
            });
        }
        return $this->view($a);
    }

    // ---------------------------------------------------------- signalling

    private function announce(array $c): array
    {
        $a = $this->signalAuth($c);
        $b = $this->json($c);
        $room = self::match(self::ROOM, $b->room ?? null);
        $peer = $this->ownsKey($a, self::match(self::HEX64, $b->peer ?? null));
        $this->takeSeat($a['id'], $peer, property_exists($b, 'tab') ? self::match(self::TAB, $b->tab) : 'main');
        $t = $this->now();
        // Expired presence is skipped by every read; deleting it on each announce made every worker
        // delete (and lock) the same rows at once: PostgreSQL stopped answering at 200 players.
        if (random_int(0, 49) === 0) {
            $this->db->ephemeralTx(fn () => $this->db->run('DELETE FROM m2p_presence WHERE expires < ?', [$t]));
        }
        $this->present($room, $peer, $t, property_exists($b, 'info') ? self::match(self::INFO, $b->info) : '');
        // Most recently active first (they poll often, so they answer a newcomer fast), as in the Node hub,
        // with the public part of each one's note (device, network, place on the Netmap): a player
        // chooses its neighbours before linking. The rest of the note stays for staff.
        // (Both DESC: the index is read from its end, and only this many; with `peer ASC` MariaDB sorted the whole room each time.)
        $rows = $this->db->all('SELECT peer, info FROM m2p_presence WHERE room = ? AND peer <> ? AND expires >= ? ORDER BY expires DESC, peer DESC LIMIT 50', [$room, $peer, $t]);
        // And how many are in it (this one too): in a big room only a few greet (`HubSignaler`).
        // Counted only when the list is full; otherwise it is the list and this one.
        $n = count($rows) < 50 ? count($rows) + 1 : (int) ($this->db->one('SELECT COUNT(*) AS n FROM m2p_presence WHERE room = ? AND expires >= ?', [$room, $t])['n'] ?? 0);
        return ['peers' => array_column($rows, 'peer'), 'notes' => array_map(fn ($r) => self::publicNote((string) ($r['info'] ?? '')), $rows), 'n' => $n];
    }

    /** The part of a presence note other players see: device (`d`), network (`m`, `v`), place on the Netmap (`g`). */
    private static function publicNote(string $info): string
    {
        return implode(';', array_values(array_filter(explode(';', $info), fn ($kv) => in_array(explode('=', $kv)[0], ['d', 'm', 'v', 'g'], true))));
    }

    /**
     * Leaving a room: the place is free at once, instead of after 60 s without polling. Only the key's
     * own account can take it out; leaving a room it is not in is fine.
     */
    private function leaveRoom(array $c): array
    {
        $a = $this->signalAuth($c);
        $b = $this->json($c);
        $room = self::match(self::ROOM, $b->room ?? null);
        $peer = $this->ownsKey($a, self::match(self::HEX64, $b->peer ?? null));
        $this->db->ephemeralTx(fn () => $this->db->run('DELETE FROM m2p_presence WHERE room = ? AND peer = ?', [$room, $peer]));
        return [];
    }

    /** How many players a room holds at most: the longest `room_limits` prefix, else `max_room_peers`. */
    private function roomLimit(string $room): int
    {
        $max = (int) ($this->cfg['max_room_peers'] ?? 64);
        $limits = (array) ($this->cfg['room_limits'] ?? []) + ['m:' => Rooms::WORLD_PLAYERS, 'w:' => Rooms::WORLD_PLAYERS, 'r:' => max($max, Rooms::mostSeats($this->cfg['room_types']))];
        $limit = null;
        $longest = -1;
        foreach ($limits as $prefix => $n) {
            $prefix = (string) $prefix;
            if (strlen($prefix) > $longest && str_starts_with($room, $prefix)) {
                $limit = (int) $n;
                $longest = strlen($prefix);
            }
        }
        return max(1, $limit ?? $max);
    }

    /**
     * Puts `peer` in `room` (or keeps it there) for 60 s. A player not in the room yet comes in only
     * while there is a place. Requests run at the same time on several workers, so a newcomer is
     * written first and counted after: if the room turns out to be over its limit (others came in at
     * the same instant), the newcomer leaves again with `room_full`. The room never holds more; at
     * worst two players arriving together both have to try again.
     */
    private function present(string $room, string $peer, int $t, string $info = ''): void
    {
        $count = fn () => (int) $this->db->one('SELECT COUNT(*) AS n FROM m2p_presence WHERE room = ? AND expires >= ?', [$room, $t])['n'];
        $already = (bool) $this->db->one('SELECT 1 FROM m2p_presence WHERE room = ? AND peer = ? AND expires >= ?', [$room, $peer, $t]);
        $limit = $this->roomLimit($room);
        if (!$already && $count() >= $limit) {
            throw new Fail(409, 'room_full');
        }
        $this->db->ephemeralTx(fn () => $this->db->upsert('m2p_presence', ['room' => $room, 'peer' => $peer, 'expires' => $t + 60000, 'info' => $info], ['room', 'peer']));
        if (!$already && $count() > $limit) {
            $this->db->ephemeralTx(fn () => $this->db->run('DELETE FROM m2p_presence WHERE room = ? AND peer = ?', [$room, $peer]));
            throw new Fail(409, 'room_full');
        }
    }

    // ------------------------------------------------------------------ rooms with seats

    private const ROOM_ID = '/^[0-9a-f]{16}$/D';

    private function rooms(): Rooms
    {
        $r = $this->rooms ??= new Rooms($this->db, $this->cfg['room_types'], fn () => $this->now(), fn (array $v) => bin2hex(sodium_crypto_sign_detached(Canonical::encode(self::toObj($v)), sodium_crypto_sign_secretkey($this->hubKeyPair()))));
        if (random_int(0, 49) === 0) {
            $r->sweep(); // lapsed seats, rooms without players and old links, now and then
        }
        return $r;
    }

    /** The hub's Ed25519 key, made from its secret (edge hubs share it), as in the Node hub: seats and kicks are signed with it. */
    private function hubKeyPair(): string
    {
        return $this->hubKeyPair ??= sodium_crypto_sign_seed_keypair(hash_hmac('sha256', 'ed25519|hub-key', (string) $this->cfg['secret'], true));
    }

    /** Who asks: the account, whether it is a guest, and whether it is staff with `rooms`. */
    private function roomCaller(array $c): array
    {
        $a = $this->authed($c);
        $p = $this->permsOf(self::rolesOf($a));
        return ['id' => (string) $a['id'], 'guest' => (bool) (int) ($a['guest'] ?? 0), 'staff' => in_array('*', $p, true) || in_array('rooms', $p, true), 'row' => $a];
    }

    private function areFriends(string $a, string $b): bool
    {
        return (bool) $this->db->one("SELECT 1 FROM m2p_friends WHERE a = ? AND b = ? AND status = 'friends'", [$a, $b]);
    }

    private function guildOf(string $account): ?string
    {
        $g = $this->db->one('SELECT guild FROM m2p_guild_members WHERE account = ?', [$account]);
        return $g === null ? null : (string) $g['guild'];
    }

    /** An optional body field: absent → null; present, it must pass `$ok` (null is not absent, as in the Node hub). */
    private static function opt(\stdClass $b, string $k, callable $ok): mixed
    {
        if (!property_exists($b, $k)) {
            return null;
        }
        if (!$ok($b->{$k})) {
            throw new Fail(400, 'bad_request');
        }
        return $b->{$k};
    }

    private static function between(int $min, int $max): \Closure
    {
        return static fn ($v) => is_int($v) && $v >= $min && $v <= $max;
    }

    private function roomList(array $c): array
    {
        $this->roomCaller($c);
        $filter = [];
        foreach ($c['query'] as $k => $v) {
            $k = (string) $k;
            if (str_starts_with($k, 's.') && strlen($k) > 2 && mb_strlen($k) <= 66 && mb_strlen((string) $v) <= 200) {
                $filter[substr($k, 2)] = (string) $v;
            }
        }
        return $this->rooms()->list((string) $c['query']['type'], $filter);
    }

    private function roomCreate(array $c): array
    {
        $who = $this->roomCaller($c);
        $b = $this->json($c);
        $body = [
            'type' => self::str($b->type ?? null, 32),
            'visibility' => self::opt($b, 'visibility', static fn ($v) => in_array($v, Rooms::VISIBILITIES, true)),
            'max' => self::opt($b, 'max', self::between(1, Rooms::MAX_PLAYERS)),
            'spectators' => self::opt($b, 'spectators', self::between(0, Rooms::MAX_PLAYERS)),
            'settings' => self::opt($b, 'settings', static fn ($v) => $v instanceof \stdClass),
            'invite' => self::opt($b, 'invite', static fn ($v) => is_array($v) && count($v) <= Rooms::MAX_INVITED && !array_filter($v, static fn ($a) => !is_string($a) || !preg_match(Rooms::ACCOUNT, $a))),
            'peer' => self::match(self::HEX64, $b->peer ?? null),
            'tab' => self::tabOf($b),
        ];
        $this->ownsKey($who['row'], $body['peer']);
        return $this->rooms()->create($who, $body, $this->guildOf($who['id']));
    }

    private function roomJoin(array $c): array
    {
        $who = $this->roomCaller($c);
        $b = $this->json($c);
        $as = self::opt($b, 'as', static fn ($v) => $v === 'player' || $v === 'spectator') ?? 'player';
        $peer = self::match(self::HEX64, $b->peer ?? null);
        $code = is_string($b->code ?? null) && preg_match('/^[A-Za-z0-9]{6}$/D', $b->code) ? $b->code : null;
        $link = $code === null && is_string($b->link ?? null) && preg_match('/^[0-9a-f]{24}$/D', $b->link) ? $b->link : null;
        if ($code === null && $link === null) {
            throw new Fail(400, 'bad_request');
        }
        $this->ownsKey($who['row'], $peer);
        return $this->rooms()->join($who, ($code !== null ? ['code' => $code] : ['link' => $link]) + ['as' => $as, 'peer' => $peer, 'tab' => self::tabOf($b)], fn ($a, $x) => $this->areFriends($a, $x), fn ($a) => $this->guildOf($a));
    }

    /** The room of the match this account is in (`POST /match`): {type, peer}. */
    private function roomMatch(array $c): array
    {
        $b = $this->json($c);
        $type = self::str($b->type ?? null, 32);
        $peer = self::match(self::HEX64, $b->peer ?? null);
        $tab = self::tabOf($b);
        $who = $this->roomCaller($c);
        $this->ownsKey($who['row'], $peer);
        $m = $this->ticketView($who['id']);
        if ($m['status'] !== 'matched') {
            throw new Fail(404, 'not_found');
        }
        return $this->rooms()->matched($who, $m['room'], $m['players'], $type, $peer, $tab, fn ($a, $x) => $this->areFriends($a, $x), fn ($a) => $this->guildOf($a));
    }

    /** Quick play by room type ({type, mode?, peer}). */
    private function roomQuick(array $c): array
    {
        $b = $this->json($c);
        $mode = property_exists($b, 'mode') ? $b->mode : null;
        if (!is_string($b->type ?? null) || strlen($b->type) > 32 || !($mode === null && !property_exists($b, 'mode') || is_string($mode) && mb_strlen($mode) <= 64) || !is_string($b->peer ?? null) || !preg_match(self::HEX64, $b->peer)) {
            throw new Fail(400, 'bad_request');
        }
        $tab = self::tabOf($b);
        $who = $this->roomCaller($c);
        $this->ownsKey($who['row'], $b->peer);
        return $this->rooms()->quick($who, $b->type, $mode, $b->peer, $tab, fn ($a, $x) => $this->areFriends($a, $x), fn ($a) => $this->guildOf($a), $this->guildOf($who['id']));
    }

    private function roomSeat(array $c, string $id): array
    {
        $who = $this->roomCaller($c);
        $b = $this->json($c);
        $peer = self::match(self::HEX64, $b->peer ?? null);
        $tab = self::tabOf($b);
        $this->ownsKey($who['row'], $peer);
        return $this->rooms()->seat($who, self::match(self::ROOM_ID, $id), $peer, $tab);
    }

    /** The tab a room is asked from (none: an older client). */
    private static function tabOf(\stdClass $b): ?string
    {
        return property_exists($b, 'tab') ? self::match(self::TAB, $b->tab) : null;
    }

    private function roomKick(array $c, string $id): array
    {
        $who = $this->roomCaller($c);
        $b = $this->json($c);
        $player = self::str($b->player ?? null, 64);
        $ban = self::opt($b, 'ban', 'is_bool') ?? false;
        return $this->rooms()->kick($who, self::match(self::ROOM_ID, $id), $player, $ban);
    }

    private function roomLock(array $c, string $id): array
    {
        $who = $this->roomCaller($c);
        $locked = $this->json($c)->locked ?? null;
        if (!is_bool($locked)) {
            throw new Fail(400, 'bad_request');
        }
        return $this->rooms()->lock($who, self::match(self::ROOM_ID, $id), $locked);
    }

    private function roomTransfer(array $c, string $id): array
    {
        $who = $this->roomCaller($c);
        return $this->rooms()->transfer($who, self::match(self::ROOM_ID, $id), self::str($this->json($c)->player ?? null, 64));
    }

    private function roomSettings(array $c, string $id): array
    {
        $who = $this->roomCaller($c);
        $s = $this->json($c)->settings ?? null;
        if (!$s instanceof \stdClass) {
            throw new Fail(400, 'bad_request');
        }
        return $this->rooms()->settings($who, self::match(self::ROOM_ID, $id), $s);
    }

    private function roomInvite(array $c, string $id): array
    {
        $who = $this->roomCaller($c);
        $accounts = $this->json($c)->accounts ?? null;
        if (!is_array($accounts) || !$accounts || count($accounts) > 100 || array_filter($accounts, static fn ($a) => !is_string($a) || !preg_match(Rooms::ACCOUNT, $a))) {
            throw new Fail(400, 'bad_request');
        }
        return $this->rooms()->invite($who, self::match(self::ROOM_ID, $id), $accounts);
    }

    private function roomLink(array $c, string $id): array
    {
        $who = $this->roomCaller($c);
        $b = $this->json($c);
        $uses = self::opt($b, 'uses', self::between(1, Rooms::LINK_MAX_USES));
        $expiresIn = self::opt($b, 'expiresIn', self::between(60, Rooms::LINK_MAX_SECONDS));
        return $this->rooms()->link($who, self::match(self::ROOM_ID, $id), $uses, $expiresIn);
    }

    private const TAB = '/^[\w-]{1,64}$/D';

    /**
     * A seat for one tab of one device: refused past max_devices devices or max_tabs_per_device
     * tabs on a device. Seats last 60 s and polls renew them. Same rules as the Node hub.
     */
    private function takeSeat(string $account, string $peer, string $tab): void
    {
        $this->db->ephemeralTx(function () use ($account, $peer, $tab) {
            $this->db->lockRows('m2p_accounts', 'id', [$account]); // two tabs at once must not both fit
            $t = $this->now();
            $this->db->run('DELETE FROM m2p_seats WHERE account = ? AND expires < ?', [$account, $t]);
            if (!$this->db->one('SELECT 1 FROM m2p_seats WHERE account = ? AND peer = ? AND tab = ?', [$account, $peer, $tab])) {
                $maxDevices = (int) $this->cfg['max_devices'];
                $maxTabs = (int) $this->cfg['max_tabs_per_device'];
                $tabs = (int) $this->db->one('SELECT COUNT(*) AS n FROM m2p_seats WHERE account = ? AND peer = ?', [$account, $peer])['n'];
                if ($tabs === 0 && $maxDevices > 0 && (int) $this->db->one('SELECT COUNT(DISTINCT peer) AS n FROM m2p_seats WHERE account = ?', [$account])['n'] >= $maxDevices) {
                    throw new Fail(409, 'device_limit');
                }
                if ($tabs > 0 && $maxTabs > 0 && $tabs >= $maxTabs) {
                    throw new Fail(409, 'tab_limit');
                }
            }
            $this->db->upsert('m2p_seats', ['account' => $account, 'peer' => $peer, 'tab' => $tab, 'expires' => $t + 60000], ['account', 'peer', 'tab']);
        });
    }

    private function signalSend(array $c): array
    {
        $a = $this->signalAuth($c);
        $b = $this->json($c);
        $room = self::match(self::ROOM, $b->room ?? null);
        $from = $this->ownsKey($a, self::match(self::HEX64, $b->from ?? null));
        $to = self::match(self::HEX64, $b->to ?? null);
        $data = self::str($b->data ?? null, 16384);
        $t = $this->now();
        // Old signals are skipped by every read (`at >`): cleaned now and then, not on each of the
        // dozens of signals a WebRTC handshake sends (see announce).
        $id = $this->db->ephemeralTx(function () use ($room, $to, $from, $data, $t, $a) {
            // The recipient's presence row is locked until this signal is committed, so signals to one
            // player are committed in the order of their ids. Without it, two sent at once could
            // commit out of order (MySQL, PostgreSQL): a poll in between saw the later one, moved its
            // cursor past the earlier one, and that signal was never delivered: a lost ICE candidate,
            // and two players who never connected.
            $lock = $this->db->driver === 'sqlite' ? '' : ' FOR UPDATE';
            if (!$this->db->one('SELECT 1 FROM m2p_presence WHERE room = ? AND peer = ? AND expires >= ?' . $lock, [$room, $to, $t])) {
                throw new Fail(404, 'not_found');
            }
            // Only from inside the room, as in the Node hub: anyone could fill a player's queue from
            // outside with signals that buried the real ones.
            if (!$this->db->one('SELECT 1 FROM m2p_presence WHERE room = ? AND peer = ? AND expires >= ?', [$room, $from, $t])) {
                throw new Fail(403, 'forbidden');
            }
            if (random_int(0, 49) === 0) {
                $this->db->run('DELETE FROM m2p_signals WHERE at < ?', [$t - 120000]);
            }
            $this->db->run('INSERT INTO m2p_signals (room, to_peer, from_peer, data, at) VALUES (?, ?, ?, ?, ?)', [$room, $to, $from, $data, $t]);
            $id = (int) $this->db->pdo->lastInsertId();
            // Who signalled whom, kept 10 min (no addresses): see signalAttacked.
            $this->db->upsert('m2p_contacts', ['peer' => $to, 'account' => $a['id'], 'at' => $t], ['peer', 'account']);
            return $id;
        });
        if (random_int(0, 99) === 0) {
            $this->db->run('DELETE FROM m2p_contacts WHERE at < ?', [$t - 600000]); // otherwise only reports would clean it
        }
        return ['id' => $id];
    }

    /**
     * A host under a flood reports it. Three attacked hosts, reported by three different accounts
     * with standing, all signalled by the same account within 10 minutes flag that account for
     * the operator. The caller learns nothing back. Same rule as the Node hub.
     */
    private function signalAttacked(array $c): array
    {
        $a = $this->signalAuth($c);
        $b = $this->json($c);
        $peer = $this->ownsKey($a, self::match(self::HEX64, $b->peer ?? null));
        $standing = false;
        foreach ($a['keys'] ?? array_column($this->db->all('SELECT pk FROM m2p_keys WHERE account = ? AND retired IS NULL', [$a['id']]), 'pk') as $k) {
            $standing = $standing || $this->eligibleKey($k);
        }
        if (!$standing) {
            return ['recorded' => false]; // fresh accounts could frame others
        }
        $t = $this->now();
        $since = $t - 600000;
        $this->db->run('DELETE FROM m2p_attacked WHERE at < ?', [$since]);
        $this->db->run('DELETE FROM m2p_contacts WHERE at < ?', [$since]);
        $fresh = !$this->db->one('SELECT 1 FROM m2p_attacked WHERE peer = ?', [$peer]);
        $this->db->upsert('m2p_attacked', ['peer' => $peer, 'account' => $a['id'], 'at' => $t], ['peer']);
        if ($fresh) {
            $rows = $this->db->all('SELECT account FROM m2p_contacts WHERE peer = ? AND account <> ?', [$peer, $a['id']]);
            $all = [];
            foreach (array_column($rows, 'account') as $acc) {
                $n = (int) $this->db->one('SELECT COUNT(DISTINCT x.account) AS n FROM m2p_attacked x JOIN m2p_contacts c ON c.peer = x.peer WHERE c.account = ? AND x.account <> ?', [$acc, $acc])['n'];
                if ($n >= 3) {
                    $all[$acc] = $n;
                }
            }
            // When many did (a provider's network down, a popular room), it points to nobody.
            if (count($all) <= self::ATTACK_SUSPECTS) {
                foreach ($all as $acc => $n) {
                    if ($n === 3) {
                        $this->flag((string) $acc, 'ddos_suspect', 'signalled 3 hosts reported as attacked within 10 min; accounts that did: ' . count($all));
                    }
                }
            }
        }
        return ['recorded' => true];
    }

    private function poll(array $c): array
    {
        $a = $this->signalAuth($c);
        $q = $c['query'];
        $room = self::match(self::ROOM, $q['room'] ?? null);
        $peer = $this->ownsKey($a, $q['peer'] ?? null);
        $after = max(0, self::qInt($q, 'after', 0));
        $tab = array_key_exists('tab', $q) ? self::match(self::TAB, $q['tab']) : 'main';
        $info = array_key_exists('info', $q) ? self::match(self::INFO, $q['info']) : '';
        // Polling keeps the seat too; one that lapsed (a sleeping tab) is taken again, within the limits.
        if (!$this->db->one('SELECT 1 FROM m2p_seats WHERE account = ? AND peer = ? AND tab = ? AND expires >= ?', [$a['id'], $peer, $tab, $this->now() + 30000])) {
            $this->takeSeat($a['id'], $peer, $tab);
        }
        // With `also`: another room this player is already in (a joinWorld player's mesh and scene),
        // polled in the same request. One it is not in is left out (announcing there comes first).
        $t = $this->now();
        $also = null;
        if (array_key_exists('also', $q)) {
            $x = self::match(self::ROOM, $q['also']);
            if ($x !== $room && $this->db->one('SELECT 1 FROM m2p_presence WHERE room = ? AND peer = ? AND expires >= ?', [$x, $peer, $t])) {
                $also = $x;
            }
        }
        // Polling keeps a player present: without it, an idle player vanished from the room after
        // 60 s and nobody could connect to it any more. Refreshed at most every 30 s (cheap on SQLite).
        foreach ($also === null ? [$room] : [$room, $also] as $r) {
            if (!$this->db->one('SELECT 1 FROM m2p_presence WHERE room = ? AND peer = ? AND expires >= ?', [$r, $peer, $t + 30000])) {
                $this->present($r, $peer, $t, $info); // the note goes with the presence: at most every 30 s
            }
        }
        // Long-poll (opt-in: it keeps a PHP worker busy, so only where workers are plentiful). At most
        // `signal_wait_slots` polls wait at once: 300 players waiting on 4 workers left none for
        // anything else, and the whole hub (logins, saves, /health) stopped answering. A poll without
        // a slot answers at once, without `longPoll`, and the client polls at its normal pace.
        $max = (int) $this->cfg['signal_wait_max'];
        $wait = min($max, max(0, self::qInt($q, 'wait', 0)));
        $slot = $wait > 0 ? $this->waitSlot() : null;
        if ($slot === null) {
            $wait = 0;
        }
        $until = microtime(true) + $wait;
        while (true) {
            $rows = $also === null
                ? $this->db->all('SELECT id, room, from_peer, data FROM m2p_signals WHERE room = ? AND to_peer = ? AND id > ? AND at > ? ORDER BY id LIMIT 200', [$room, $peer, $after, $this->now() - 120000])
                : $this->db->all('SELECT id, room, from_peer, data FROM m2p_signals WHERE room IN (?, ?) AND to_peer = ? AND id > ? AND at > ? ORDER BY id LIMIT 200', [$room, $also, $peer, $after, $this->now() - 120000]);
            if ($rows || microtime(true) >= $until) {
                break;
            }
            usleep(250000);
            if (connection_aborted()) {
                break;
            }
        }
        if ($slot !== null) {
            flock($slot, LOCK_UN);
            fclose($slot);
        }
        $messages = array_map(static fn ($r) => ['id' => (int) $r['id'], 'from' => $r['from_peer'], 'data' => $r['data']] + ($also === null ? [] : ['room' => $r['room']]), $rows);
        $out = ['messages' => $messages, 'cursor' => $rows ? (int) end($rows)['id'] : $after];
        if ($wait > 0) {
            $out += ['longPoll' => true];
        }
        if ($also !== null) {
            $out += ['also' => true];
        }
        // With `mail=1`: the newest message waiting for this player (to it, its guild, its party). The
        // chat fetches its messages only when this grows, so a closed chat costs no requests. Not on an edge.
        if (($q['mail'] ?? '') === '1' && !$this->cfg['edge_only']) {
            $out['mail'] = (int) ($this->db->one(
                'SELECT MAX(id) AS m FROM m2p_messages WHERE to_acc = ? OR guild = (SELECT guild FROM m2p_guild_members WHERE account = ?) OR party = (SELECT party FROM m2p_party_members WHERE account = ?)',
                [$a['id'], $a['id'], $a['id']],
            )['m'] ?? 0);
        }
        $out['st'] = (int) $this->status()['rev'];
        return $out;
    }

    /**
     * One of `signal_wait_slots` lock files in `data_dir`, held while a poll waits (released by the
     * OS if the worker dies), or null when every slot is taken.
     *
     * @return resource|null
     */
    private function waitSlot()
    {
        $n = max(0, (int) $this->cfg['signal_wait_slots']);
        $start = random_int(0, max(0, $n - 1));
        for ($i = 0; $i < $n; $i++) {
            $f = @fopen(rtrim((string) $this->cfg['data_dir'], '/') . '/m2p-wait-' . (($start + $i) % $n) . '.lock', 'c');
            if ($f !== false && flock($f, LOCK_EX | LOCK_NB)) {
                return $f;
            }
            if ($f !== false) {
                fclose($f);
            }
        }
        return null;
    }

    // --------------------------------------------------------------- saves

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

    // ------------------------------------------------------------ characters
    // Several per account (`max_characters`, default 3), each with a hub-wide unique name and its
    // own save. Same rules as the Node hub.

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

    // -------------------------------------------------------- Proof-of-Play

    // ------------------------------------------------------------ real-money store

    /** @return array<string, array<string, mixed>> */
    private function products(): array
    {
        $out = [];
        foreach ((array) ($this->cfg['store']['products'] ?? []) as $p) {
            $out[(string) $p['id']] = $p;
        }
        return $out;
    }

    private function storeList(): array
    {
        $st = (array) $this->cfg['store'];
        $providers = array_values(array_filter([!empty($st['stripe']['secret_key']) ? 'stripe' : null, !empty($st['webhook_secret']) ? 'custom' : null,
            !empty($st['iap']['apple']) ? 'apple' : null, !empty($st['iap']['google']) ? 'google' : null]));
        return ['products' => array_values($this->products()), 'providers' => $providers];
    }

    private function checkout(array $c): array
    {
        $a = $this->member($c);
        $b = $this->json($c);
        $pid = self::str($b->product ?? null, 64);
        $provider = $b->provider ?? null;
        if (!in_array($provider, ['stripe', 'custom'], true)) {
            throw new Fail(400, 'bad_request');
        }
        $product = $this->products()[$pid] ?? throw new Fail(404, 'not_found');
        $st = (array) $this->cfg['store'];
        if (($provider === 'stripe' && empty($st['stripe']['secret_key'])) || ($provider === 'custom' && empty($st['webhook_secret']))) {
            throw new Fail(400, 'provider_unavailable');
        }
        $order = $this->economy()->createOrder($a['id'], $product, $provider);
        if ($provider === 'custom') {
            return ['order' => $order, 'url' => null];
        }
        $url = Payments::stripeCheckout($st, $order, $product);
        if ($url === null) {
            $this->economy()->refund($order['id']); // never leave a payable order without a session
            throw new Fail(400, 'provider_unavailable');
        }
        return ['order' => $order, 'url' => $url];
    }

    private function stripeWebhook(array $c): array
    {
        $secret = (string) ($this->cfg['store']['stripe']['webhook_secret'] ?? '');
        if (!Payments::verifyStripe($c['headers']['stripe-signature'] ?? null, $c['raw'], $secret, intdiv($this->now(), 1000))) {
            throw new Fail(401, 'unauthorized');
        }
        $ev = json_decode($c['raw'], true);
        if (!is_array($ev)) {
            throw new Fail(400, 'bad_request'); // signed but not JSON: as in the Node hub
        }
        $obj = $ev['data']['object'] ?? [];
        $orderId = $obj['client_reference_id'] ?? ($obj['metadata']['order'] ?? null);
        $type = $ev['type'] ?? '';
        if (is_string($orderId) && ($type === 'checkout.session.async_payment_succeeded' || ($type === 'checkout.session.completed' && ($obj['payment_status'] ?? '') === 'paid'))) {
            $o = $this->economy()->order($orderId);
            if ($o && isset($obj['amount_total']) && ((int) $obj['amount_total'] !== (int) $o['amount'] || strtolower((string) ($obj['currency'] ?? $o['currency'])) !== $o['currency'])) {
                $this->flag($o['account'], 'order_amount_mismatch', $orderId); // defence in depth
            } else {
                $this->economy()->fulfil($orderId, $o ? ($this->products()[$o['product']] ?? null) : null);
            }
        }
        if (is_string($orderId) && $type === 'charge.refunded') {
            // Stripe sends charge.refunded for partial refunds too: only a full one refunds the order.
            if (($obj['refunded'] ?? true) === true) {
                $this->economy()->refund($orderId);
            } elseif ($o = $this->economy()->order($orderId)) {
                $this->flag($o['account'], 'order_partial_refund', $orderId);
            }
        }
        return ['received' => true];
    }

    private static function iapOrderId(string $provider, string $tx): string
    {
        return 'iap-' . substr(hash('sha256', $provider . '|' . $tx), 0, 32);
    }

    private function orderOut(array $o): array
    {
        return ['id' => $o['id'], 'account' => $o['account'], 'product' => $o['product'], 'provider' => $o['provider'], 'status' => $o['status'],
            'amount' => (int) $o['amount'], 'currency' => $o['currency'], 'created' => (int) $o['created']];
    }

    /** Redeems a purchase verified by its store, exactly once, for the account it was made for. */
    private function iap(array $c): array
    {
        $a = $this->member($c);
        $b = $this->json($c, 81920);
        $iap = (array) ($this->cfg['store']['iap'] ?? []);
        $provider = $b->provider ?? null;
        try {
            if ($provider === 'apple') {
                if (empty($iap['apple'])) {
                    throw new Fail(400, 'provider_unavailable');
                }
                $p = Iap::verifyAppleTransaction(self::str($b->transaction ?? null, 64000), $iap['apple'], $this->now());
            } elseif ($provider === 'google') {
                if (empty($iap['google'])) {
                    throw new Fail(400, 'provider_unavailable');
                }
                $sku = self::str($b->product ?? null, 150);
                $match = array_values(array_filter($this->products(), static fn ($x) => ($x['google'] ?? null) === $sku));
                if (!$match) {
                    throw new Fail(404, 'not_found');
                }
                $p = Iap::verifyGoogle($this->db, $iap['google'], $sku, self::str($b->token ?? null, 2048), $match[0]['google_type'] ?? 'product', $this->now());
            } else {
                throw new Fail(400, 'bad_request');
            }
        } catch (\RuntimeException $e) {
            $this->flag($a['id'], 'iap_invalid', substr($e->getMessage(), 0, 200));
            throw new Fail(400, 'invalid_purchase');
        }
        $product = array_values(array_filter($this->products(), static fn ($x) => ($x[$p['provider']] ?? null) === $p['storeProductId']))[0] ?? throw new Fail(404, 'not_found');
        // The purchase must name this account, or one player could redeem another's receipt.
        if (($iap['require_account_link'] ?? true) && $p['account'] !== strtolower($a['id'])) {
            throw new Fail(403, 'forbidden');
        }
        $id = self::iapOrderId($p['provider'], $p['transactionId']);
        $eco = $this->economy();
        $existing = $eco->order($id);
        if ($existing && $existing['account'] !== $a['id']) {
            throw new Fail(403, 'forbidden');
        }
        if ($p['revoked']) {
            if ($existing) {
                $eco->refund($id);
            }
            throw new Fail(409, 'invalid_purchase');
        }
        if (!$existing) {
            try {
                $eco->createOrder($a['id'], $product, $p['provider'], $id);
            } catch (\PDOException) {
                // A parallel request created it first: fall through and use theirs.
            }
        }
        $o = $eco->order($id) ?? throw new Fail(409, 'conflict');
        if ($o['account'] !== $a['id']) {
            throw new Fail(403, 'forbidden');
        }
        if ($o['status'] === 'pending') {
            $eco->fulfil($id, $product);
        }
        return $this->orderOut($eco->order($id));
    }

    /** App Store Server Notifications V2: refunds and revocations (signed by Apple). */
    private function appleNotification(array $c): array
    {
        $apple = $this->cfg['store']['iap']['apple'] ?? null;
        if (!$apple) {
            throw new Fail(404, 'not_found');
        }
        $b = $this->json($c, 81920);
        try {
            $n = Iap::verifyAppleJws(self::str($b->signedPayload ?? null, 64000), (array) ($apple['root_fingerprints'] ?? []), $this->now());
            $data = $n['data'] ?? [];
            if (($data['bundleId'] ?? null) !== $apple['bundle_id'] || !is_string($data['signedTransactionInfo'] ?? null)) {
                return ['received' => true];
            }
            $tx = Iap::verifyAppleTransaction($data['signedTransactionInfo'], ['environment' => 'any'] + $apple, $this->now());
        } catch (\RuntimeException) {
            throw new Fail(401, 'unauthorized');
        }
        if (in_array($n['notificationType'] ?? '', ['REFUND', 'REVOKE'], true)) {
            $id = self::iapOrderId('apple', $tx['transactionId']);
            if ($this->economy()->order($id)) {
                $this->economy()->refund($id);
            }
        }
        return ['received' => true];
    }

    private function customWebhook(array $c): array
    {
        $secret = (string) ($this->cfg['store']['webhook_secret'] ?? '');
        if (!Payments::verifyCustom((string) ($c['headers']['x-mesh2play-signature'] ?? ''), $c['raw'], $secret)) {
            throw new Fail(401, 'unauthorized');
        }
        $b = $this->json($c);
        $orderId = $b->order ?? null;
        $status = $b->status ?? null;
        if (!is_string($orderId) || !in_array($status, ['paid', 'refunded'], true)) {
            throw new Fail(400, 'bad_request');
        }
        $o = $this->economy()->order($orderId) ?? throw new Fail(404, 'not_found');
        if ($status === 'paid') {
            $this->economy()->fulfil($orderId, $this->products()[$o['product']] ?? null);
        } else {
            $this->economy()->refund($orderId);
        }
        $o = $this->economy()->order($orderId);
        return ['id' => $o['id'], 'account' => $o['account'], 'product' => $o['product'], 'provider' => $o['provider'], 'status' => $o['status'],
            'amount' => (int) $o['amount'], 'currency' => $o['currency'], 'created' => (int) $o['created']];
    }

    /** Resolves a disputed or pending receipt by hand. */
    private function adminResolve(array $c): array
    {
        $who = $this->staff($c, 'resolve');
        $b = $this->json($c);
        $id = self::str($b->receiptId ?? null, 128);
        $to = $b->status ?? null;
        if (!in_array($to, ['final', 'rejected'], true)) {
            throw new Fail(400, 'bad_request');
        }
        $out = $this->db->tx(function () use ($id, $to) {
            $e = $this->db->one('SELECT * FROM m2p_receipts WHERE id = ?', [$id]) ?? throw new Fail(404, 'not_found');
            if (in_array($e['status'], ['final', 'undone'], true) || $this->db->run("UPDATE m2p_receipts SET status = ? WHERE id = ? AND status NOT IN ('final', 'undone')", [$to, $id])->rowCount() !== 1) {
                throw new Fail(409, 'conflict');
            }
            if ($to === 'final') {
                $this->finalize($id, json_decode($e['body'], false));
            }
            return ['id' => $id, 'status' => $to];
        });
        $this->staffLog($who, 'resolve', $id, $to);
        return $out;
    }

    // ----------------------------------------------------------- privacy (GDPR)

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
            'verdicts' => array_map(static fn ($v) => Justice::view($v, true), $this->justice()->list($a['id'], false)),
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

    /** Marks a node key as operator-trusted (judge/auditor run by the game studio). */
    private function adminTrust(array $c): array
    {
        $who = $this->staff($c, 'trust');
        $b = $this->json($c);
        $key = self::match(self::HEX64, $b->key ?? null);
        if (!is_bool($b->trusted ?? null)) {
            throw new Fail(400, 'bad_request');
        }
        if ($b->trusted) {
            $this->db->upsert('m2p_trusted', ['pk' => $key], ['pk'], []);
        } else {
            $this->db->run('DELETE FROM m2p_trusted WHERE pk = ?', [$key]);
        }
        $this->staffLog($who, 'trust', $key, $b->trusted ? 'true' : 'false');
        return ['key' => $key, 'trusted' => $b->trusted];
    }

    private function adminGrant(array $c): array
    {
        $who = $this->staff($c, 'grant');
        $b = $this->json($c);
        $out = $this->economy()->adminGrant(self::str($b->accountId ?? null, 36), $b->grant ?? null);
        $this->staffLog($who, 'grant', (string) $b->accountId, $b->grant);
        return $out;
    }

    /** For custom routes: the logged-in account of the request (throws 401/403 otherwise). */
    public function requireAccount(array $ctx): array
    {
        return $this->view($this->authed($ctx));
    }

    private function economy(): Economy
    {
        return $this->economy ??= new Economy($this->db, $this->cfg, fn () => $this->now(), fn () => $this->uuid(), fn ($a, $k, $d) => $this->flag($a, $k, $d));
    }

    /** Economy routes: authenticate, expire old trade offers, then run. */
    private function eco(array $c, callable $fn): array
    {
        $a = $this->authed($c);
        $this->economy()->sweep();
        return $fn($this->economy(), $a);
    }

    /** The economy's writes: not for guests (what they would earn is not kept). */
    private function ecoWrite(array $c, callable $fn): array
    {
        $a = $this->member($c);
        $this->economy()->sweep();
        return $fn($this->economy(), $a);
    }

    /** A receipt's beneficiary: an account, or one of its device keys (a player as the mesh knows it): the account's. */
    private function beneficiary(\stdClass $r): string
    {
        return (string) ($this->db->one('SELECT id FROM m2p_accounts WHERE id = ? UNION SELECT account AS id FROM m2p_keys WHERE pk = ?', [(string) $r->player, (string) $r->player])['id'] ?? $r->player);
    }

    /** When what a receipt vouched for by players without standing gives is free (`committee_hold_seconds`): in steps, so an account has few of them. */
    private function heldUntil(): int
    {
        $ms = (int) round((float) $this->cfg['committee_hold_seconds'] * 1000);
        $step = max(1, intdiv($ms, 24));
        return $ms > 0 ? intdiv($this->now() + $ms + $step - 1, $step) * $step : 0;
    }

    private function finalize(string $id, \stdClass $r, bool $vouched = false): void
    {
        $this->db->run('UPDATE m2p_receipts SET status = ? WHERE id = ?', ['final', $id]);
        $owner = $this->beneficiary($r);
        $this->db->upsert('m2p_ledger', ['player' => $owner, 'receipt' => $id, 'at' => $this->now()], ['receipt'], []);
        $mine = clone $r;
        $mine->player = $owner;
        $this->economy()->applyReceipt($id, $mine, $vouched ? $this->heldUntil() : 0);
        $hook = $this->cfg['on_receipt_final'];
        if (is_callable($hook)) {
            try {
                $hook($r, $id, $this->db); // extension point for custom server-side mechanics
            } catch (\Throwable $e) {
                $this->flag((string) $r->player, 'hook_error', mb_substr($e->getMessage(), 0, 200));
            }
        }
        $this->scoreOf($id, $owner, $r);
    }

    /** A `score` receipt, on its leaderboard: its player's, whichever of its devices it played on. */
    private function scoreOf(string $id, string $player, \stdClass $r): void
    {
        $board = $r->data->board ?? null;
        $score = $r->data->score ?? null;
        if (($r->kind ?? '') === 'score' && is_string($board) && strlen($board) <= 64 && is_int($score)) {
            $this->db->tx(function () use ($id, $board, $player, $score) {
                // (A row nobody reads until it has a score: what makes two at once take turns.)
                $none = $this->summed($board) ? 0 : ($this->ascending($board) ? PHP_INT_MAX : -PHP_INT_MAX);
                $this->db->upsert('m2p_boards', ['board' => $board, 'player' => $player, 'score' => $none], ['board', 'player'], []);
                $was = (int) $this->db->one('SELECT score FROM m2p_boards WHERE board = ? AND player = ?' . $this->db->forUpdate(), [$board, $player])['score'];
                $was = $was === $none ? null : $was;
                $this->putScore($board, $player, $this->scored($board, $was, $score));
                $this->economy()->note($id, $player, [], ['name' => $board, 'player' => $player, 'score' => $score, 'was' => $was]);
            });
        }
    }

    /** What a leaderboard shows for a player that had `$was` (null: nothing) after one more score (as in the Node hub). */
    private function scored(string $board, ?int $was, int $s): ?int
    {
        if (!$this->summed($board)) {
            return $was === null ? $s : ($this->ascending($board) ? min($was, $s) : max($was, $s));
        }
        // Adds up: a whole number from 1 to 10^12, the total never past 2^53 - 1.
        return $s >= 1 && $s <= 1_000_000_000_000 && ($was ?? 0) + $s <= 9007199254740991 ? ($was ?? 0) + $s : $was;
    }

    private function putScore(string $board, string $player, ?int $score): void
    {
        if ($score === null) {
            $this->db->run('DELETE FROM m2p_boards WHERE board = ? AND player = ?', [$board, $player]);
        } else {
            $this->db->upsert('m2p_boards', ['board' => $board, 'player' => $player, 'score' => $score], ['board', 'player']);
        }
    }

    /** @return list<string> receipt ids: 1 to 100 of them */
    private static function receiptIds(mixed $ids): array
    {
        if (!is_array($ids) || !$ids || count($ids) > 100 || array_filter($ids, static fn ($i) => !is_string($i) || !preg_match(self::HEX64, $i))) {
            throw new Fail(400, 'bad_request');
        }
        return array_values(array_unique($ids));
    }

    /**
     * The receipts to undo: those listed, or every one an account got since a time (a hundred, the
     * newest first), and which cannot be. @return array{0: list<array{0: string, 1: string}>, 1: array}
     */
    private function toUndo(array $who, ?array $ids, ?string $account, ?int $since): array
    {
        $oldest = $this->now() - $this->economy()->undoMs();
        $out = ['undone' => [], 'items' => [], 'refunds' => [], 'kept' => [], 'money' => [], 'boards' => [], 'lost' => [], 'skipped' => [], 'more' => false];
        $wanted = [];
        if ($account !== null) {
            $this->staffTarget($who, $account);
            $rows = $this->db->all("SELECT l.receipt FROM m2p_ledger l JOIN m2p_receipts r ON r.id = l.receipt WHERE l.player = ? AND l.at >= ? AND r.status = 'final' AND r.audits >= 0 ORDER BY l.seq DESC LIMIT 101", [$account, max($since, $oldest)]);
            $out['more'] = count($rows) > 100;
            foreach (array_slice($rows, 0, 100) as $r) {
                $wanted[] = [$r['receipt'], $account];
            }
            return [$wanted, $out];
        }
        $seqs = [];
        foreach ($ids as $id) {
            $e = $this->db->one('SELECT r.status, r.audits, r.body, l.player, l.seq, l.at FROM m2p_receipts r LEFT JOIN m2p_ledger l ON l.receipt = r.id WHERE r.id = ?', [$id]);
            $reason = !$e || (int) $e['audits'] < 0 ? 'not_found' : ($e['body'] === '{"archived":true}' ? 'too_old' : ($e['status'] === 'undone' ? 'undone'
                : ($e['status'] !== 'final' || $e['seq'] === null ? 'not_final' : ((int) $e['at'] < $oldest ? 'too_old' : null))));
            if ($reason !== null) {
                $out['skipped'][] = ['id' => $id, 'reason' => $reason];
                continue;
            }
            if ($this->db->one('SELECT 1 FROM m2p_accounts WHERE id = ?', [$e['player']])) {
                $this->staffTarget($who, $e['player']);
            }
            $wanted[] = [$id, $e['player']];
            $seqs[] = -(int) $e['seq'];
        }
        array_multisort($seqs, $wanted);
        return [$wanted, $out];
    }

    /**
     * Undoes final receipts and all they caused: those listed, or every one an account got since a
     * time (a hundred at a time, the newest first). `preview` says what it would do; with `verdict`,
     * they are given back if that verdict is overturned.
     */
    private function adminUndo(array $c): array
    {
        $who = $this->staff($c, 'undo');
        $b = $this->json($c);
        [$ids, $account, $since, $take, $preview, $verdict] = [$b->receipts ?? null, $b->account ?? null, $b->since ?? null, $b->take ?? false, $b->preview ?? false, $b->verdict ?? null];
        if (($ids === null) === ($account === null) || ($account === null) !== ($since === null) || !is_bool($take) || !is_bool($preview)
            || ($since !== null && (!is_int($since) || $since < 0 || $since > 9007199254740991))) {
            throw new Fail(400, 'bad_request');
        }
        $ids = $ids === null ? null : self::receiptIds($ids);
        if ($verdict !== null) {
            $v = $this->justice()->verdict(self::str($verdict, 32)) ?? throw new Fail(404, 'not_found');
            if ($v->status !== 'stands') {
                throw new Fail(409, 'conflict');
            }
        }
        [$wanted, $out] = $this->toUndo($who, $ids, $account, $since);
        if ($verdict !== null && array_filter($wanted, static fn ($w) => $w[1] !== $v->account)) {
            throw new Fail(400, 'bad_request');
        }
        try {
            $this->db->tx(function () use ($wanted, $take, $preview, $verdict, &$out) {
                $done = $this->undoAll($wanted, $take, $out);
                if ($preview) {
                    $out = $done;
                    throw new Previewed(); // nothing of it stays
                }
                if ($verdict !== null) {
                    $v = $this->justice()->verdict($verdict);
                    if (!$v || $v->status !== 'stands') {
                        throw new Fail(409, 'conflict');
                    }
                    array_push($v->undone, ...array_column($done['undone'], 'id'));
                    $this->justice()->put($v);
                }
                $out = $done;
            });
        } catch (Previewed) {
            return $out;
        }
        $this->receiptHooks('on_receipt_undone', $out['undone']);
        if ($out['undone']) {
            $this->staffLog($who, 'undo', $account ?? $out['undone'][0]['account'], count($out['undone']) . ' receipts' . ($take ? ', sold items too' : ''));
        }
        return $out;
    }

    /** Tells your own mechanics (`on_receipt_final`, `on_receipt_undone`) of these receipts. */
    private function receiptHooks(string $name, array $list): void
    {
        $hook = $this->cfg[$name];
        foreach (is_callable($hook) ? $list : [] as ['id' => $id, 'account' => $a]) {
            try {
                $hook(json_decode($this->db->one('SELECT body FROM m2p_receipts WHERE id = ?', [$id])['body'], false), $id, $this->db);
            } catch (\Throwable $e) {
                $this->flag($a, 'hook_error', mb_substr($e->getMessage(), 0, 200));
            }
        }
    }

    /** Gives back what was undone by mistake: each receipt gives again what it gave, as if it came now. */
    private function adminRestore(array $c): array
    {
        $who = $this->staff($c, 'undo');
        $ids = self::receiptIds($this->json($c)->receipts ?? null);
        $out = $this->db->tx(fn () => $this->restoreAll($who, $ids));
        $this->receiptHooks('on_receipt_final', $out['restored']);
        if ($out['restored']) {
            $this->staffLog($who, 'restore', $out['restored'][0]['account'], count($out['restored']) . ' receipts');
        }
        return $out;
    }

    /**
     * Inside a transaction: undone receipts, the oldest first: each gives again what it gave
     * (`Economy::restoreReceipt`), score too, and says so in the ledger.
     */
    private function restoreAll(array $who, array $ids): array
    {
        $out = ['restored' => [], 'skipped' => []];
        $wanted = $seqs = [];
        $this->db->lockRows('m2p_receipts', 'id', $ids); // (always in the same order: two at once wait in turn)
        foreach ($ids as $id) {
            $e = $this->db->one('SELECT r.status, r.audits, r.body, l.player, l.seq FROM m2p_receipts r LEFT JOIN m2p_ledger l ON l.receipt = r.id WHERE r.id = ?' . ($this->db->driver === 'mysql' ? ' FOR UPDATE' : ''), [$id]);
            $reason = !$e || (int) $e['audits'] < 0 ? 'not_found' : ($e['body'] === '{"archived":true}' ? 'too_old' : ($e['status'] !== 'undone' || $e['seq'] === null ? 'not_undone' : null));
            if ($reason === null && !$this->db->one('SELECT 1 FROM m2p_accounts WHERE id = ?', [$e['player']])) {
                $reason = 'not_found'; // its account was erased
            }
            if ($reason !== null) {
                $out['skipped'][] = ['id' => $id, 'reason' => $reason];
                continue;
            }
            $this->staffTarget($who, $e['player']);
            $wanted[] = [$id, $e['player'], json_decode($e['body'], false)];
            $seqs[] = (int) $e['seq'];
        }
        array_multisort($seqs, SORT_NUMERIC, array_keys($wanted), $wanted);
        foreach ($wanted as [$id, $account, $r]) {
            $mine = clone $r;
            $mine->player = $account;
            if (!$this->economy()->restoreReceipt($id, $mine)) {
                $out['skipped'][] = ['id' => $id, 'reason' => 'unavailable'];
                continue;
            }
            $this->scoreOf($id, $account, $r);
            $this->db->run("UPDATE m2p_receipts SET status = 'final' WHERE id = ?", [$id]);
            $this->hubLine('restore', $id, $account);
            $out['restored'][] = ['id' => $id, 'account' => $account];
        }
        return $out;
    }

    /** The hub's own ledger line: a receipt (`data.receipt`) was undone, or given back (`restore`); `tick`, how many times before. */
    private function hubLine(string $kind, string $receipt, string $player): void
    {
        for ($tick = 0; ; $tick++) {
            $line = (object) ['checkpoint' => '', 'data' => (object) ['receipt' => $receipt], 'kind' => $kind, 'player' => $player, 'sector' => 0, 'tick' => $tick, 'value' => 0];
            $id = Canonical::sha256($line);
            if ($this->db->one('SELECT 1 FROM m2p_receipts WHERE id = ?', [$id])) {
                continue;
            }
            // (`audits` -1: a line of the hub's own, no receipt of anybody's.)
            $this->db->upsert('m2p_receipts', ['id' => $id, 'body' => Canonical::encode($line), 'status' => 'final', 'members' => '[]', 'audits' => -1, 'created' => $this->now()], ['id']);
            $this->db->upsert('m2p_ledger', ['player' => $player, 'receipt' => $id, 'at' => $this->now()], ['receipt'], []);
            return;
        }
    }

    // ------------------------------------------------------------------ reports, verdicts and appeals

    private function justice(): Justice
    {
        return $this->justice ??= new Justice($this->db, fn () => $this->now());
    }

    private ?Justice $justice = null;

    /** Text that may be left empty. */
    private static function optionalText(mixed $t, int $max): string
    {
        if ($t === null) {
            return '';
        }
        return is_string($t) && strlen($t) <= 16000 && trim((string) preg_replace(self::UNSAFE_TEXT, ' ', $t), ' ') === '' ? '' : self::cleanText($t, $max);
    }

    /**
     * What is said of a player: `agree` gives reputation, from accounts with standing (it is
     * conferred from the operator's trusted nodes outward, one opinion per account and node).
     * Anything against it takes nothing: it is kept for the staff, who judge.
     */
    private function report(array $c): array
    {
        $a = $this->member($c);
        $b = $this->json($c);
        $player = self::str($b->player ?? null, 64);
        $kind = $b->kind ?? null;
        if ($kind !== 'agree' && !in_array($kind, Justice::REPORTS, true)) {
            throw new Fail(400, 'bad_request');
        }
        $detail = self::optionalText($b->detail ?? null, Justice::DETAIL);
        $about = $this->db->one('SELECT id FROM m2p_accounts WHERE id = ? UNION SELECT account AS id FROM m2p_keys WHERE pk = ?', [$player, $player])['id'] ?? null;
        if ($about === $a['id']) {
            throw new Fail(403, 'forbidden'); // nobody rates themselves
        }
        $standing = false;
        foreach (array_column($this->db->all('SELECT pk FROM m2p_keys WHERE account = ? AND retired IS NULL', [$a['id']]), 'pk') as $k) {
            $standing = $standing || $this->eligibleKey($k);
        }
        if ($kind === 'agree') {
            self::match(self::HEX64, $player);
            // Only what counts is kept: any account could otherwise write a row for each key it makes up.
            $counts = $standing && $about !== null;
            $this->db->tx(function () use ($a, $player, $counts) {
                $this->db->lockRows('m2p_accounts', 'id', [$a['id']]);
                $had = $this->db->run('DELETE FROM m2p_reports WHERE reporter = ? AND node = ? AND value > 0', [$a['id'], $player])->rowCount() > 0;
                if ($counts) {
                    $this->db->upsert('m2p_reports', ['reporter' => $a['id'], 'node' => $player, 'value' => 1], ['reporter', 'node']);
                }
                if ($had !== $counts) {
                    $this->db->upsert('m2p_reputation', ['node' => $player, 'score' => 0], ['node'], []);
                    $this->db->run('UPDATE m2p_reputation SET score = CASE WHEN score + ? > 10000 THEN 10000 ELSE score + ? END WHERE node = ?', [$counts ? 1 : -1, $counts ? 1 : -1, $player]);
                }
            });
            return ['recorded' => $counts];
        }
        if ($about === null) {
            return ['recorded' => false];
        }
        $this->justice()->report($a['id'], $about, $kind, $detail, $standing);
        return ['recorded' => true];
    }

    /**
     * Appeals: signed with a device key of the account, as a banned player cannot sign in. It answers
     * with the verdicts about it and why; with `verdict` and `text`, that one is appealed first (once).
     */
    private function appeal(array $c): array
    {
        $b = $this->json($c);
        $key = self::match(self::HEX64, $b->key ?? null);
        $at = self::int($b->at ?? null);
        $sig = self::str($b->sig ?? null, 256);
        $verdict = property_exists($b, 'verdict') ? self::str($b->verdict, 32) : null;
        $text = property_exists($b, 'text') ? self::cleanText($b->text, Justice::TEXT) : null;
        if (($verdict === null) !== ($text === null)) {
            throw new Fail(400, 'bad_request');
        }
        $id = $this->db->one('SELECT account FROM m2p_keys WHERE pk = ?', [$key])['account'] ?? null;
        $signed = (object) ['t' => 'm2p.appeal', 'at' => $at, 'verdict' => $verdict ?? '', 'text' => $verdict === null ? '' : $b->text];
        if ($id === null || abs($this->now() - $at) > Justice::SIGNED_MS || !Canonical::verify($key, $signed, $sig)) {
            throw new Fail(401, 'unauthorized');
        }
        if ($verdict !== null) {
            $this->db->tx(function () use ($id, $verdict, $text) {
                $v = $this->justice()->verdict($verdict);
                if (!$v || $v->account !== $id) {
                    throw new Fail(404, 'not_found');
                }
                if (isset($v->appeal) || $v->status !== 'stands') {
                    throw new Fail(409, 'conflict');
                }
                $v->appeal = (object) ['text' => $text, 'at' => $this->now()];
                $this->justice()->put($v);
            });
        }
        return ['verdicts' => array_map(static fn ($v) => Justice::view($v, true), $this->justice()->list($id, false))];
    }

    /**
     * Who may not play, signed: players pass it on, so it reaches those who cannot ask the hub.
     * Marks, not keys: it tells nothing to whoever does not know a key already. `have`: the time
     * of the list the client has; the names are left out while they are the same.
     */
    private function bans(array $c): array
    {
        $have = self::qInt($c['query'], 'have', 0);
        $t = $this->now();
        $was = json_decode((string) ($this->db->one("SELECT v FROM m2p_kv WHERE k = 'bans'")['v'] ?? ''), false);
        // (Read from the database: the status kept in memory may be two seconds old.)
        $changed = (int) self::statusOf((string) ($this->db->one("SELECT v FROM m2p_kv WHERE k = 'status'")['v'] ?? ''))['bans'];
        if (!$was || $changed > $was->at || $t - $was->at >= Justice::BANS_MS) {
            $rows = $this->db->all('SELECT k.pk, a.banned_until FROM m2p_accounts a JOIN m2p_keys k ON k.account = a.id AND k.retired IS NULL WHERE a.banned = 1 AND (a.banned_until = 0 OR a.banned_until > ?) ORDER BY a.banned_at DESC, a.id, k.pk LIMIT ' . Justice::BANS, [$t]);
            $list = array_map(static fn ($r) => [Justice::banMark($r['pk']), (int) $r['banned_until']], $rows);
            sort($list);
            $at = max($t, $changed, ($was->at ?? 0) + 1);
            $sig = bin2hex(sodium_crypto_sign_detached(Canonical::encode((object) ['t' => 'm2p.bans', 'at' => $at, 'bans' => $list]), sodium_crypto_sign_secretkey($this->hubKeyPair())));
            $was = (object) ['at' => $at, 'bans' => $list, 'sig' => $sig, 'since' => $was && $was->bans == $list ? $was->since : $at];
            $this->db->upsert('m2p_kv', ['k' => 'bans', 'v' => json_encode($was)], ['k']);
        }
        return $have >= $was->since && $have <= $was->at ? ['at' => $was->at, 'sig' => $was->sig] : ['at' => $was->at, 'bans' => $was->bans, 'sig' => $was->sig];
    }

    // ------------------------------------------------------------------ publications (news, events, settings and notices, in one signed document)

    private function published(): Publications
    {
        return $this->published ??= new Publications($this->db);
    }

    private ?Publications $published = null;

    /**
     * What is published, signed: players pass it on. Made again when something is published, when
     * something that waited comes into it, and now and then, so what ended leaves it.
     */
    private function publications(array $c): array
    {
        $have = self::qInt($c['query'], 'have', 0);
        $t = $this->now();
        $read = fn () => json_decode((string) ($this->db->one("SELECT v FROM m2p_kv WHERE k = 'published'")['v'] ?? ''), false);
        $good = static fn (?\stdClass $doc, int $changed) => $doc && $doc->at >= $changed && $t < ($doc->next ?? PHP_INT_MAX) && $t - $doc->at < Publications::BEHIND_MS;
        $doc = $read();
        if (!$good($doc, (int) $this->status()['published'])) {
            $doc = $this->db->tx(function () use ($t, $read, $good) {
                $changed = (int) $this->lockPublished()['published'];
                $was = $read();
                if ($good($was, $changed)) {
                    return $was; // another request made it meanwhile
                }
                $doc = $this->published()->document($t);
                $doc->at = max($t, $changed, ($was->at ?? 0) + 1);
                $doc->sig = bin2hex(sodium_crypto_sign_detached(Canonical::encode((object) (['t' => 'm2p.published'] + get_object_vars($doc))), sodium_crypto_sign_secretkey($this->hubKeyPair())));
                $doc->since = $was && Canonical::encode($was->list) === Canonical::encode($doc->list) ? $was->since : $doc->at;
                $this->db->upsert('m2p_kv', ['k' => 'published', 'v' => json_encode($doc, JSON_THROW_ON_ERROR)], ['k']);
                return $doc;
            });
        }
        $same = $have >= $doc->since && $have <= $doc->at;
        return array_diff_key(get_object_vars($doc), ['since' => 1] + ($same ? ['list' => 1] : []));
    }

    /** Inside a transaction: whoever publishes, or makes the document, does it one at a time. The status as it is now. */
    private function lockPublished(): array
    {
        $this->db->upsert('m2p_kv', ['k' => 'status', 'v' => ''], ['k'], []);
        return self::statusOf((string) $this->db->one("SELECT v FROM m2p_kv WHERE k = 'status'" . $this->db->forUpdate())['v']);
    }

    /** The gift of a publication, once per account: `given` false if it had it already. */
    private function claimGift(array $c): array
    {
        $a = $this->member($c);
        $id = self::match(Publications::ID, $this->json($c)->id ?? null);
        $p = $this->published()->now($id, $this->now());
        if (!isset($p->gift)) {
            throw new Fail(404, 'not_found');
        }
        if (!Publications::isFor($p, $a['id'], self::rolesOf($a))) {
            throw new Fail(403, 'forbidden');
        }
        return $this->db->tx(function () use ($a, $id, $p) {
            $this->db->lockRows('m2p_accounts', 'id', [$a['id']]);
            if ($this->db->one('SELECT account FROM m2p_claims WHERE id = ? AND account = ?', [$id, $a['id']])) {
                return ['id' => $id, 'given' => false];
            }
            $this->economy()->give($a['id'], $p->gift, 'gift');
            $this->db->run('INSERT INTO m2p_claims (id, account) VALUES (?, ?)', [$id, $a['id']]);
            return ['id' => $id, 'given' => true];
        });
    }

    private function claimedGifts(array $c): array
    {
        return ['ids' => array_column($this->db->all('SELECT id FROM m2p_claims WHERE account = ? ORDER BY id', [$this->authed($c)['id']]), 'id')];
    }

    /** What goes on, what waits, and the last that ended; with how many claimed each gift. */
    private function adminPublications(array $c): array
    {
        $this->staff($c, 'announce', 'config');
        $claimed = array_column($this->db->all('SELECT id, COUNT(*) AS n FROM m2p_claims GROUP BY id'), 'n', 'id');
        return ['publications' => array_map(static function ($p) use ($claimed) {
            if (isset($p->gift)) {
                $p->claimed = (int) ($claimed[$p->id] ?? 0);
            }
            return $p;
        }, $this->published()->all())];
    }

    private function adminPublish(array $c): \stdClass
    {
        $p = Publications::read($this->json($c));
        $who = $this->staff($c, $p->type === 'config' ? 'config' : 'announce');
        if (isset($p->gift) && !$who['all']) {
            $this->staff($c, 'grant');
        }
        return $this->changePublished($who, 'publish', function () use ($p) {
            $t = $this->now();
            $p->from = max($p->from ?? 0, Publications::soonest($p->type, $t));
            $last = $this->published()->last($p->id);
            if ($last && $last->type !== $p->type) {
                throw new Fail(409, 'conflict');
            }
            $texts = isset($p->title) || isset($p->body);
            if ((isset($p->until) ? $p->until <= $p->from : $p->type === 'event') || (in_array($p->type, ['news', 'notice'], true) && !$texts)
                || ($p->type === 'config' ? !isset($p->content) || isset($p->gift) : isset($p->gift) && !$this->economy()->mayGive($p->gift))) {
                throw new Fail(400, 'bad_request');
            }
            $p->version = ($last->version ?? 0) + 1;
            if (strlen(Canonical::encode($p)) > Publications::BYTES) {
                throw new Fail(413, 'too_large');
            }
            $others = array_values(array_filter($this->published()->all(), static fn ($x) => ($x->id !== $p->id || $x->from < $p->from) && ($x->until ?? PHP_INT_MAX) > $t));
            if (count($others) + 1 > Publications::KEPT || strlen(Canonical::encode([...$others, $p])) > Publications::TOTAL) {
                throw new Fail(409, 'limit_reached');
            }
            $this->published()->publish($p);
            return [$p, "$p->id $p->version", $p];
        });
    }

    /** Ends it: at once, or a minute later for an event or a setting (every screen at the same tick). */
    private function adminWithdraw(array $c, string $id): array
    {
        $p = $this->published()->last($id);
        $who = $this->staff($c, ($p->type ?? '') === 'config' ? 'config' : 'announce');
        return $this->changePublished($who, 'withdraw', function () use ($p, $id) {
            if (!$p || !$this->published()->withdraw($id, Publications::soonest($p->type, $this->now()))) {
                throw new Fail(404, 'not_found');
            }
            return [['id' => $id], $id, ''];
        });
    }

    /** `$change` gives what to answer, and what to write in the log and its detail. The status says there is something newer. */
    private function changePublished(array $who, string $what, callable $change): mixed
    {
        $out = null;
        $this->changeStatus(function (array $s) use ($who, $what, $change, &$out) {
            [$out, $id, $detail] = $change();
            // (After any document made this same millisecond: the next one asked for is made again.)
            $doc = json_decode((string) ($this->db->one("SELECT v FROM m2p_kv WHERE k = 'published'")['v'] ?? ''), false);
            $s['published'] = max($this->now(), ($doc->at ?? 0) + 1);
            $this->db->run('DELETE FROM m2p_claims WHERE id NOT IN (SELECT id FROM m2p_publications)');
            $this->staffLog($who, $what, $id, $detail);
            return $s;
        });
        return $out;
    }

    /** Bans an account (until a time, or until lifted) or lifts it. */
    private function setBan(array $who, string $id, bool $banned, int $until = 0): void
    {
        $this->db->run('UPDATE m2p_accounts SET banned = ?, banned_until = ?, banned_at = ? WHERE id = ?', [$banned ? 1 : 0, $banned ? $until : 0, $banned ? $this->now() : 0, $id]);
        if ($banned) {
            $this->kickAccount($id); // sessions, edge tickets and seats
        } else {
            $this->db->run('UPDATE m2p_accounts SET sv = sv + 1 WHERE id = ?', [$id]);
        }
        // Said in the status, so the players hear of it in seconds (and not from a list made this same millisecond).
        $this->changeStatus(function (array $s) {
            $list = json_decode((string) ($this->db->one("SELECT v FROM m2p_kv WHERE k = 'bans'")['v'] ?? ''), false);
            $s['bans'] = max($this->now(), ($list->at ?? 0) + 1);
            return $s;
        });
        $this->staffLog($who, $banned ? 'ban' : 'unban', $id, $until ? (string) $until : '');
    }

    private function adminReports(array $c): array
    {
        $this->staff($c, 'judge');
        return ['accounts' => $this->justice()->open()];
    }

    /**
     * What the staff decides about an account: `clean` (its reports go), or what it did, which it
     * reads (`reason`). Its reports go too; one for cheating takes its keys' reputation. With `until`
     * it is banned (0: until lifted), with `undo` what it won is undone (`receipts`, or all `since`).
     */
    private function adminVerdict(array $c): array
    {
        $who = $this->staff($c, 'judge');
        $b = $this->json($c);
        $kind = $b->kind ?? null;
        if ($kind !== 'clean' && !in_array($kind, Justice::KINDS, true)) {
            throw new Fail(400, 'bad_request');
        }
        $until = property_exists($b, 'until') ? self::int($b->until) : null;
        $undo = property_exists($b, 'undo') ? ($b->undo instanceof \stdClass ? $b->undo : throw new Fail(400, 'bad_request')) : null;
        $a = $this->staffTarget($who, $b->account ?? null);
        if ($kind === 'clean') {
            if ($until !== null || $undo) {
                throw new Fail(400, 'bad_request');
            }
            $closed = $this->justice()->close($a['id']);
            $this->staffLog($who, 'verdict', $a['id'], 'clean');
            return ['closed' => $closed];
        }
        $reason = self::cleanText($b->reason ?? null, Justice::DETAIL);
        if (($until !== null && ($until < 0 || ($until && $until <= $this->now()))) || ($undo && property_exists($undo, 'receipts') === property_exists($undo, 'since'))) {
            throw new Fail(400, 'bad_request');
        }
        if ($until !== null) {
            $this->staff($c, 'ban');
        }
        $wanted = $report = null;
        if ($undo) {
            $this->staff($c, 'undo');
            if (property_exists($undo, 'since')) {
                $since = self::int($undo->since);
                if ($since < 0) {
                    throw new Fail(400, 'bad_request');
                }
                [$wanted, $report] = $this->toUndo($who, null, $a['id'], $since);
            } else {
                [$wanted, $report] = $this->toUndo($who, self::receiptIds($undo->receipts), null, null);
                if (array_filter($wanted, static fn ($w) => $w[1] !== $a['id'])) {
                    throw new Fail(400, 'bad_request');
                }
            }
        }
        [$v, $closed, $report] = $this->db->tx(function () use ($who, $a, $kind, $reason, $until, $wanted, $report) {
            $done = $report === null ? null : $this->undoAll($wanted, false, $report);
            $points = [];
            foreach ($kind === 'cheating' ? $this->db->all('SELECT pk FROM m2p_keys WHERE account = ? AND retired IS NULL ORDER BY added, pk', [$a['id']]) : [] as ['pk' => $k]) {
                $this->db->upsert('m2p_reputation', ['node' => $k, 'score' => 0], ['node'], []);
                $this->db->run('UPDATE m2p_reputation SET score = score - ? WHERE node = ?', [Justice::POINTS, $k]);
                $points[] = [$k, Justice::POINTS];
            }
            if ($until !== null) {
                $this->setBan($who, $a['id'], true, $until);
            }
            $v = (object) (['id' => bin2hex(random_bytes(16)), 'account' => $a['id'], 'kind' => $kind, 'reason' => $reason, 'by' => $who['actor'], 'at' => $this->now()]
                + ($until !== null ? ['until' => $until] : []) + ['undone' => array_column($done['undone'] ?? [], 'id'), 'status' => 'stands', 'points' => $points]);
            $this->justice()->put($v);
            $closed = $this->justice()->close($a['id']);
            $this->staffLog($who, 'verdict', $a['id'], "$kind: $reason");
            return [$v, $closed, $done];
        });
        $this->receiptHooks('on_receipt_undone', $report['undone'] ?? []);
        return ['verdict' => Justice::view($v), 'closed' => $closed] + ($report ? ['undo' => $report] : []);
    }

    private function adminVerdicts(array $c): array
    {
        $this->staff($c, 'judge');
        $account = $c['query']['account'] ?? null;
        return ['verdicts' => array_map(static fn ($v) => Justice::view($v), $this->justice()->list(is_string($account) && $account !== '' ? $account : null, ($c['query']['appealed'] ?? null) === '1'))];
    }

    /**
     * Answers an appeal. Overturned (with no appeal too, if it was wrong): the ban is lifted, and its
     * reputation and what was undone are given back, a hundred receipts at a time (`more`: ask again).
     */
    private function adminAppeal(array $c): array
    {
        $who = $this->staff($c, 'judge');
        $b = $this->json($c);
        $id = self::str($b->verdict ?? null, 32);
        $upheld = $b->upheld ?? null;
        if (!is_bool($upheld)) {
            throw new Fail(400, 'bad_request');
        }
        $text = self::optionalText($b->text ?? null, Justice::TEXT);
        [$v, $given] = $this->db->tx(function () use ($who, $id, $upheld, $text) {
            $v = $this->justice()->verdict($id) ?? throw new Fail(404, 'not_found');
            $a = $this->staffTarget($who, $v->account);
            $more = $v->status === 'overturned' && !$upheld && $v->undone;
            if (!$more && (isset($v->answer) || ($upheld && !isset($v->appeal)))) {
                throw new Fail(409, 'conflict');
            }
            $given = ['restored' => [], 'skipped' => []];
            if (!$upheld) {
                // (The newest were undone first: they are the last to be given back.)
                $given = $this->restoreAll($who, array_slice($v->undone, -100));
                $v->undone = array_slice($v->undone, 0, -100);
            }
            if (!$more) {
                $v->answer = (object) ['upheld' => $upheld, 'text' => $text, 'by' => $who['actor'], 'at' => $this->now()];
                if (!$upheld) {
                    $v->status = 'overturned';
                    foreach ($v->points as [$k, $n]) {
                        $this->db->run('UPDATE m2p_reputation SET score = CASE WHEN score + ? > 10000 THEN 10000 ELSE score + ? END WHERE node = ?', [$n, $n, $k]);
                    }
                }
                $this->justice()->put($v);
                if (!$upheld && isset($v->until) && $this->isBanned($a)) {
                    // The ban goes, or lasts what the other verdicts that stand say.
                    $others = [];
                    foreach ($this->justice()->list($a['id'], false) as $x) {
                        if ($x->status === 'stands' && isset($x->until) && ($x->until === 0 || $x->until > $this->now())) {
                            $others[] = $x->until;
                        }
                    }
                    $this->setBan($who, $a['id'], (bool) $others, !$others || in_array(0, $others, true) ? 0 : max($others));
                }
                $this->staffLog($who, 'appeal', $a['id'], ($upheld ? 'upheld' : 'overturned') . ': ' . $v->id);
            } else {
                $this->justice()->put($v);
            }
            return [$v, $given];
        });
        $this->receiptHooks('on_receipt_final', $given['restored']);
        return ['verdict' => Justice::view($v)] + $given + ['more' => $v->status === 'overturned' && (bool) $v->undone];
    }

    /** Inside a transaction: each receipt with all it caused, the leaderboards without their scores, and a line in the ledger for each. */
    private function undoAll(array $wanted, bool $take, array $out): array
    {
        $this->db->lockRows('m2p_undo', 'receipt', array_column($wanted, 0));
        foreach ($wanted as [$id, $account]) {
            if (!in_array($id, array_column($out['undone'], 'id'), true)) {
                $this->economy()->undoReceipt($id, $account, $take, $out);
            }
        }
        $touched = [];
        foreach ($out['undone'] as ['id' => $id]) {
            $b = $this->db->one('SELECT board, who FROM m2p_undo WHERE receipt = ? AND board IS NOT NULL', [$id]);
            if ($b) {
                $touched[$b['board'] . '|' . $b['who']] = [$b['board'], $b['who']];
            }
        }
        foreach ($touched as [$board, $player]) {
            $rows = $this->db->all('SELECT n, done, score, was FROM m2p_undo WHERE board = ? AND who = ? ORDER BY n' . $this->db->forUpdate(), [$board, $player]);
            $v = $rows[0]['was'] === null ? null : (int) $rows[0]['was'];
            foreach ($rows as $r) {
                $this->db->run('UPDATE m2p_undo SET was = ? WHERE n = ?', [$v, $r['n']]);
                if (!(int) $r['done']) {
                    $v = $this->scored($board, $v, (int) $r['score']);
                }
            }
            $this->putScore($board, $player, $v);
            $out['boards'][] = ['board' => $board, 'player' => $player, 'score' => $v];
        }
        foreach ($out['undone'] as ['id' => $id, 'account' => $account]) {
            if ($this->db->run("UPDATE m2p_receipts SET status = 'undone' WHERE id = ? AND status = 'final'", [$id])->rowCount() !== 1) {
                continue;
            }
            $this->hubLine('undo', $id, $account);
        }
        return $out;
    }

    private function receipts(array $c): array
    {
        $this->authed($c);
        $list = $this->json($c)->receipts ?? null;
        if (!is_array($list) || count($list) > 50) {
            throw new Fail(400, 'bad_request');
        }
        $results = [];
        foreach ($list as $sub) {
            $r = $sub->receipt ?? null;
            $members = $sub->members ?? null;
            $sigs = $sub->signatures ?? null;
            if (!$r instanceof \stdClass || !is_array($members) || !is_array($sigs) || !$members || count($members) > 9 || count($sigs) > 9
                || !is_string($r->kind ?? null) || !is_string($r->player ?? null) || !($r->data ?? null) instanceof \stdClass
                || !is_int($r->sector ?? null) || !is_int($r->tick ?? null) || !is_string($r->checkpoint ?? null) || !is_int($r->value ?? null)
                || strlen($r->kind) > 32 || strlen($r->player) > 128 || strlen($r->checkpoint) > 128 || !self::safeNumbers([$r->sector, $r->tick, $r->value, $r->data])) {
                throw new Fail(400, 'bad_request');
            }
            $w = $sub->witness ?? null;
            if ($w !== null || property_exists($sub, 'witness')) {
                self::match(self::HEX64, $w->node ?? null);
                self::str($w->sig ?? null, 256);
                Witness::draw($w->draw ?? null) ?? throw new Fail(400, 'bad_request');
            }
            $receipt = (object) ['checkpoint' => $r->checkpoint, 'data' => $r->data, 'kind' => $r->kind, 'player' => $r->player, 'sector' => $r->sector, 'tick' => $r->tick, 'value' => $r->value];
            $id = Canonical::sha256($receipt);
            if ($existing = $this->db->one('SELECT status FROM m2p_receipts WHERE id = ?', [$id])) {
                $results[] = ['id' => $id, 'status' => $existing['status']];
                continue;
            }
            $signers = [];
            foreach ($sigs as $s) {
                $node = $s->node ?? null;
                if (is_string($node) && in_array($node, $members, true) && is_string($s->sig ?? null) && Canonical::verify($node, $receipt, $s->sig)) {
                    $signers[$node] = true;
                }
            }
            $witness = $this->witnessOf($receipt, $members, $w);
            $quorum = count($signers) >= intdiv(count($members), 2) + 1;
            $edge = $witness !== null && isset($this->edges()[$w->node]);
            $results[] = ['id' => $id, 'status' => $this->record($id, $receipt, $members, $this->decide($id, $receipt, $quorum, $members, array_keys($signers), $witness, $edge))];
        }
        return ['results' => $results];
    }

    /** Integers beyond ±(2^53−1) are rounded by JavaScript: refuse them so every hub and client hashes the same bytes. */
    private static function safeNumbers(mixed $v, int $depth = 0): bool
    {
        if ($depth > 16) {
            return false;
        }
        if (is_int($v)) {
            return abs($v) <= 9007199254740991;
        }
        if (is_float($v)) {
            return is_finite($v) && (floor($v) !== $v || abs($v) <= 9007199254740991);
        }
        if (is_array($v) || $v instanceof \stdClass) {
            foreach ((array) $v as $x) {
                if (!self::safeNumbers($x, $depth + 1)) {
                    return false;
                }
            }
        }
        return true;
    }

    /** Validates one receipt object and returns it with only the canonical fields. */
    private static function receiptOf(mixed $r): \stdClass
    {
        if (!$r instanceof \stdClass || !is_string($r->kind ?? null) || strlen($r->kind) > 32 || !is_string($r->player ?? null) || strlen($r->player) > 128
            || !($r->data ?? null) instanceof \stdClass || !is_int($r->sector ?? null) || !is_int($r->tick ?? null)
            || !is_string($r->checkpoint ?? null) || strlen($r->checkpoint) > 128 || !is_int($r->value ?? null)
            || !self::safeNumbers([$r->sector, $r->tick, $r->value, $r->data])) {
            throw new Fail(400, 'bad_request');
        }
        return (object) ['checkpoint' => $r->checkpoint, 'data' => $r->data, 'kind' => $r->kind, 'player' => $r->player, 'sector' => $r->sector, 'tick' => $r->tick, 'value' => $r->value];
    }

    /** Merkle root identical to MerkleTree in @mesh2play/proof (0x00 leaves, 0x01 nodes, odd promoted). */
    public static function merkleRoot(array $values): string
    {
        $level = array_map(static fn ($v) => hash('sha256', "\x00" . Canonical::encode($v), true), $values);
        while (count($level) > 1) {
            $next = [];
            for ($i = 0; $i < count($level); $i += 2) {
                $next[] = isset($level[$i + 1]) ? hash('sha256', "\x01" . $level[$i] . $level[$i + 1], true) : $level[$i];
            }
            $level = $next;
        }
        return $level ? bin2hex($level[0]) : '';
    }

    private const ECONOMY_KINDS = ['grant', 'consume', 'modify', 'transact'];

    /**
     * Keeps a receipt that was not rejected, and applies it if it is final. A
     * rejected one leaves nothing: anybody could fill the hub with them, or block the good submission
     * of the same one. Returns its status: another submission's, if that one came first.
     *
     * @param array{0: string, 1: bool} $decided what `decide` said
     */
    private function record(string $id, \stdClass $r, array $members, array $decided): string
    {
        [$status, $vouched] = $decided;
        if ($status === 'rejected') {
            return $status;
        }
        $first = $this->db->tx(function () use ($id, $r, $members, $status) {
            $this->db->upsert('m2p_receipts', ['id' => $id, 'body' => Canonical::encode($r), 'status' => 'new', 'members' => json_encode($members), 'audits' => 0, 'created' => $this->now()], ['id'], []);
            return $this->db->run("UPDATE m2p_receipts SET status = ? WHERE id = ? AND status = 'new'", [$status, $id])->rowCount() === 1;
        });
        if (!$first) {
            // (A current read: under MariaDB's repeatable read a plain SELECT may not see the row the other one just committed.)
            return (string) $this->db->one('SELECT status FROM m2p_receipts WHERE id = ?' . $this->db->forUpdate(), [$id])['status'];
        }
        if ($status === 'final') {
            $this->finalize($id, $r, $vouched);
        }
        return $status;
    }

    private function trusted(string $key): bool
    {
        return (bool) $this->db->one('SELECT 1 FROM m2p_trusted WHERE pk = ?', [$key]);
    }

    /** A key may judge/audit if the operator trusts it or it earned enough reputation. */
    private function eligibleKey(string $key): bool
    {
        return $this->trusted($key) || $this->reputation($key) >= (int) $this->cfg['judge_min_reputation'];
    }

    /** Value an economy receipt really moves (the declared value can only raise it). */
    private function worth(\stdClass $r): int
    {
        if (!in_array($r->kind, self::ECONOMY_KINDS, true)) {
            return (int) $r->value;
        }
        $V = ((array) $this->cfg['economy_values']) + ['currencies' => [], 'currency' => 1, 'item' => 100, 'entitlement_day' => 10, 'permanent_entitlement' => 10000, 'modify' => 100];
        $d = $r->data;
        $v = 0;
        if (($d->add ?? null) instanceof \stdClass) {
            foreach (get_object_vars($d->add) as $c => $n) {
                $v += is_int($n) ? $n * (int) ($V['currencies'][$c] ?? $V['currency']) : 0;
            }
        }
        if ($r->kind !== 'consume' && is_array($d->items ?? null)) {
            $v += count($d->items) * (int) $V['item'];
        }
        if (($d->entitle ?? null) instanceof \stdClass) {
            foreach (get_object_vars($d->entitle) as $n) {
                $v += $n === 0 ? (int) $V['permanent_entitlement'] : (is_int($n) ? $n * (int) $V['entitlement_day'] : 0);
            }
        }
        if ($r->kind === 'modify' && is_array($d->items ?? null)) {
            $v += count($d->items) * (int) $V['modify'];
        }
        if (is_array($d->modify ?? null)) {
            $v += count($d->modify) * (int) $V['modify'];
        }
        return max((int) $r->value, $v);
    }

    /**
     * The account a player's key signs for when it vouches (a committee's receipt, a value it
     * keeps): one of its devices now (not one it retired), of an account that is no guest and not
     * banned. Null otherwise.
     */
    private function voucher(string $key): ?string
    {
        $acc = $this->db->one('SELECT a.id, a.guest, a.banned, a.banned_until FROM m2p_keys k JOIN m2p_accounts a ON a.id = k.account WHERE k.pk = ? AND k.retired IS NULL', [$key]);
        return $acc && !(int) $acc['guest'] && !$this->bannedRow($acc) ? (string) $acc['id'] : null;
    }

    /**
     * Signed by players without standing (a committee near a thing): by two accounts at least (as
     * `voucher` counts them, and not one that signed `SIGNS` times the limit this hour), and within
     * what the player may be given an hour (`committee_value_per_hour`; with a witness,
     * `witnessed_value_per_hour`; a score on `committee_boards`, `SCORES`, counted apart); past it,
     * the staff is told once. Counted when it is.
     */
    private function vouch(\stdClass $r, array $signers, ?string $witness = null, bool $edge = false): bool
    {
        // (An edge hub is the owner's own machine: what it saw has no limit.)
        $kind = (string) ($r->kind ?? '');
        $score = $kind === 'score';
        $cap = $edge ? PHP_INT_MAX : ($score ? self::SCORES : max((int) ($this->cfg['committee_value_per_hour'] ?? 0), $witness === null ? 0 : (int) ($this->cfg['witnessed_value_per_hour'] ?? 0)));
        // They only give (grant) or note (a quest step): never take, move or change what a player has, nor score, but on `committee_boards`.
        if ($cap <= 0 || in_array($kind, ['consume', 'modify', 'transact'], true)
            || ($score && !(is_string($r->data->board ?? null) && $this->boardIn($r->data->board, 'committee_boards')))) {
            return false;
        }
        $by = [];
        foreach ($signers as $k) {
            $acc = $this->voucher((string) $k);
            if ($acc !== null) {
                $by[$acc] = true;
            }
        }
        $player = $this->db->one('SELECT id FROM m2p_accounts WHERE id = ? UNION SELECT account AS id FROM m2p_keys WHERE pk = ?', [(string) $r->player, (string) $r->player]);
        // (A witness is one of the two: of a committee of two, when the other gets it.)
        if (count($by) + ($witness === null ? 0 : 1) < 2 || !$by || !$player) {
            return false;
        }
        if ($edge) {
            return true;
        }
        $key = fn (string $a) => $score ? self::scoreKey($a) : $a;
        $account = (string) $player['id'];
        $gets = $key($account);
        $by = array_map(fn ($a) => $key((string) $a), array_keys($by));
        $witness = $witness === null ? null : $key($witness);
        $hour = intdiv($this->now(), 3_600_000);
        $w = $score ? 1 : $this->worth($r);
        return $this->db->tx(function () use ($r, $by, $account, $gets, $witness, $hour, $w, $cap) {
            $who = array_values(array_unique([...$by, $gets, ...($witness === null ? [] : [$witness])]));
            foreach ($who as $a) {
                $this->db->upsert('m2p_vouched', ['account' => $a, 'hour' => $hour, 'value' => 0, 'signed' => 0, 'refused' => 0], ['account', 'hour'], []);
            }
            $this->db->lockRows('m2p_vouched', 'account', $who);
            $used = fn (string $a) => $this->db->one('SELECT value, signed, refused FROM m2p_vouched WHERE account = ? AND hour = ?', [$a, $hour]);
            $may = fn (string $a) => (int) $used($a)['signed'] + $w <= $cap * self::SIGNS;
            $signs = array_values(array_filter($by, $may));
            $row = $used($gets);
            if ((int) $row['value'] + $w > $cap || count($signs) + ($witness === null ? 0 : 1) < 2 || !$signs || ($witness !== null && !$may($witness))) {
                if (!(int) $row['refused']) {
                    $this->flag($account, 'gift_over_limit', "$w {$r->checkpoint}");
                }
                $this->db->run('UPDATE m2p_vouched SET refused = 1 WHERE account = ? AND hour = ?', [$gets, $hour]);
                return false;
            }
            $this->db->run('UPDATE m2p_vouched SET value = value + ? WHERE account = ? AND hour = ?', [$w, $gets, $hour]);
            foreach ([...$signs, ...($witness === null ? [] : [$witness])] as $a) {
                $this->db->run('UPDATE m2p_vouched SET signed = signed + ? WHERE account = ? AND hour = ?', [$w, $a, $hour]);
            }
            // Only this hour's counts are kept.
            $this->db->run('DELETE FROM m2p_vouched WHERE hour < ?', [$hour]);
            return true;
        });
    }

    /** Where an account's scores are counted in `m2p_vouched`, apart from its loot (its id without dashes, so it fits the column). */
    private static function scoreKey(string $account): string
    {
        return 's' . str_replace('-', '', $account);
    }

    /**
     * The account of the witness that signed a receipt, if the hub drew it for that thing: no guest,
     * and none of the committee's nor the one that gets it (it is then as if it had not signed).
     */
    private function witnessOf(\stdClass $r, array $members, ?\stdClass $w): ?string
    {
        if ($w === null || ((int) ($this->cfg['witnessed_value_per_hour'] ?? 0) <= 0 && !isset($this->edges()[$w->node]))) {
            return null;
        }
        $d = $w->draw;
        $now = $this->now();
        if (!str_starts_with($r->checkpoint, $d->thing . '|') || !in_array($w->node, $d->by, true) || $now < $d->at - 60000 || $now > $d->until + Witness::LATE_MS) {
            return null;
        }
        $acc = $this->voucher($w->node);
        if ($acc === null || $this->beneficiary($r) === $acc) {
            return null;
        }
        foreach ($members as $m) {
            if (($this->db->one('SELECT account FROM m2p_keys WHERE pk = ?', [$m])['account'] ?? null) === $acc) {
                return null;
            }
        }
        $key = bin2hex(sodium_crypto_sign_publickey($this->hubKeyPair()));
        return Canonical::verify($key, Witness::signed($d), $d->sig) && Canonical::verify($w->node, $r, $w->sig) ? $acc : null;
    }

    /**
     * Witnesses for a shared thing: the computers present in the room whose keys come next after a
     * point nobody knows beforehand, which goes by the account that asks and the time.
     */
    private function drawWitnesses(array $c): array
    {
        $a = $this->signalAuth($c);
        $b = $this->json($c);
        $room = self::match(self::ROOM, $b->room ?? null);
        $thing = self::match(Witness::THING, $b->thing ?? null);
        $period = intdiv($this->now(), Witness::EVERY_MS);
        $players = $this->cfg['edge_only'] || (int) ($this->cfg['witnessed_value_per_hour'] ?? 0) > 0;
        $edges = array_keys($this->edges());
        if (!$players && !$edges) {
            throw new Fail(404, 'not_found'); // it takes none
        }
        $by = [];
        $point = $this->hmac("witness|{$a['id']}|$period");
        $mine = $a['keys'] ?? array_column($this->db->all('SELECT pk FROM m2p_keys WHERE account = ? AND retired IS NULL', [$a['id']]), 'pk');
        // (Past that point, then from the first: the keys make a ring. Edge hubs go first: the owner's own machines.)
        $marks = implode(', ', array_fill(0, count($edges), '?'));
        $from = [...($edges ? [["peer IN ($marks)", $edges]] : []), ...($players ? [["(info = 'd=p' OR info LIKE 'd=p;%')", []]] : [])];
        foreach ($from as [$who, $args]) {
            foreach (['peer >= ?', 'peer < ?'] as $side) {
                if (count($by) < Witness::EACH) {
                    $rows = $this->db->all("SELECT peer FROM m2p_presence WHERE room = ? AND expires >= ? AND $side AND $who ORDER BY peer LIMIT 16", [$room, $this->now(), $point, ...$args]);
                    array_push($by, ...array_diff(array_column($rows, 'peer'), $mine, $by));
                }
            }
        }
        $d = (object) ['thing' => $thing, 'by' => array_slice($by, 0, Witness::EACH), 'at' => $period * Witness::EVERY_MS, 'until' => ($period + 2) * Witness::EVERY_MS];
        return (array) $d + ['sig' => bin2hex(sodium_crypto_sign_detached(Canonical::encode(Witness::signed($d)), sodium_crypto_sign_secretkey($this->hubKeyPair())))];
    }

    /** Whether a gift is this receipt's to give: the first that comes for it, for good. */
    private function give(string $gift, string $id): bool
    {
        return $this->db->tx(function () use ($gift, $id) {
            $this->db->upsert('m2p_given', ['k' => $gift, 'receipt' => $id], ['k'], []);
            // (A current read: under MariaDB's repeatable read a plain SELECT may not see the row another submission just committed.)
            $lock = $this->db->driver === 'sqlite' ? '' : ' FOR UPDATE';
            return ($this->db->one("SELECT receipt FROM m2p_given WHERE k = ?$lock", [$gift])['receipt'] ?? null) === $id;
        });
    }

    /**
     * Status of a receipt: judges must be distinct, standing accounts that do not benefit from it. And
     * whether only players without standing vouch for it.
     * @return array{0: string, 1: bool}
     */
    private function decide(string $id, \stdClass $r, bool $quorumOk, array $members, array $signers = [], ?string $witness = null, bool $edge = false): array
    {
        // (Only the hub writes that a receipt was undone, or given back.)
        if (!$quorumOk || in_array($r->kind, ['undo', 'restore'], true)) {
            return ['rejected', false];
        }
        // Nothing a guest earns is kept: its results never count (nor reach a leaderboard).
        if (is_string($r->player ?? null) && $this->db->one('SELECT 1 FROM m2p_accounts WHERE id = ? AND guest = 1', [$this->beneficiary($r)])) {
            return ['rejected', false];
        }
        $owners = [];
        $eligible = 0;
        foreach ($members as $m) {
            $row = is_string($m) ? $this->db->one('SELECT k.account, a.banned, a.banned_until FROM m2p_keys k JOIN m2p_accounts a ON a.id = k.account WHERE k.pk = ?', [$m]) : null;
            if (!$row || $this->bannedRow($row) || isset($owners[$row['account']])) {
                return ['rejected', false]; // unknown, banned, or one account filling several seats
            }
            $owners[$row['account']] = true;
            $eligible += $this->eligibleKey($m) ? 1 : 0;
        }
        // Its beneficiary's account: one of its device keys is that account too.
        $player = (string) ($this->db->one('SELECT id FROM m2p_accounts WHERE id = ? UNION SELECT account AS id FROM m2p_keys WHERE pk = ?', [(string) $r->player, (string) $r->player])['id'] ?? $r->player);
        if (isset($owners[$player])) {
            return ['rejected', false]; // self-judging
        }
        // Judges without standing (fresh Sybil accounts) cannot mint, but the players of a committee
        // may within what a player may be given with them an hour (`committee_value_per_hour`).
        $standing = $eligible >= intdiv(count($members), 2) + 1;
        // A committee's gift is given once, to one player: another committee for the same thing (cut
        // from that one, or two players that agree) cannot give it to somebody else.
        $gift = !$standing || (int) $r->sector === self::GIFT_SECTOR ? hash('sha256', $r->kind . '|' . $r->checkpoint) : null;
        if ($gift !== null && !$this->give($gift, $id)) {
            return ['rejected', false];
        }
        if (!$standing && !$this->vouch($r, $signers, $witness, $edge)) {
            $this->db->run('DELETE FROM m2p_given WHERE k = ? AND receipt = ?', [$gift, $id]);
            return ['rejected', false];
        }
        return [$this->worth($r) >= (int) $this->cfg['audit_above_value'] && !$edge ? 'pending_audit' : 'final', !$standing && $witness === null];
    }

    private function receiptBatch(array $c): array
    {
        $this->authed($c);
        $b = $this->json($c);
        $list = $b->receipts ?? null;
        $members = $b->members ?? null;
        $sigs = $b->signatures ?? null;
        if (!is_array($list) || !$list || count($list) > 500 || !is_array($members) || !$members || count($members) > 9
            || !is_array($sigs) || count($sigs) > 9) {
            throw new Fail(400, 'bad_request');
        }
        foreach ($members as $m) {
            self::match(self::HEX64, $m);
        }
        $receipts = array_map([self::class, 'receiptOf'], $list);
        $root = self::merkleRoot($receipts);
        $header = (object) ['count' => count($receipts), 'root' => $root, 't' => 'mesh2play-batch'];
        $signers = [];
        foreach ($sigs as $s) {
            $node = $s->node ?? null;
            if (is_string($node) && in_array($node, $members, true) && is_string($s->sig ?? null) && Canonical::verify($node, $header, $s->sig)) {
                $signers[$node] = true;
            }
        }
        $ok = count($signers) >= intdiv(count($members), 2) + 1;
        return $this->db->tx(function () use ($receipts, $ok, $members, $root, $signers) {
            $results = [];
            foreach ($receipts as $r) {
                $id = Canonical::sha256($r);
                $existing = $this->db->one('SELECT status FROM m2p_receipts WHERE id = ?', [$id]);
                $results[] = ['id' => $id, 'status' => $existing['status'] ?? $this->record($id, $r, $members, $this->decide($id, $r, $ok, $members, array_keys($signers)))];
            }
            return ['root' => $root, 'results' => $results];
        });
    }

    /**
     * The world a room is in: `<world>:…`, or, for `joinWorld`'s rooms, `m:<world>:<app>` and
     * `w:<world>:<app>`; none for a game with no world (`m:<app>`) or a room with seats (`r:…`).
     */
    private static function worldOf(string $room): ?string
    {
        $parts = explode(':', $room);
        if ($parts[0] === 'm' || $parts[0] === 'w') {
            return count($parts) >= 3 ? $parts[1] : null;
        }
        return $parts[0] === 'r' ? null : $parts[0];
    }

    /** Configured worlds with players online on this hub (server picker). */
    private function worlds(): array
    {
        $out = [];
        $t = $this->now();
        $worlds = (array) $this->cfg['worlds'];
        if (!$worlds) {
            // No configured worlds (e.g. an edge hub): report every room prefix in use.
            $ids = [];
            foreach ($this->db->all('SELECT DISTINCT room FROM m2p_presence WHERE expires >= ?', [$t]) as $r) {
                $id = self::worldOf((string) $r['room']);
                if ($id !== null) {
                    $ids[$id] = true;
                }
            }
            ksort($ids, SORT_STRING);
            $worlds = array_map(static fn ($id) => ['id' => (string) $id, 'name' => (string) $id], array_keys($ids));
        }
        foreach ($worlds as $w) {
            $id = (string) ($w['id'] ?? '');
            // Its rooms: `<world>:…`, and `joinWorld`'s mesh and open world, `m:<world>:…` and `w:<world>:…`.
            $like = strtr($id, ['!' => '!!', '%' => '!%', '_' => '!_']) . ':%';
            $online = (int) $this->db->one("SELECT COUNT(DISTINCT peer) AS n FROM m2p_presence WHERE (room = ? OR room LIKE ? ESCAPE '!' OR room LIKE ? ESCAPE '!' OR room LIKE ? ESCAPE '!') AND expires >= ?", [$id, $like, 'm:' . $like, 'w:' . $like, $t])['n'];
            $view = ['id' => $id, 'name' => (string) ($w['name'] ?? $id)];
            if (isset($w['region'])) {
                $view['region'] = (string) $w['region'];
            }
            if (isset($w['capacity'])) {
                $view['capacity'] = (int) $w['capacity'];
            }
            $out[] = $view + ['online' => $online, 'full' => isset($w['capacity']) && $online >= (int) $w['capacity']];
        }
        return ['worlds' => $out];
    }

    /** Holdings: all of your own; of someone else, what `public_holdings` allows ('items' by default). */
    private function assetsView(Economy $e, array $a, array $q): array
    {
        $account = self::str($q['account'] ?? $a['id'], 36);
        $view = (string) ($this->cfg['public_holdings'] ?? 'items');
        if ($account !== $a['id'] && $view === 'none') {
            throw new Fail(403, 'forbidden');
        }
        $r = $e->assets($account, isset($q['after']) ? self::str($q['after'], 128) : null, self::qInt($q, 'limit', 1000) ?: 1000);
        if ($account !== $a['id'] && $view !== 'all') {
            $r['balances'] = new \stdClass();
            $r['entitlements'] = new \stdClass();
            unset($r['held'], $r['owed']);
        }
        return $r;
    }

    /** Final receipts credited to a player, in order (source of truth for valuable state). */
    private function ledger(array $c): array
    {
        $a = $this->authed($c);
        $q = $c['query'];
        $player = self::str($q['player'] ?? $a['id'], 128);
        // Another player's ledger shows everything they earned and bought: private unless the game opts in.
        // Judges and auditors (trusted keys or enough reputation) may read it: they rebuild a player's state from it.
        $mine = array_column($this->db->all('SELECT pk FROM m2p_keys WHERE account = ? AND retired IS NULL', [$a['id']]), 'pk');
        if ($player !== $a['id'] && !$this->cfg['public_ledger'] && !in_array($player, $mine, true) && !array_filter($mine, fn ($k) => $this->eligibleKey($k))) {
            throw new Fail(403, 'forbidden');
        }
        $after = max(0, self::qInt($q, 'after', 0));
        $limit = min(500, max(1, self::qInt($q, 'limit', 100)));
        $rows = $this->db->all("SELECT l.seq, l.receipt, r.body FROM m2p_ledger l JOIN m2p_receipts r ON r.id = l.receipt WHERE l.player = ? AND l.seq > ? ORDER BY l.seq LIMIT $limit", [$player, $after]);
        $entries = array_map(static fn ($r) => ['seq' => (int) $r['seq'], 'id' => $r['receipt'], 'receipt' => json_decode($r['body'], false)], $rows);
        $out = ['entries' => $entries, 'cursor' => $rows ? (int) end($rows)['seq'] : $after];
        $archived = (int) ($this->db->one("SELECT v FROM m2p_kv WHERE k = 'ledger_archived_before'")['v'] ?? 0);
        return $archived ? $out + ['archivedBefore' => $archived] : $out;
    }

    private function receiptStatus(array $c, string $id): array
    {
        $this->authed($c);
        $e = $this->db->one('SELECT status FROM m2p_receipts WHERE id = ?', [$id]) ?? throw new Fail(404, 'not_found');
        return ['id' => $id, 'status' => $e['status']];
    }

    private function audit(array $c): array
    {
        $a = $this->member($c);
        $b = $this->json($c);
        $id = self::str($b->receiptId ?? null, 128);
        $computed = self::str($b->computed ?? null, 128);
        return $this->db->tx(function () use ($a, $id, $computed) {
            $e = $this->db->one('SELECT * FROM m2p_receipts WHERE id = ?', [$id]) ?? throw new Fail(404, 'not_found');
            $r = json_decode($e['body'], false);
            foreach (json_decode($e['members'], true) as $m) {
                if ($this->db->one('SELECT 1 FROM m2p_keys WHERE pk = ? AND account = ?', [$m, $a['id']])) {
                    throw new Fail(403, 'forbidden'); // no self-auditing
                }
            }
            if ((string) $r->player === $a['id']) {
                throw new Fail(403, 'forbidden'); // nor auditing what benefits you
            }
            $standing = false;
            foreach (array_column($this->db->all('SELECT pk FROM m2p_keys WHERE account = ? AND retired IS NULL', [$a['id']]), 'pk') as $k) {
                $standing = $standing || ($this->cfg['trusted_auditors_only'] ? $this->trusted($k) : $this->eligibleKey($k));
            }
            if (!$standing) {
                throw new Fail(403, 'forbidden');
            }
            $status = $e['status'];
            $first = $this->db->one('SELECT 1 FROM m2p_audit_votes WHERE receipt = ? AND account = ?', [$id, $a['id']]) === null;
            if ($status === 'pending_audit' && $first) {
                $agree = hash_equals($r->checkpoint, $computed) ? 1 : 0;
                $this->db->run('INSERT INTO m2p_audit_votes (receipt, account, agree) VALUES (?, ?, ?)', [$id, $a['id'], $agree]); // one answer per account
                if (!$agree) {
                    $this->flag($a['id'], 'audit_mismatch', $id);
                }
                // Each dissent must be outvoted: one hostile auditor delays a receipt, it cannot kill or pass it.
                $v = $this->db->one('SELECT SUM(agree) AS yes, COUNT(*) AS n FROM m2p_audit_votes WHERE receipt = ?', [$id]);
                $net = (int) $v['yes'] - ((int) $v['n'] - (int) $v['yes']);
                $need = (int) $this->cfg['required_audits'];
                if ($net >= $need && $this->db->run("UPDATE m2p_receipts SET status = 'final', audits = ? WHERE id = ? AND status = 'pending_audit'", [(int) $v['yes'], $id])->rowCount() === 1) {
                    $this->finalize($id, $r);
                    $status = 'final';
                } elseif (-$net >= $need + 1) {
                    $this->db->run("UPDATE m2p_receipts SET status = 'disputed' WHERE id = ? AND status = 'pending_audit'", [$id]);
                    $this->flag((string) $r->player, 'disputed_receipt', $id);
                    $status = 'disputed';
                }
            }
            return ['id' => $id, 'status' => $status];
        });
    }

    private function nodeView(string $k): array
    {
        return ['key' => $k, 'reputation' => $this->reputation($k), 'canJudge' => $this->eligibleKey($k)];
    }

    private function reputation(string $k): int
    {
        return (int) ($this->db->one('SELECT score FROM m2p_reputation WHERE node = ?', [$k])['score'] ?? 0);
    }

    /** Hash-chain beacon (one value per minute; another chain each week, or the week before would tell what comes), cached on disk. */
    private function beacon(): array
    {
        $n = 10080;
        $minute = intdiv($this->now(), 60000);
        [$season, $epoch] = [intdiv($minute, $n), $minute % $n + 1]; // from 1: 0 is the commitment
        $base = rtrim((string) $this->cfg['data_dir'], '/') . '/m2p-beacon-' . substr($this->hmac('beacon-file'), 0, 16);
        $file = "$base-$season.bin";
        $chain = is_file($file) ? (string) @file_get_contents($file) : '';
        if (strlen($chain) !== ($n + 1) * 32) {
            $h = hash('sha256', $this->hmac("beacon-seed|$season"), true);
            $parts = [$h];
            for ($i = 0; $i < $n; $i++) {
                $parts[] = $h = hash('sha256', $h, true);
            }
            $chain = implode('', array_reverse($parts));
            array_map(static fn ($old) => @unlink($old), glob("$base*") ?: []); // the seasons before
            // It holds the values to come of this season: owner-only (a data_dir in a shared /tmp would let
            // the host's other users read them), written whole and then renamed into place.
            $tmp = $file . '.' . bin2hex(random_bytes(4));
            $mask = umask(0077);
            if (@file_put_contents($tmp, $chain, LOCK_EX) !== false) {
                @rename($tmp, $file) || @unlink($tmp);
            }
            umask($mask);
        }
        return ['season' => $season, 'epoch' => $epoch, 'value' => bin2hex(substr($chain, $epoch * 32, 32)), 'commitment' => bin2hex(substr($chain, 0, 32))];
    }

    // -------------------------------------------------------- solo/offline

    private function loot(array $c): array
    {
        $a = $this->authed($c);
        $box = self::str($this->json($c)->boxId ?? null, 128, 1);
        $n = (int) ($this->db->one('SELECT n FROM m2p_loot_counts WHERE account = ? AND box = ?', [$a['id'], $box])['n'] ?? 0);
        // Same seed until claimed: retrying, reloading or reconnecting never re-rolls.
        return ['boxId' => $box, 'n' => $n, 'seed' => $this->hmac("loot|{$a['id']}|$box|$n")];
    }

    /** The names of loot boxes and of offline sessions are the player's word, and each takes a place for ever: not without end. */
    private function roomForMark(string $id): void
    {
        $n = $this->db->one('SELECT (SELECT COUNT(*) FROM m2p_loot_counts WHERE account = ?) + (SELECT COUNT(DISTINCT checkpoint) FROM m2p_offline WHERE account = ?) AS n', [$id, $id])['n'];
        if ((int) $n >= self::MAX_MARKS) {
            throw new Fail(409, 'limit_reached');
        }
    }

    private function lootClaim(array $c): array
    {
        $a = $this->member($c);
        $b = $this->json($c);
        $box = self::str($b->boxId ?? null, 128, 1);
        $n = self::int($b->n ?? null);
        return $this->db->tx(function () use ($a, $box, $n) {
            if (!$this->db->one('SELECT 1 FROM m2p_loot_counts WHERE account = ? AND box = ?', [$a['id'], $box])) {
                if ($n !== 0) {
                    throw new Fail(409, 'conflict');
                }
                $this->roomForMark($a['id']);
            }
            $this->db->upsert('m2p_loot_counts', ['account' => $a['id'], 'box' => $box, 'n' => 0], ['account', 'box'], []);
            if ($this->db->run('UPDATE m2p_loot_counts SET n = n + 1 WHERE account = ? AND box = ? AND n = ?', [$a['id'], $box, $n])->rowCount() !== 1) {
                throw new Fail(409, 'conflict');
            }
            return ['boxId' => $box, 'n' => $n + 1];
        });
    }

    private function offline(array $c): array
    {
        $a = $this->member($c);
        $b = $this->json($c, 512 * 1024);
        $cp = self::str($b->checkpoint ?? null, 128);
        $head = self::str($b->head ?? null, 128);
        $length = self::int($b->length ?? null);
        if ($length < 0 || $length > 1_000_000_000) {
            throw new Fail(400, 'bad_request');
        }
        $from = $b->from ?? null;
        $entries = $b->entries ?? null;
        if ($from !== null && (!$from instanceof \stdClass || !is_string($from->head ?? null) || strlen($from->head) > 128 || !is_int($from->length ?? null) || $from->length < 0)) {
            throw new Fail(400, 'bad_request');
        }
        if ($entries !== null && (!is_array($entries) || count($entries) > 5000)) {
            throw new Fail(400, 'bad_request');
        }
        $known = fn (string $h) => $this->db->one('SELECT len FROM m2p_offline WHERE account = ? AND checkpoint = ? AND head = ?', [$a['id'], $cp, $h]);
        // Branches before this sync (a longer head replacing its shorter self below is not a new one).
        $before = (int) $this->db->one('SELECT COUNT(*) AS n FROM m2p_offline WHERE account = ? AND checkpoint = ?', [$a['id'], $cp])['n'];
        if (!$before) {
            $this->roomForMark($a['id']);
        }
        // The answer to an earlier sync was lost and the player played on: the same session,
        // longer. Proven by hashing the entries since, it replaces the shorter head (as in Node).
        if ($from && is_array($entries) && !$known($head) && ($prev = $known($from->head)) && (int) $prev['len'] === $from->length
            && $this->extendsChain($from->head, $from->length, $entries, $head, $length)) {
            $this->db->run('DELETE FROM m2p_offline WHERE account = ? AND checkpoint = ? AND head = ?', [$a['id'], $cp, $from->head]);
        }
        $branches = (int) $this->db->one('SELECT COUNT(*) AS n FROM m2p_offline WHERE account = ? AND checkpoint = ?', [$a['id'], $cp])['n'];
        if ($branches < self::MAX_BRANCHES && !$known($head)) {
            // Capped: a cheater could otherwise post endless branches.
            $this->db->upsert('m2p_offline', ['account' => $a['id'], 'checkpoint' => $cp, 'head' => $head, 'len' => $length], ['account', 'checkpoint', 'head'], []);
            $branches = (int) $this->db->one('SELECT COUNT(*) AS n FROM m2p_offline WHERE account = ? AND checkpoint = ?', [$a['id'], $cp])['n'];
        }
        $flagged = $branches > 1;
        if ($flagged && $branches > $before) {
            // Once per new branch: resending the same heads used to add a flag every time and push
            // the operator's other flags out of the list.
            $this->flag($a['id'], 'offline_branch', $cp);
        }
        return ['accepted' => !$flagged, 'flagged' => $flagged, 'branches' => $branches];
    }

    /** Whether `entries` continue the chain at `fromHead` (length `fromLength`) up to `head` (length `length`). */
    private function extendsChain(string $fromHead, int $fromLength, array $entries, string $head, int $length): bool
    {
        if ($fromLength + count($entries) !== $length) {
            return false;
        }
        $prev = $fromHead;
        foreach (array_values($entries) as $n => $e) {
            if (!$e instanceof \stdClass || ($e->i ?? null) !== $fromLength + $n || ($e->prev ?? null) !== $prev) {
                return false;
            }
            try {
                $prev = hash('sha256', Canonical::encode($e)); // AttemptChain.hashEntry
            } catch (\Throwable) {
                return false;
            }
        }
        return $prev === $head;
    }

    // -------------------------------------------------------------- social

    private function leaderboard(array $c, string $id): array
    {
        $a = $this->authed($c);
        $limit = min(100, max(1, self::qInt($c['query'], 'limit', 20)));
        [$order, $better] = $this->ascending($id) ? ['ASC', '<'] : ['DESC', '>'];
        $rows = $this->db->all("SELECT player, score FROM m2p_boards WHERE board = ? ORDER BY score $order, player ASC LIMIT $limit", [$id]);
        // The name of each one's first character.
        $names = [];
        if ($rows) {
            $marks = implode(',', array_fill(0, count($rows), '?'));
            foreach ($this->db->all("SELECT account, name FROM m2p_characters WHERE account IN ($marks) ORDER BY account, pos", array_column($rows, 'player')) as $r) {
                $names[$r['account']] ??= $r['name'];
            }
        }
        $out = ['entries' => array_map(static fn ($r) => ['player' => $r['player'], 'score' => (int) $r['score'], ...(isset($names[$r['player']]) ? ['name' => $names[$r['player']]] : [])], $rows)];
        // Where the one that asks is, on the list or not.
        $mine = $this->db->one('SELECT score FROM m2p_boards WHERE board = ? AND player = ?', [$id, $a['id']]);
        if ($mine) {
            $s = (int) $mine['score'];
            $before = $this->db->one("SELECT COUNT(*) AS n FROM m2p_boards WHERE board = ? AND (score $better ? OR (score = ? AND player < ?))", [$id, $s, $s, $a['id']]);
            $out['mine'] = ['score' => $s, 'place' => (int) $before['n'] + 1];
        }
        return $out;
    }

    private function friendList(string $id): array
    {
        $rows = $this->db->all('SELECT b, status FROM m2p_friends WHERE a = ? ORDER BY b', [$id]);
        return ['friends' => array_map(static fn ($r) => ['account' => $r['b'], 'status' => $r['status']], $rows)];
    }

    private function setFriend(string $a, string $b, ?string $status): void
    {
        if ($status) {
            $this->db->upsert('m2p_friends', ['a' => $a, 'b' => $b, 'status' => $status], ['a', 'b']);
        } else {
            $this->db->run('DELETE FROM m2p_friends WHERE a = ? AND b = ?', [$a, $b]);
        }
    }

    private const FRIEND_LIMITS = ['friends' => 1000, 'pending_out' => 100, 'pending_in' => 500, 'blocked' => 1000];

    private function friendStatus(string $a, string $b): ?string
    {
        return $this->db->one('SELECT status FROM m2p_friends WHERE a = ? AND b = ?', [$a, $b])['status'] ?? null;
    }

    private function friendCount(string $a, string $status): int
    {
        return (int) $this->db->one('SELECT COUNT(*) AS n FROM m2p_friends WHERE a = ? AND status = ?', [$a, $status])['n'];
    }

    private function friendRequest(array $c, string $other): array
    {
        $a = $this->authed($c);
        $target = $this->db->one('SELECT banned, banned_until FROM m2p_accounts WHERE id = ?', [$other]);
        $mine = $this->friendStatus($a['id'], $other);
        $theirs = $this->friendStatus($other, $a['id']);
        // A block looks exactly like an unknown account: the blocked player learns nothing.
        if ($other === $a['id'] || !$target || $this->bannedRow($target) || $theirs === 'blocked' || $mine === 'blocked') {
            throw new Fail(404, 'not_found');
        }
        $this->db->tx(function () use ($a, $other) {
            // Read again under a lock on both accounts: crossing requests cannot interleave.
            $this->db->lockRows('m2p_accounts', 'id', [$a['id'], $other]);
            $mine = $this->friendStatus($a['id'], $other);
            $theirs = $this->friendStatus($other, $a['id']);
            if ($theirs === 'blocked' || $mine === 'blocked') {
                throw new Fail(404, 'not_found');
            }
            if ($mine === 'friends' || $mine === 'pending_out') {
                return;
            }
            if ($theirs === 'pending_out') {
                if ($this->friendCount($a['id'], 'friends') >= self::FRIEND_LIMITS['friends'] || $this->friendCount($other, 'friends') >= self::FRIEND_LIMITS['friends']) {
                    throw new Fail(409, 'limit_reached');
                }
                $this->setFriend($a['id'], $other, 'friends');
                $this->setFriend($other, $a['id'], 'friends');
            } else {
                if ($this->friendCount($a['id'], 'pending_out') >= self::FRIEND_LIMITS['pending_out'] || $this->friendCount($other, 'pending_in') >= self::FRIEND_LIMITS['pending_in']) {
                    throw new Fail(409, 'limit_reached');
                }
                $this->setFriend($a['id'], $other, 'pending_out');
                $this->setFriend($other, $a['id'], 'pending_in');
            }
        });
        return $this->friendList($a['id']);
    }

    /** Blocks an account: removes any link and hides you from its requests. */
    private function friendBlock(array $c, string $other): array
    {
        $a = $this->authed($c);
        if ($other === $a['id'] || !$this->db->one('SELECT 1 FROM m2p_accounts WHERE id = ?', [$other])) {
            throw new Fail(404, 'not_found');
        }
        $this->db->tx(function () use ($a, $other) {
            $this->db->lockRows('m2p_accounts', 'id', [$a['id'], $other]);
            if ($this->friendStatus($a['id'], $other) !== 'blocked' && $this->friendCount($a['id'], 'blocked') >= self::FRIEND_LIMITS['blocked']) {
                throw new Fail(409, 'limit_reached');
            }
            $this->setFriend($a['id'], $other, 'blocked');
            if ($this->friendStatus($other, $a['id']) !== 'blocked') {
                $this->setFriend($other, $a['id'], null);
            }
        });
        return $this->friendList($a['id']);
    }

    /** Unfriends, cancels or declines a request, or unblocks. */
    private function friendRemove(array $c, string $other): array
    {
        $a = $this->authed($c);
        $this->db->tx(function () use ($a, $other) {
            $this->db->lockRows('m2p_accounts', 'id', [$a['id'], $other]);
            $mine = $this->friendStatus($a['id'], $other);
            $this->setFriend($a['id'], $other, null);
            if ($mine !== 'blocked' && $this->friendStatus($other, $a['id']) !== 'blocked') {
                $this->setFriend($other, $a['id'], null);
            }
        });
        return $this->friendList($a['id']);
    }

    // Room invites: one per pair (a new one replaces it), 10 minutes, only between friends
    // (so a block or an unfriend hides them at once). Same rules as the Node hub.
    // ------------------------------------------------------------ shared data
    // A persistent world: chunks of a map, a town's buildings… `player:<id>` (and `player:<id>:…`)
    // is that player's to write; the rest is for accounts with standing (hosts, judges, your
    // servers). Writes carry the version they replace. Same rules as the Node hub.
    /** The `sector` of a receipt for a committee's gift: its `checkpoint` says which, and it is kept once, whoever signs it (as the Node hub). */
    private const GIFT_SECTOR = -1;
    private const SHARED_KEYS = 100000;
    /** What a player may sign for others an hour, in times what one may be given (`committee_value_per_hour`). As the Node hub. */
    private const SIGNS = 20;
    /** Scores a player may be given an hour by players without standing, on `committee_boards`. As the Node hub. */
    private const SCORES = 100;
    /** Writes each signer account makes a minute at most in committee spaces (`committee_spaces`), as the Node hub. */
    private const COSIGNED_PER_MINUTE = 30;
    private const PLAYER_KEYS = 1000;
    private const PLAYER_BYTES = 4194304;

    private static function sharedId(string $space, string $key): string
    {
        return bin2hex($space) . ':' . bin2hex($key);
    }

    /** A player's own spaces (`player:<id>` and `player:<id>:…`) for its data export, ordered as the Node hub orders them. */
    private function ownShared(string $id): array
    {
        $h = bin2hex('player:' . $id);
        $out = [];
        foreach ($this->db->all('SELECT k, version, data FROM m2p_shared WHERE k LIKE ? OR k LIKE ?', [$h . ':%', $h . '3a%']) as $r) {
            [$sp, $key] = explode(':', $r['k'], 2);
            $out[] = ['space' => (string) hex2bin($sp), 'key' => (string) hex2bin($key), 'version' => (int) $r['version'], 'data' => json_decode($r['data'], false)];
        }
        usort($out, fn ($x, $y) => strcmp($x['space'], $y['space']) ?: strcmp($x['key'], $y['key']));
        return $out;
    }

    private function sharedGet(array $c, string $space, string $key): array
    {
        $this->authed($c);
        $row = $this->db->one('SELECT version, data, at FROM m2p_shared WHERE k = ?', [self::sharedId($space, $key)]);
        return $row && ((int) $row['at'] === 0 || (int) $row['at'] >= $this->lapsedBefore($space)) ? ['version' => (int) $row['version'], 'data' => json_decode($row['data'], false)] : ['version' => 0, 'data' => null];
    }

    /** Keys of a space in order, with their versions, after `after` (100 at most). */
    private function sharedList(array $c, string $space): array
    {
        $this->authed($c);
        $q = $c['query'];
        $after = $q['after'] ?? '';
        if (!is_string($after) || strlen($after) > 128) {
            throw new Fail(400, 'bad_request');
        }
        $limit = min(100, max(1, self::qInt($q, 'limit', 100)));
        $prefix = bin2hex($space) . ':';
        $rows = $this->db->all("SELECT k, version FROM m2p_shared WHERE k > ? AND k < ? AND (at = 0 OR at >= ?) ORDER BY k LIMIT $limit", [$prefix . bin2hex($after), bin2hex($space) . ';', $this->lapsedBefore($space)]);
        $entries = array_map(static fn ($r) => ['key' => (string) hex2bin(substr($r['k'], strlen($prefix))), 'version' => (int) $r['version']], $rows);
        return ['entries' => $entries, 'cursor' => $entries ? end($entries)['key'] : $after];
    }

    private function committeeSpace(string $space): bool
    {
        return self::listed($this->cfg['committee_spaces'], $space);
    }

    /** Values of a committee space last written before this (ms) read as never written (`committee_keep_days`); 0 in the others. */
    private function lapsedBefore(string $space): int
    {
        $days = (float) $this->cfg['committee_keep_days'];
        return $days > 0 && $this->committeeSpace($space) ? (int) floor($this->now() - $days * 86400000) : 0;
    }

    /**
     * In a committee space (`committee_spaces`, as the Node hub's `committeeSpaces`): signed by the
     * keys of two accounts at least (as `voucher` counts them), each signing what is written; each
     * signer account writes `COSIGNED_PER_MINUTE` a minute at most there.
     */
    private function cosigned(string $space, string $key, int $version, mixed $data, mixed $signed): bool
    {
        if (!is_array($signed) || count($signed) > 9) {
            return false;
        }
        if (!$this->committeeSpace($space)) {
            return false;
        }
        $value = (object) ['t' => 'm2p.shared', 'space' => $space, 'key' => $key, 'version' => $version, 'data' => $data];
        $by = [];
        foreach ($signed as $s) {
            if (!is_array($s) || count($s) !== 2 || !is_string($s[0]) || !is_string($s[1])) {
                continue;
            }
            $acc = $this->voucher($s[0]);
            if ($acc !== null && !isset($by[$acc]) && Canonical::verify($s[0], $value, $s[1])) {
                $by[$acc] = true;
            }
        }
        if (count($by) < 2) {
            return false;
        }
        // Each signer account writes 30 a minute at most there (two that agree cannot rewrite a whole world).
        $this->rateLimit(array_map(fn ($a) => ['cw:' . $a, self::COSIGNED_PER_MINUTE / max(1, (float) $this->cfg['rate_per_minute'])], array_keys($by)));
        return true;
    }

    private function sharedPut(array $c, string $space, string $key): array
    {
        $a = $this->member($c);
        $b = $this->json($c, 81920);
        $version = self::int($b->version ?? null);
        if ($version < 0) {
            throw new Fail(400, 'bad_request');
        }
        // `player:<id>` (and `player:<id>:…`) is that player's (and your trusted servers'), never
        // another player's however much standing it has; the rest is for accounts with standing.
        $owner = str_starts_with($space, 'player:') ? explode(':', substr($space, 7))[0] : null;
        $keys = array_column($this->db->all('SELECT pk FROM m2p_keys WHERE account = ? AND retired IS NULL', [$a['id']]), 'pk');
        $may = $owner !== null
            ? $owner === $a['id'] || array_filter($keys, fn ($k) => $this->trusted($k)) !== []
            : array_filter($keys, fn ($k) => $this->eligibleKey($k)) !== [];
        $data = property_exists($b, 'data') ? $b->data : null;
        if (!$may && !$this->cosigned($space, $key, $version, $data, $b->signed ?? null)) {
            throw new Fail(403, 'forbidden');
        }
        $encoded = Canonical::encode($data);
        if (strlen($encoded) > 65536) {
            throw new Fail(413, 'too_large');
        }
        $id = self::sharedId($space, $key);
        return $this->db->tx(function () use ($owner, $id, $space, $version, $data, $encoded) {
            if ($owner !== null) {
                // A player's own spaces have a quota (they could otherwise fill the server's disk), whoever writes them.
                $this->db->lockRows('m2p_accounts', 'id', [$owner]);
                $h = bin2hex('player:' . $owner);
                $q = $this->db->one('SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS b FROM m2p_shared WHERE (k LIKE ? OR k LIKE ?) AND k <> ?', [$h . ':%', $h . '3a%', $id]);
                if ((int) $q['n'] + 1 > self::PLAYER_KEYS || (int) $q['b'] + strlen($encoded) > self::PLAYER_BYTES) {
                    throw new Fail(409, 'limit_reached');
                }
            }
            $lapsed = $this->lapsedBefore($space);
            $this->db->run('DELETE FROM m2p_shared WHERE k = ? AND at > 0 AND at < ?', [$id, $lapsed]);
            $cur = $this->db->one('SELECT version FROM m2p_shared WHERE k = ?', [$id]);
            if ((int) ($cur['version'] ?? 0) !== $version) {
                throw new Fail(409, 'conflict');
            }
            if ($cur) {
                if ($this->db->run('UPDATE m2p_shared SET version = ?, data = ?, size = ?, at = ? WHERE k = ? AND version = ?', [$version + 1, $encoded, strlen($encoded), $this->now(), $id, $version])->rowCount() !== 1) {
                    throw new Fail(409, 'conflict');
                }
            } else {
                $prefix = bin2hex($space) . ':';
                $range = [$prefix, bin2hex($space) . ';'];
                $full = fn () => (int) $this->db->one('SELECT COUNT(*) AS n FROM m2p_shared WHERE k > ? AND k < ?', $range)['n'] >= self::SHARED_KEYS;
                if ($full()) {
                    // What lapsed leaves its place.
                    $this->db->run('DELETE FROM m2p_shared WHERE k > ? AND k < ? AND at > 0 AND at < ?', [...$range, $lapsed]);
                    if ($full()) {
                        throw new Fail(409, 'limit_reached');
                    }
                }
                try {
                    $this->db->run('INSERT INTO m2p_shared (k, version, data, size, at) VALUES (?, ?, ?, ?, ?)', [$id, 1, $encoded, strlen($encoded), $this->now()]);
                } catch (\PDOException $e) {
                    if (Db::isUniqueViolation($e)) {
                        throw new Fail(409, 'conflict'); // another writer was first
                    }
                    throw $e;
                }
            }
            return ['version' => $version + 1, 'data' => $data];
        });
    }

    // --------------------------------------------------------------- messages
    // To a friend or to your guild, kept for their readers: 500 characters, 30 days, 200 per box,
    // 30 a minute per sender. Same rules as the Node hub.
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

    public const UNSAFE_TEXT = '/[\x{0000}-\x{001F}\x{007F}-\x{009F}\x{200B}\x{2028}\x{2029}\x{202A}-\x{202E}\x{2066}-\x{2069}\x{FEFF}]/u';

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

    // ------------------------------------------------------------ matchmaking
    // One ticket per account (a party queues as one ticket); 30 s without a poll and it leaves the
    // queue; a match is shown for 2 min. Players may be 100 apart in skill, widening by 10 per
    // second the oldest has waited. Same rules as the Node hub.
    private const MATCH_IDLE = 30000;
    private const MATCH_KEEP = 120000;

    /** Takes an account out of any queue (with its whole party ticket, if it was in one). */
    private function matchLeave(array $c): array
    {
        $this->unqueue($this->authed($c)['id']);
        return ['ok' => true];
    }

    private function unqueue(string $account): void
    {
        $row = $this->db->one('SELECT ticket FROM m2p_tickets WHERE account = ?', [$account]);
        if ($row) {
            $this->db->run('DELETE FROM m2p_tickets WHERE ticket = ?', [$row['ticket']]);
        }
    }

    private function matchJoin(array $c): array
    {
        $a = $this->authed($c);
        $b = $this->json($c);
        $queue = self::match(self::ROOM, $b->queue ?? null);
        $size = $b->size ?? null;
        $skill = $b->skill ?? 0;
        $withParty = $b->party ?? null;
        if (!is_int($size) || $size < 2 || $size > 64 || !is_int($skill) || $skill < 0 || $skill > 1000000 || ($withParty !== null && $withParty !== true)) {
            throw new Fail(400, 'bad_request');
        }
        $members = [$a['id']];
        if ($withParty) {
            // The leader queues the whole party.
            $p = $this->myParty($a['id']) ?? throw new Fail(404, 'not_found');
            if ($p['leader'] !== $a['id']) {
                throw new Fail(403, 'forbidden');
            }
            if (count($p['members']) > $size) {
                throw new Fail(400, 'bad_request');
            }
            $members = $p['members'];
        }
        $t = $this->now();
        $this->db->tx(function () use ($a, $members, $queue, $size, $skill, $t) {
            $this->db->run('DELETE FROM m2p_tickets WHERE (room IS NULL AND seen < ?) OR (room IS NOT NULL AND matched < ?)', [$t - self::MATCH_IDLE, $t - self::MATCH_KEEP]);
            foreach ($members as $m) {
                $this->unqueue($m);
            }
            foreach ($members as $m) {
                $this->db->run('INSERT INTO m2p_tickets (account, ticket, queue, size, skill, joined, seen) VALUES (?, ?, ?, ?, ?, ?, ?)', [$m, $a['id'], $queue, $size, $skill, $t, $t]);
            }
        });
        $this->tryMatch($queue, $size);
        return $this->ticketView($a['id']);
    }

    private function matchPoll(array $c): array
    {
        $a = $this->authed($c);
        $row = $this->db->one('SELECT ticket, queue, size, room FROM m2p_tickets WHERE account = ?', [$a['id']]);
        if ($row && $row['room'] === null) {
            $this->db->run('UPDATE m2p_tickets SET seen = ? WHERE ticket = ?', [$this->now(), $row['ticket']]);
            $this->tryMatch($row['queue'], (int) $row['size']);
        }
        return $this->ticketView($a['id']);
    }

    /** Tickets still waiting in a queue, oldest first (polled in the last 30 s), each with its members. */
    private function waitingIn(string $queue, int $size): array
    {
        $rows = $this->db->all('SELECT account, ticket, skill, joined FROM m2p_tickets WHERE room IS NULL AND queue = ? AND size = ? AND seen > ? ORDER BY joined, ticket, account', [$queue, $size, $this->now() - self::MATCH_IDLE]);
        $tickets = [];
        foreach ($rows as $r) {
            $tickets[$r['ticket']] ??= ['id' => $r['ticket'], 'skill' => (int) $r['skill'], 'joined' => (int) $r['joined'], 'members' => []];
            $tickets[$r['ticket']]['members'][] = $r['account'];
        }
        return array_values($tickets);
    }

    private function anyBlocked(array $a, array $b): bool
    {
        $ia = implode(',', array_fill(0, count($a), '?'));
        $ib = implode(',', array_fill(0, count($b), '?'));
        return (bool) $this->db->one("SELECT 1 FROM m2p_friends WHERE status = 'blocked' AND ((a IN ($ia) AND b IN ($ib)) OR (a IN ($ib) AND b IN ($ia)))", [...$a, ...$b, ...$b, ...$a]);
    }

    /**
     * Forms every match it can: each waiting ticket, oldest first, takes the next ones within its
     * skill window that fit (a party counts all its members) and that nobody in the group blocked.
     * A ticket nobody is close to never holds up the others.
     */
    private function tryMatch(string $queue, int $size): void
    {
        $this->db->tx(function () use ($queue, $size) {
            $list = $this->waitingIn($queue, $size);
            for ($i = 0; $i < count($list); $i++) {
                $first = $list[$i];
                $window = 100 + intdiv($this->now() - $first['joined'], 1000) * 10;
                $group = [$first['id']];
                $players = $first['members'];
                foreach (array_slice($list, $i + 1) as $t) {
                    if (count($players) === $size) {
                        break;
                    }
                    if (count($players) + count($t['members']) > $size || abs($t['skill'] - $first['skill']) > $window || $this->anyBlocked($t['members'], $players)) {
                        continue;
                    }
                    $group[] = $t['id'];
                    $players = [...$players, ...$t['members']];
                }
                if (count($players) < $size) {
                    continue;
                }
                sort($players, SORT_STRING);
                $room = 'match:' . bin2hex(random_bytes(8));
                $in = implode(',', array_fill(0, count($group), '?'));
                // Only tickets still waiting: a concurrent request that matched one of them makes this retry.
                $n = $this->db->run("UPDATE m2p_tickets SET room = ?, players = ?, matched = ? WHERE room IS NULL AND ticket IN ($in)", [$room, json_encode($players), $this->now(), ...$group])->rowCount();
                if ($n !== count($players)) {
                    throw new Retry();
                }
                $list = array_values(array_filter($list, fn ($t) => !in_array($t['id'], $group, true)));
                $i = -1; // start again from the oldest left
            }
        });
    }

    private function ticketView(string $account): array
    {
        $t = $this->db->one('SELECT * FROM m2p_tickets WHERE account = ?', [$account]);
        if (!$t || ($t['room'] !== null && (int) $t['matched'] < $this->now() - self::MATCH_KEEP)) {
            return ['status' => 'none'];
        }
        if ($t['room'] !== null) {
            return ['status' => 'matched', 'queue' => $t['queue'], 'room' => $t['room'], 'players' => json_decode($t['players'], true)];
        }
        $waiting = array_sum(array_map(fn ($x) => count($x['members']), $this->waitingIn($t['queue'], (int) $t['size'])));
        return ['status' => 'waiting', 'queue' => $t['queue'], 'size' => (int) $t['size'], 'waiting' => $waiting, 'since' => (int) $t['joined']];
    }

    // ---------------------------------------------------------------- parties
    // A group that plays together: its own room, queues together. Same rules as the Node hub.

    private function myParty(string $account): ?array
    {
        $m = $this->db->one('SELECT party FROM m2p_party_members WHERE account = ?', [$account]);
        return $m ? $this->partyById($m['party']) : null;
    }

    private function partyById(string $id): ?array
    {
        $p = $this->db->one('SELECT * FROM m2p_parties WHERE id = ?', [$id]);
        if (!$p) {
            return null;
        }
        $members = array_column($this->db->all('SELECT account FROM m2p_party_members WHERE party = ? ORDER BY pos', [$id]), 'account');
        return ['id' => $p['id'], 'leader' => $p['leader'], 'members' => $members, 'max' => (int) $p['max_size'], 'room' => 'party:' . $p['id']];
    }

    private function partyLeave(array $c): array
    {
        $this->leaveParty($this->authed($c)['id']);
        return ['ok' => true];
    }

    /** Leaves the current party: the next member leads; an empty party is gone. Any change cancels its queue ticket. */
    private function leaveParty(string $account, ?string $only = null): void
    {
        $this->db->tx(function () use ($account, $only) {
            // Locking reads only: on MySQL a plain read would fix the transaction's snapshot, and a
            // kick could then see the player in this party after they had joined another one (and
            // take them out of that one), or two last members could each see the other still there.
            $lock = $this->db->driver === 'sqlite' ? '' : ' FOR UPDATE';
            $m = $this->db->one("SELECT party FROM m2p_party_members WHERE account = ?$lock", [$account]);
            if (!$m || ($only !== null && $m['party'] !== $only)) {
                return; // not in a party, or (a kick) no longer in that one
            }
            $id = $m['party'];
            $p = $this->db->one("SELECT id, leader FROM m2p_parties WHERE id = ?$lock", [$id]);
            $members = array_column($this->db->all("SELECT account FROM m2p_party_members WHERE party = ? ORDER BY pos$lock", [$id]), 'account');
            if (!$p || !in_array($account, $members, true)) {
                return;
            }
            $this->unqueue($p['leader']);
            $this->db->run('DELETE FROM m2p_party_members WHERE account = ? AND party = ?', [$account, $id]);
            $rest = array_values(array_diff($members, [$account]));
            if (!$rest) {
                $this->db->run('DELETE FROM m2p_parties WHERE id = ?', [$id]);
                $this->db->run('DELETE FROM m2p_messages WHERE party = ?', [$id]);
                $this->db->run('DELETE FROM m2p_party_invites WHERE party = ?', [$id]);
            } elseif ($p['leader'] === $account) {
                $this->db->run('UPDATE m2p_parties SET leader = ? WHERE id = ?', [$rest[0], $id]);
            }
        });
    }

    private function leaderParty(string $account): array
    {
        $p = $this->myParty($account) ?? throw new Fail(404, 'not_found');
        if ($p['leader'] !== $account) {
            throw new Fail(403, 'forbidden');
        }
        return $p;
    }

    private function partyCreate(array $c): array
    {
        $a = $this->authed($c);
        $b = $this->json($c);
        $max = $b->max ?? 5;
        if (!is_int($max) || $max < 2 || $max > 40) {
            throw new Fail(400, 'bad_request');
        }
        $id = bin2hex(random_bytes(8));
        $this->db->tx(function () use ($a, $id, $max) {
            $this->leaveParty($a['id']);
            $this->db->run('INSERT INTO m2p_parties (id, leader, max_size) VALUES (?, ?, ?)', [$id, $a['id'], $max]);
            $this->db->run('INSERT INTO m2p_party_members (account, party, pos) VALUES (?, ?, ?)', [$a['id'], $id, $this->nextPos()]);
        });
        return $this->partyById($id);
    }

    /** Join order (the next leader is the member who joined first). */
    private function nextPos(): int
    {
        return (int) ($this->db->one('SELECT MAX(pos) AS m FROM m2p_party_members')['m'] ?? 0) + 1;
    }

    private function partyGet(array $c): array
    {
        $a = $this->authed($c);
        $p = $this->myParty($a['id']);
        $rows = $this->db->all('SELECT i.party, p.leader FROM m2p_party_invites i JOIN m2p_parties p ON p.id = i.party WHERE i.account = ? AND i.at > ? ORDER BY i.at, i.party', [$a['id'], $this->now() - self::INVITE_TTL]);
        return ['party' => $p, 'invites' => array_map(static fn ($r) => ['party' => $r['party'], 'from' => $r['leader']], $rows)];
    }

    private function partyInvite(array $c): array
    {
        $a = $this->authed($c);
        $to = self::str($this->json($c)->to ?? null, 36);
        $p = $this->leaderParty($a['id']);
        $target = $this->db->one('SELECT banned, banned_until FROM m2p_accounts WHERE id = ?', [$to]);
        // A block, an unknown or banned account, or yourself: all look the same.
        if ($to === $a['id'] || !$target || $this->bannedRow($target) || $this->anyBlocked([$a['id']], [$to])) {
            throw new Fail(404, 'not_found');
        }
        if (random_int(0, 99) === 0) {
            $this->db->run('DELETE FROM m2p_party_invites WHERE at <= ?', [$this->now() - self::INVITE_TTL]); // everyone's, now and then
        }
        $this->db->tx(function () use ($to, $p) {
            $this->db->run('DELETE FROM m2p_party_invites WHERE account = ? AND at <= ?', [$to, $this->now() - self::INVITE_TTL]);
            $mine = $this->db->one('SELECT 1 FROM m2p_party_invites WHERE account = ? AND party = ?', [$to, $p['id']]);
            if (!$mine && (int) $this->db->one('SELECT COUNT(*) AS n FROM m2p_party_invites WHERE account = ?', [$to])['n'] >= 20) {
                throw new Fail(409, 'limit_reached');
            }
            $this->db->upsert('m2p_party_invites', ['account' => $to, 'party' => $p['id'], 'at' => $this->now()], ['account', 'party']);
        });
        return ['ok' => true];
    }

    private function partyJoin(array $c): array
    {
        $a = $this->authed($c);
        $id = self::str($this->json($c)->id ?? null, 36);
        return $this->db->tx(function () use ($a, $id) {
            // Lock the party before reading anything: on MySQL a read before the lock would see an
            // older snapshot, and two players could take the last place.
            $this->db->lockRows('m2p_parties', 'id', [$id]);
            $inv = $this->db->one('SELECT at FROM m2p_party_invites WHERE account = ? AND party = ?', [$a['id'], $id]);
            $p = $this->partyById($id);
            if (!$inv || (int) $inv['at'] <= $this->now() - self::INVITE_TTL || !$p) {
                throw new Fail(404, 'not_found');
            }
            if (count($p['members']) >= $p['max']) {
                throw new Fail(409, 'limit_reached');
            }
            $this->db->run('DELETE FROM m2p_party_invites WHERE account = ? AND party = ?', [$a['id'], $id]);
            $this->leaveParty($a['id']);
            $p = $this->partyById($id) ?? throw new Fail(404, 'not_found'); // it may have been our own, now empty
            $this->unqueue($p['leader']);
            $this->db->run('INSERT INTO m2p_party_members (account, party, pos) VALUES (?, ?, ?)', [$a['id'], $id, $this->nextPos()]);
            return $this->partyById($id);
        });
    }

    private function partyKick(array $c): array
    {
        $a = $this->authed($c);
        $member = self::str($this->json($c)->member ?? null, 36);
        $p = $this->leaderParty($a['id']);
        if ($member === $a['id'] || !in_array($member, $p['members'], true)) {
            throw new Fail(404, 'not_found');
        }
        $this->leaveParty($member, $p['id']); // only from this party, if they moved on meanwhile
        return $this->partyById($p['id']);
    }

    private function partyLead(array $c): array
    {
        $a = $this->authed($c);
        $member = self::str($this->json($c)->member ?? null, 36);
        $p = $this->leaderParty($a['id']);
        if (!in_array($member, $p['members'], true)) {
            throw new Fail(404, 'not_found');
        }
        $this->db->tx(function () use ($a, $member, $p) {
            // Under the lock: the new leader must still be a member, and we still the leader.
            $this->db->lockRows('m2p_parties', 'id', [$p['id']]);
            $now = $this->partyById($p['id']);
            if (!$now || $now['leader'] !== $a['id'] || !in_array($member, $now['members'], true)) {
                throw new Fail(404, 'not_found');
            }
            $this->unqueue($now['leader']);
            $this->db->run('UPDATE m2p_parties SET leader = ? WHERE id = ?', [$member, $p['id']]);
        });
        return $this->partyById($p['id']);
    }

    private const INVITE_TTL = 600000;

    private function invite(array $c): array
    {
        $a = $this->authed($c);
        $b = $this->json($c);
        $to = self::str($b->to ?? null, 36);
        $room = self::match(self::ROOM, $b->room ?? null);
        // Not a friend looks like an unknown account, as with friend requests.
        if ($this->friendStatus($a['id'], $to) !== 'friends') {
            throw new Fail(404, 'not_found');
        }
        $this->db->run('DELETE FROM m2p_invites WHERE at < ?', [$this->now() - self::INVITE_TTL]);
        $this->db->upsert('m2p_invites', ['to_acc' => $to, 'from_acc' => $a['id'], 'room' => $room, 'at' => $this->now()], ['to_acc', 'from_acc']);
        return ['ok' => true];
    }

    private function inviteList(array $c): array
    {
        $a = $this->authed($c);
        $rows = $this->db->all(
            "SELECT i.from_acc, i.room, i.at FROM m2p_invites i JOIN m2p_friends f ON f.a = i.to_acc AND f.b = i.from_acc AND f.status = 'friends'
             WHERE i.to_acc = ? AND i.at > ? ORDER BY i.at DESC, i.from_acc",
            [$a['id'], $this->now() - self::INVITE_TTL],
        );
        return ['invites' => array_map(static fn ($r) => ['from' => $r['from_acc'], 'room' => $r['room'], 'at' => (int) $r['at']], $rows)];
    }

    private function inviteDismiss(array $c, string $from): array
    {
        $a = $this->authed($c);
        $this->db->run('DELETE FROM m2p_invites WHERE to_acc = ? AND from_acc = ?', [$a['id'], $from]);
        return ['ok' => true];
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

    // --------------------------------------------------------------- admin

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
        $may = $this->staff($c, 'flags', 'judge', 'ban', 'mute', 'kick', 'grant', 'undo', 'roles')['may'];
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
            ? $out + ['reports' => $this->justice()->about($id), 'verdicts' => array_map(static fn ($v) => Justice::view($v), $this->justice()->list($id, false))]
            : $out;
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

    /** Ends the account's sessions and edge tickets and frees its seats (it can sign in again unless banned). */
    private function kickAccount(string $id): void
    {
        $this->db->run('UPDATE m2p_accounts SET sv = sv + 1 WHERE id = ?', [$id]);
        $this->revoke($id);
        $this->db->run('DELETE FROM m2p_seats WHERE account = ?', [$id]);
    }

    private const ROLE = '/^[a-z][a-z0-9_-]{0,23}$/D';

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
        $this->kickAccount($id); // the new roles count from the next sign-in (edge tickets carry them)
        $this->staffLog($who, 'roles', $id, implode(',', $b->roles));
        return $this->view($this->db->one('SELECT * FROM m2p_accounts WHERE id = ?', [$id]));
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

    private function adminFlags(array $c): array
    {
        $this->staff($c, 'flags');
        $rows = $this->db->all('SELECT account, kind, detail, at FROM m2p_flags ORDER BY id DESC LIMIT 500');
        return ['flags' => array_map(static fn ($r) => ['account' => $r['account'], 'kind' => $r['kind'], 'detail' => $r['detail'], 'at' => (int) $r['at']], $rows)];
    }

    /** Every room on this hub (oldest first, at most 200), for staff. */
    private function adminRooms(array $c): array
    {
        $this->staff($c, 'rooms');
        $type = $c['query']['type'] ?? null;
        return $this->rooms()->adminList($type === null ? null : (string) $type);
    }

    /** Closes a room at once: its members' next renewal answers 404. */
    private function adminCloseRoom(array $c): array
    {
        $who = $this->staff($c, 'rooms');
        $room = self::match(self::ROOM_ID, $this->json($c)->room ?? null);
        $this->rooms()->close($room);
        $this->staffLog($who, 'close_room', $room);
        return [];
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
