// Mesh2Play — developed by Serot.Dev — MIT License
/** Saves, and characters: several per account, each with its own name and save. */
import { canonicalJson } from '@mesh2play/core';
import { z } from 'zod';
import { fail } from '../errors';
import { enc, DisplayName, randomHex } from '../text';
import type { Hub } from './hub';
import type { Character, State } from './state';

export function charactersHelpers({ characters }: State) {
  const charView = (c: Character) => ({ id: c.id, name: c.name, created: c.created });
  /** Oldest first: the order they were made in. */
  const myCharacters = (account: string) => characters.get(account) ?? [];

  return { charView, myCharacters };
}

export function charactersRoutes({ o, body, route, authed, saves, member, sweepGuests, characters, myCharacters, charView, now }: Hub): void {
  /** A save with optimistic versions: the write must name the version it read (64 KiB at most). */
  const writeSave = async (req: Request, cur: () => { version: number; data: unknown }, store: (next: { version: number; data: unknown }) => void) => {
    const { version, data } = await body(req, z.object({ version: z.number().int().min(0), data: z.unknown() }), 80 * 1024);
    if (enc.encode(canonicalJson(data ?? null)).length > 65_536) fail(413, 'too_large');
    if (cur().version !== version) fail(409, 'conflict');
    const next = { version: version + 1, data: data ?? null };
    store(next);
    return next;
  };

  route('GET', '/save', async (req) => {
    const a = await authed(req);
    return saves.get(a.id) ?? { version: 0, data: null };
  });

  route('PUT', '/save', async (req) => {
    const a = await member(req);
    return writeSave(req, () => saves.get(a.id) ?? { version: 0, data: null }, (next) => saves.set(a.id, next));
  });

  const maxCharacters = Math.min(100, Math.max(1, o.maxCharacters ?? 3));
  const CharName = DisplayName;
  /** Whether a character already has this name (any case). Expired guests let theirs go first. */
  const nameTaken = (name: string) => {
    sweepGuests();
    return [...characters.values()].some((list) => list.some((c) => c.name.toLowerCase() === name.toLowerCase()));
  };
  const myCharacter = (account: string, id: string) => characters.get(account)?.find((c) => c.id === id) ?? fail(404, 'not_found');

  route('GET', '/characters', async (req) => {
    const a = await authed(req);
    return { characters: myCharacters(a.id).map(charView), max: maxCharacters };
  });
  route('POST', '/characters', async (req) => {
    const a = await authed(req);
    const { name } = await body(req, z.object({ name: CharName }));
    const list = characters.get(a.id) ?? [];
    if (list.length >= maxCharacters) fail(409, 'limit_reached');
    if (nameTaken(name)) fail(409, 'name_taken');
    const c: Character = { id: randomHex(8), name, created: now(), save: { version: 0, data: null } };
    characters.set(a.id, [...list, c]);
    return charView(c);
  });
  route('POST', '/characters/:id/rename', async (req, _u, [id]) => {
    const a = await authed(req);
    const { name } = await body(req, z.object({ name: CharName }));
    const c = myCharacter(a.id, id!);
    if (c.name.toLowerCase() !== name.toLowerCase() && nameTaken(name)) fail(409, 'name_taken');
    c.name = name;
    return charView(c);
  });
  route('DELETE', '/characters/:id', async (req, _u, [id]) => {
    const a = await authed(req);
    myCharacter(a.id, id!);
    const rest = characters.get(a.id)!.filter((c) => c.id !== id);
    if (rest.length) characters.set(a.id, rest);
    else characters.delete(a.id);
    return { ok: true };
  });
  route('GET', '/characters/:id/save', async (req, _u, [id]) => myCharacter((await authed(req)).id, id!).save);
  route('PUT', '/characters/:id/save', async (req, _u, [id]) => {
    const a = await member(req);
    const c = myCharacter(a.id, id!);
    return writeSave(req, () => c.save, (next) => (c.save = next));
  });
}
