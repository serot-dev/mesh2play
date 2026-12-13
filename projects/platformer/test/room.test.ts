// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import {
  BOT_CLOCK_SLACK_MS,
  MAX_PLAYERS,
  botOf,
  changeBot,
  checkBotBook,
  checkLoadout,
  drawTrack,
  fitBots,
  isBotId,
  liveBots,
  mergeBots,
  newBot,
  pickHost,
  type Bot,
  type BotEntry,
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

  it('a bot looks the same on every screen from its number alone', () => {
    expect(botOf(3, 'hard')).toEqual({ ...newBot([botOf(1, 'easy'), botOf(2, 'easy')], 'hard') });
    expect(botOf(3, 'easy')).toMatchObject({ id: 'bot-3', n: 3, level: 'easy' });
  });

  it('anyone changes the bots and every screen ends with the same ones, whatever order the changes arrive in', () => {
    // Ana adds two bots alone; Ben arrives, learns them, takes bot 1 out and raises bot 2; at the same
    // moment Ana adds a third. Every order of those changes gives the same bots.
    let ana: BotEntry[] = [];
    ana = changeBot(ana, 1, { level: 'easy', on: true }, 'ana', 1000);
    ana = changeBot(ana, 2, { level: 'normal', on: true }, 'ana', 1100);
    let ben = mergeBots([], ana);
    ben = changeBot(ben, 1, { level: 'easy', on: false }, 'ben', 2000);
    ben = changeBot(ben, 2, { level: 'hard', on: true }, 'ben', 2001);
    const third = changeBot(ana, 3, { level: 'easy', on: true }, 'ana', 2000);
    const a = mergeBots(third, ben);
    const b = mergeBots(ben, third);
    expect(a).toEqual(b);
    expect(mergeBots(a, a)).toEqual(a); // the same changes twice change nothing
    expect(liveBots(a).map((x) => `${x.id}:${x.level}`)).toEqual(['bot-2:hard', 'bot-3:easy']);
    // An "add" from before the "take out", arriving late, does not bring the bot back.
    expect(liveBots(mergeBots(a, [{ n: 1, level: 'easy', on: true, at: 1000, by: 'ana' }])).map((x) => x.id)).toEqual(['bot-2', 'bot-3']);
    // The same moment: the higher id wins, on every screen.
    const same = mergeBots([{ n: 4, level: 'easy', on: true, at: 5, by: 'a' }], [{ n: 4, level: 'hard', on: true, at: 5, by: 'b' }]);
    expect(same).toEqual(mergeBots([{ n: 4, level: 'hard', on: true, at: 5, by: 'b' }], [{ n: 4, level: 'easy', on: true, at: 5, by: 'a' }]));
    expect(same[0]!.level).toBe('hard');
    // A clock a little behind still changes a bot changed "later".
    expect(liveBots(changeBot(a, 2, { level: 'hard', on: false }, 'cai', 1500))).toHaveLength(1);
  });

  it('a person arriving in a full room takes the last bot out, the same one on every screen', () => {
    let book: BotEntry[] = [];
    for (let n = 1; n <= 3; n++) book = changeBot(book, n, { level: 'easy', on: true }, 'ana', n);
    const ana = fitBots(book, 2, 'ana', 100);
    const ben = fitBots(book, 2, 'ben', 90);
    expect(liveBots(ana).map((b) => b.id)).toEqual(['bot-1', 'bot-2']);
    expect(mergeBots(ana, ben)).toEqual(mergeBots(ben, ana));
    expect(liveBots(mergeBots(ana, ben)).map((b) => b.id)).toEqual(['bot-1', 'bot-2']);
    expect(fitBots(book, 5, 'ana', 100)).toEqual(book); // room enough: nothing changes
  });

  it("another player's bots are used only if every change is well formed; one dated far ahead is left out", () => {
    const now = 1_000_000;
    const ok: BotEntry[] = [{ n: 1, level: 'easy', on: true, at: now, by: 'p-1' }];
    expect(checkBotBook(ok, now)).toEqual(ok);
    expect(checkBotBook([], now)).toEqual([]);
    expect(checkBotBook([{ ...ok[0], at: now + BOT_CLOCK_SLACK_MS + 1 }], now)).toEqual([]);
    const bad: unknown[] = [
      null,
      'bots',
      [{ ...ok[0], level: 'impossible' }],
      [{ ...ok[0], n: 0 }],
      [{ ...ok[0], n: MAX_PLAYERS + 1 }],
      [{ ...ok[0], n: 1.5 }],
      [{ ...ok[0], on: 'yes' }],
      [{ ...ok[0], at: -1 }],
      [{ ...ok[0], by: '' }],
      [{ ...ok[0], by: 'x'.repeat(129) }],
      [ok[0], ok[0]], // the same bot twice
      Array.from({ length: MAX_PLAYERS + 1 }, (_, i) => ({ ...ok[0], n: i + 1 })),
    ];
    for (const v of bad) expect(checkBotBook(v, now), JSON.stringify(v)).toBeNull();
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
