// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import {
  MAX_PLAYERS,
  checkBots,
  checkLoadout,
  drawTrack,
  isBotId,
  newBot,
  pickHost,
  type Bot,
} from '../src/rules/room';
import { addRace, newProfile, readProfile } from '../src/app/profile';
import { TRACKS } from '../src/tracks';

describe('the room', () => {
  it('a loadout from another player is used only if it is a known body and one of the colours', () => {
    expect(checkLoadout({ body: 'tall', palette: 2 })).toEqual({ body: 'tall', palette: 2 });
    expect(checkLoadout({ body: 'tall', palette: 14 })).toEqual({ body: 'tall', palette: 14 }); // the gold colour
    for (const bad of [
      null,
      'tall',
      { body: 'giant', palette: 0 },
      { body: 'tall', palette: 15 },
      { body: 'tall', palette: -1 },
      { body: 'tall', palette: 1.5 },
    ])
      expect(checkLoadout(bad)).toBeNull();
  });

  it('the vote: the same circuit on every screen, more votes more likely, never an unknown circuit', () => {
    const votes = { b: 'castle', a: 'jungle', c: 'castle' };
    expect(drawTrack(votes, 'round-1')).toBe(drawTrack({ c: 'castle', a: 'jungle', b: 'castle' }, 'round-1'));
    const wins = { castle: 0, jungle: 0, athletics: 0 } as Record<string, number>;
    for (let i = 0; i < 600; i++) wins[drawTrack(votes, `round-${i}`)]!++;
    expect(wins.athletics).toBe(0);
    expect(wins.castle).toBeGreaterThan(wins.jungle! * 1.5);
    expect(wins.jungle).toBeGreaterThan(100);
    // Nobody voted (or only for circuits that do not exist): any circuit can come out.
    const any = new Set(Array.from({ length: 100 }, (_, i) => drawTrack({ a: 'moon' }, `r${i}`)));
    expect([...any].sort()).toEqual(TRACKS.map((t) => t.id).sort());
  });
});

describe('bots in the room', () => {
  it('new bots take the lowest free number and look different from one another', () => {
    let bots: Bot[] = [];
    for (let i = 0; i < 4; i++) bots = [...bots, newBot(bots, 'normal')];
    expect(bots.map((b) => b.id)).toEqual(['bot-1', 'bot-2', 'bot-3', 'bot-4']);
    expect(new Set(bots.map((b) => `${b.body}/${b.palette}`)).size).toBe(4);
    const gap = bots.filter((b) => b.id !== 'bot-2');
    expect(newBot(gap, 'hard')).toMatchObject({ id: 'bot-2', n: 2, level: 'hard' });
  });

  it("the host's bot list is used only if every bot is well formed and the list leaves room for a person", () => {
    const ok = [newBot([], 'easy')];
    expect(checkBots(ok)).toEqual(ok);
    expect(checkBots([])).toEqual([]);
    const bad: unknown[] = [
      null,
      'bots',
      [{ ...ok[0], level: 'impossible' }],
      [{ ...ok[0], id: 'p-123' }], // not a bot id: a bot could never take a person's place
      [{ ...ok[0], n: 7 }], // number and id disagree
      [{ ...ok[0], body: 'giant' }],
      [{ ...ok[0], palette: 99 }],
      [ok[0], ok[0]], // the same bot twice
      Array.from({ length: MAX_PLAYERS }, (_, i) => ({ ...ok[0], id: `bot-${i + 1}`, n: i + 1 })), // no room for a person
    ];
    for (const v of bad) expect(checkBots(v), JSON.stringify(v)).toBeNull();
  });

  it('a computer hosts before a phone or a tablet, then the lowest id', () => {
    const pcs = new Set(['c', 'd']);
    expect(pickHost(['a', 'b', 'c', 'd'], (id) => pcs.has(id))).toBe('c');
    expect(pickHost(['a', 'b'], (id) => pcs.has(id))).toBe('a'); // only phones: the lowest id
    expect(pickHost([], () => true)).toBeUndefined();
  });

  it("only bot-N ids are bots: a person's id never is", () => {
    for (const id of ['bot-1', 'bot-7', 'bot-42']) expect(isBotId(id)).toBe(true);
    for (const id of ['bot-0', 'bot-', 'bot-123', 'Bot-1', 'bot-1x', 'b0t-1', '3f2a-bot-1', 1, null])
      expect(isBotId(id)).toBe(false);
  });
});

describe('the profile', () => {
  it('a broken or old save falls back to defaults field by field', () => {
    expect(readProfile(null)).toEqual(newProfile());
    expect(
      readProfile({
        body: 'heavy',
        palette: 13, // a medal colour it has not earned: the body stays, the colour goes back to the first
        races: -3,
        wins: 2,
        coins: 'x',
        best: { castle: 7000, moon: 1, jungle: -5 },
        owned: ['heavy:4', 'heavy:4', 'heavy:1', 'giant:4', 'tall:99', 7],
        podium: { short: { castle: 2, moon: 1, jungle: 0 }, giant: { castle: 1 } },
      }),
    ).toEqual({
      ...newProfile(),
      body: 'heavy',
      wins: 2,
      best: { castle: 7000 },
      owned: ['heavy:4'],
      podium: { short: { castle: 2 } },
    });
    // A bought colour is kept as the last choice.
    expect(readProfile({ body: 'heavy', palette: 4, owned: ['heavy:4'] }).palette).toBe(4);
    expect(readProfile({ body: 'tall', palette: 4, owned: ['heavy:4'] }).palette).toBe(0);
  });

  it('races alone add their coins (none) but not races, wins or best times; races against others add everything', () => {
    let p = addRace(newProfile(), {
      track: 'castle',
      body: 'short',
      place: 1,
      players: 1,
      time: 7000,
      coins: 0,
    });
    expect(p).toEqual(newProfile());
    p = addRace(p, { track: 'castle', body: 'short', place: 1, players: 3, time: 7200, coins: 17 });
    p = addRace(p, { track: 'castle', body: 'short', place: 2, players: 3, time: 7100, coins: 9 });
    p = addRace(p, { track: 'castle', body: 'short', place: 3, players: 3, time: -1, coins: 6 });
    expect(p).toMatchObject({ races: 3, wins: 1, coins: 32, best: { castle: 7100 } });
  });
});
