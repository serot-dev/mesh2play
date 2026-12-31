// Mesh2Play — developed by Serot.Dev — MIT License
/** Publications: news, events, settings and notices, in one signed document. */
import { canonicalJson } from '@mesh2play/core';
import { signValue } from '@mesh2play/proof';
import { z } from 'zod';
import { fail } from '../errors';
import { PUBLICATION_RULES, isFor, soonest } from '../publications';
import { optionalText, enc } from '../text';
import type { Publications, Publication, Grant } from '../types';
import type { Hub } from './hub';

export function publicationsRoutes({ route, qInt, hubSeed, now, status, publications, member, body, claims, economy, authed, staff, log, wakeSome }: Hub): void {
  const PublicationId = z.string().regex(PUBLICATION_RULES.id);
  /** At most `max` characters, as PHP counts them (an emoji is one). */
  const upTo = (max: number, min = 0) => z.string().refine((s) => s.length >= min && s.length <= max * 2 && [...s].length <= max);
  /** A text for players, in one language or several, cleaned as chat is (a body keeps its lines); left out if empty. */
  const PublicationText = (max: number, lines = false) => {
    const clean = (t: string, ctx: { addIssue(i: { code: 'custom'; message: string }): void }) => {
      const out = (lines ? t.replace(/\r\n?/g, '\n').split('\n') : [t]).map((l) => optionalText(l, max));
      const all = out.join('\n').replace(/^\n+|\n+$/g, '');
      if (out.includes(null) || [...all].length > max) ctx.addIssue({ code: 'custom', message: 'too_long' });
      return all;
    };
    const Text = upTo(max * 4).transform(clean);
    return z.union([Text, z.record(z.string().regex(/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}$/), Text).refine((r) => Object.keys(r).length <= PUBLICATION_RULES.languages && Object.values(r).every(Boolean))])
      .transform((t) => (typeof t === 'string' ? t : Object.keys(t).length ? t : ''));
  };
  const Some = z.array(upTo(64, 1)).min(1).max(50);
  const NewPublicationBody = z.object({
    id: PublicationId, type: z.enum(PUBLICATION_RULES.types),
    from: z.number().int().safe().min(0).optional(), until: z.number().int().safe().min(0).optional(),
    audience: z.object({
      languages: Some.optional(), devices: z.array(z.enum(['phone', 'tablet', 'computer'])).min(1).max(3).optional(), versions: Some.optional(),
      roles: Some.optional(), worlds: Some.optional(), tags: Some.optional(), percent: z.number().min(0).max(100).optional(),
    }).strict().optional(),
    title: PublicationText(PUBLICATION_RULES.title).optional(), body: PublicationText(PUBLICATION_RULES.body, true).optional(),
    content: z.record(z.string(), z.unknown()).optional(), gift: z.record(z.string(), z.unknown()).optional(),
  }).strict();

  // As the ban list: players pass it on. Made again when something is published, when something
  // that waited comes into it, and now and then, so what ended leaves it.
  let published: (Publications & { since: number }) | null = null;
  route('GET', '/publications', async (_req, url) => {
    const have = qInt(url, 'have', 0), seed = await hubSeed, t = now(), was = published;
    if (!was || was.at < status.published || t >= (was.next ?? Infinity) || t - was.at >= PUBLICATION_RULES.behindMs) {
      const doc = publications.document(t), at = Math.max(t, status.published, (was?.at ?? 0) + 1);
      const same = was !== null && canonicalJson(was.list) === canonicalJson(doc.list);
      published = { at, ...doc, sig: signValue(seed, { t: 'm2p.published', at, ...doc }), since: same ? was.since : at };
    }
    const { since, list, ...rest } = published!;
    return have >= since && have <= rest.at ? rest : { ...rest, list };
  });

  /** The gift of a publication, once per account: `given` false if it had it already. */
  route('POST', '/publications/claim', async (req) => {
    const a = await member(req);
    const { id } = await body(req, z.object({ id: PublicationId }));
    const p = publications.now(id, now());
    if (!p?.gift) fail(404, 'not_found');
    // What the hub can check; the rest (language, device, version, world, tags) is the player's word.
    const { roles, percent } = p!.audience ?? {};
    if (!isFor({ id, audience: { ...(roles ? { roles } : {}), ...(percent !== undefined ? { percent } : {}) } }, { account: a.id, roles: a.roles ?? [] })) fail(403, 'forbidden');
    const had = claims.get(id) ?? new Set<string>();
    if (had.has(a.id)) return { id, given: false };
    economy.give(a.id, p!.gift, 'gift');
    claims.set(id, had.add(a.id));
    return { id, given: true };
  });
  route('GET', '/publications/claimed', async (req) => {
    const a = await authed(req);
    return { ids: [...claims].filter(([, had]) => had.has(a.id)).map(([id]) => id).sort() };
  });

  /** What was published: what goes on, what waits, and the last that ended; with how many claimed each gift. */
  route('GET', '/admin/publications', async (req) => {
    await staff(req, 'announce', 'config');
    return { publications: publications.list.map((p) => ({ ...p, ...(p.gift ? { claimed: claims.get(p.id)?.size ?? 0 } : {}) })) };
  });
  route('POST', '/admin/publications', async (req) => {
    const b = await body(req, NewPublicationBody);
    const who = await staff(req, b.type === 'config' ? 'config' : 'announce');
    if (b.gift !== undefined && !who.all) await staff(req, 'grant');
    const t = now(), from = Math.max(b.from ?? 0, soonest(b.type, t)), last = publications.last(b.id);
    if (last && last.type !== b.type) fail(409, 'conflict');
    if ((b.until !== undefined && b.until <= from) || (b.type === 'event' && b.until === undefined)) fail(400, 'bad_request');
    if ((b.type === 'news' || b.type === 'notice') && !b.title && !b.body) fail(400, 'bad_request');
    if (b.type === 'config' ? !b.content || b.gift !== undefined : b.gift !== undefined && !economy.mayGive(b.gift)) fail(400, 'bad_request');
    const p: Publication = {
      id: b.id, type: b.type, version: (last?.version ?? 0) + 1, from, ...(b.until !== undefined ? { until: b.until } : {}),
      ...(b.audience && Object.keys(b.audience).length ? { audience: b.audience } : {}),
      ...(b.title ? { title: b.title } : {}), ...(b.body ? { body: b.body } : {}), ...(b.content ? { content: b.content } : {}), ...(b.gift ? { gift: b.gift as Grant } : {}),
    };
    const size = (x: unknown) => enc.encode(canonicalJson(x)).length;
    if (size(p) > PUBLICATION_RULES.bytes) fail(413, 'too_large');
    const others = publications.list.filter((x) => (x.id !== p.id || x.from < from) && (x.until ?? Infinity) > t);
    if (others.length + 1 > PUBLICATION_RULES.kept || size([...others, p]) > PUBLICATION_RULES.total) fail(409, 'limit_reached');
    publications.publish(p);
    changedPublications(who, 'publish', `${p.id} ${p.version}`, p);
    return p;
  });
  /** Ends it: at once, or a minute later for an event or a setting (every screen at the same tick). */
  route('DELETE', '/admin/publications/:key', async (req, _u, [id]) => {
    const p = publications.last(id!);
    const who = await staff(req, p?.type === 'config' ? 'config' : 'announce');
    if (!p || !publications.withdraw(id!, soonest(p.type, now()))) fail(404, 'not_found');
    changedPublications(who, 'withdraw', id!);
    return { id };
  });
  const changedPublications = (who: { actor: string }, what: string, id: string, detail: unknown = '') => {
    // (After any document made this same millisecond: the next one asked for is made again.)
    status.published = Math.max(now(), (published?.at ?? 0) + 1);
    status.rev++;
    for (const k of claims.keys()) if (!publications.last(k)) claims.delete(k);
    log(who, what, id, detail);
    wakeSome();
  };
}
