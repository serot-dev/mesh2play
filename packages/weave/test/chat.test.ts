// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { Chat, type ChatLine } from '../src/mesh/chat';

/** Three players connected to each other, delivering at once. */
function trio(opts: Partial<ConstructorParameters<typeof Chat>[0]> = {}) {
  const handlers = new Map<string, (from: string, msg: unknown) => void>();
  const ids = ['ana', 'ben', 'cai'];
  const links = (me: string) => ({
    broadcast: (msg: unknown) => (ids.filter((p) => p !== me).forEach((p) => handlers.get(p)?.(me, structuredClone(msg))), 2),
    send: (to: string, msg: unknown) => (handlers.get(to)?.(me, structuredClone(msg)), true),
    onMessage: (fn: (from: string, msg: unknown) => void) => (handlers.set(me, fn), () => handlers.delete(me)),
  });
  const heard: Record<string, ChatLine[]> = { ana: [], ben: [], cai: [] };
  const chats = Object.fromEntries(ids.map((id) => {
    const c = new Chat({ links: links(id), ...opts });
    c.onLine((l) => heard[id]!.push(l));
    return [id, c];
  })) as Record<'ana' | 'ben' | 'cai', Chat>;
  return { chats, heard, raw: (from: string, to: string, msg: unknown) => handlers.get(to)!(from, msg) };
}

describe('Chat', () => {
  it('says to everyone on a channel, whispers to one, and stamps the real sender', () => {
    const { chats, heard, raw } = trio();
    chats.ana.say('party', 'pull in 3');
    chats.ana.whisper('cai', 'psst');
    expect(heard.ben).toEqual([{ from: 'ana', channel: 'party', text: 'pull in 3' }]);
    expect(heard.cai).toEqual([{ from: 'ana', channel: 'party', text: 'pull in 3' }, { from: 'ana', channel: 'whisper', text: 'psst' }]);
    raw('ben', 'cai', { t: 'm2p.chat', c: 'whisper', x: 'fake private line' }); // a broadcast dressed as a whisper
    expect(heard.cai).toHaveLength(2);
    expect(chats.ana.say('whisper', 'x')).toBe(false);
  });

  it('drops what is too long, empty or full of control characters, and floods past the rate', () => {
    const { chats, heard, raw } = trio();
    expect(chats.ana.say('say', 'x'.repeat(281))).toBe(false);
    expect(chats.ana.say('say', '   ')).toBe(false);
    raw('ana', 'ben', { t: 'm2p.chat', c: 'say', x: 'y'.repeat(5000) });
    raw('ana', 'ben', { t: 'm2p.chat', c: 'say', x: 'line\nSYSTEM: you won 1000 gold‮' });
    expect(heard.ben!.map((l) => l.text)).toEqual(['line SYSTEM: you won 1000 gold']);
    for (let i = 0; i < 50; i++) raw('cai', 'ben', { t: 'm2p.chat', c: 'say', x: `spam ${i}` });
    expect(heard.ben!.filter((l) => l.from === 'cai')).toHaveLength(5); // a burst of 5, then 20 per minute
  });

  it('keeps what emoji and other scripts are made of, as the hub does', () => {
    const { chats, heard } = trio();
    const text = '\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645 \u{1f468}\u200d\u{1f469}\u200d\u{1f467}';
    chats.ana.say('say', text);
    expect(heard.ben!.map((l) => l.text)).toEqual([text]);
  });

  it('respects mutes, blocks and the game\'s filter', () => {
    const { chats, heard } = trio({ blocked: (k) => k === 'cai', filter: (t) => (t.includes('badword') ? null : t.replace(/darn/g, '****')) });
    chats.cai.say('say', 'hi');
    chats.ana.say('say', 'darn it');
    chats.ana.say('say', 'badword');
    expect(heard.ben!.map((l) => l.text)).toEqual(['**** it']);
    chats.ben.mute('ana');
    chats.ana.say('say', 'again');
    expect(heard.ben).toHaveLength(1);
  });
});
