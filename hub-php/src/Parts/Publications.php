<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub\Parts;

use Mesh2Play\Hub;
use Mesh2Play\Hub\Canonical;
use Mesh2Play\Hub\Fail;

/** Publications: news, events, settings and notices, in one signed document. */
trait Publications
{
    private ?Hub\Publications $published = null;

    /** @return list<array{0:string,1:string,2:callable}> */
    private function publicationsRoutes(): array
    {
        return [
            ['GET', '/publications', fn ($c) => $this->publications($c)],
            ['POST', '/publications/claim', fn ($c) => $this->claimGift($c)],
            ['GET', '/publications/claimed', fn ($c) => $this->claimedGifts($c)],
            ['GET', '/admin/publications', fn ($c) => $this->adminPublications($c)],
            ['POST', '/admin/publications', fn ($c) => $this->adminPublish($c)],
            ['DELETE', '/admin/publications/([\w.:-]{1,128})', fn ($c, $id) => $this->adminWithdraw($c, $id)],
        ];
    }

    private function published(): Hub\Publications
    {
        return $this->published ??= new Hub\Publications($this->db);
    }

    /**
     * What is published, signed: players pass it on. Made again when something is published, when
     * something that waited comes into it, and now and then, so what ended leaves it.
     */
    private function publications(array $c): array
    {
        $have = self::qInt($c['query'], 'have', 0);
        $t = $this->now();
        $read = fn () => json_decode((string) ($this->db->one("SELECT v FROM m2p_kv WHERE k = 'published'")['v'] ?? ''), false);
        $good = static fn (?\stdClass $doc, int $changed) => $doc && $doc->at >= $changed && $t < ($doc->next ?? PHP_INT_MAX) && $t - $doc->at < Hub\Publications::BEHIND_MS;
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
        $id = self::match(Hub\Publications::ID, $this->json($c)->id ?? null);
        $p = $this->published()->now($id, $this->now());
        if (!isset($p->gift)) {
            throw new Fail(404, 'not_found');
        }
        if (!Hub\Publications::isFor($p, $a['id'], self::rolesOf($a))) {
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
        $p = Hub\Publications::read($this->json($c));
        $who = $this->staff($c, $p->type === 'config' ? 'config' : 'announce');
        if (isset($p->gift) && !$who['all']) {
            $this->staff($c, 'grant');
        }
        return $this->changePublished($who, 'publish', function () use ($p) {
            $t = $this->now();
            $p->from = max($p->from ?? 0, Hub\Publications::soonest($p->type, $t));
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
            if (strlen(Canonical::encode($p)) > Hub\Publications::BYTES) {
                throw new Fail(413, 'too_large');
            }
            $others = array_values(array_filter($this->published()->all(), static fn ($x) => ($x->id !== $p->id || $x->from < $p->from) && ($x->until ?? PHP_INT_MAX) > $t));
            if (count($others) + 1 > Hub\Publications::KEPT || strlen(Canonical::encode([...$others, $p])) > Hub\Publications::TOTAL) {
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
            if (!$p || !$this->published()->withdraw($id, Hub\Publications::soonest($p->type, $this->now()))) {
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
}
