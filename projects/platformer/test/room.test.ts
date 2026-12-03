import { describe, expect, it } from 'vitest';
import { checkLoadout, drawTrack } from '../src/rules/room';
import { addRace, newProfile, readProfile } from '../src/app/profile';
import { TRACKS } from '../src/tracks';

describe('the room', () => {
  it('a loadout from another player is used only if it is a known body and a free palette', () => {
    expect(checkLoadout({ body: 'tall', palette: 2 })).toEqual({ body: 'tall', palette: 2 });
    for (const bad of [
      null,
      'tall',
      { body: 'giant', palette: 0 },
      { body: 'tall', palette: 3 },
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

describe('the profile', () => {
  it('a broken or old save falls back to defaults field by field', () => {
    expect(readProfile(null)).toEqual(newProfile());
    expect(
      readProfile({
        body: 'heavy',
        palette: 9,
        races: -3,
        wins: 2,
        coins: 'x',
        best: { castle: 7000, moon: 1, jungle: -5 },
      }),
    ).toEqual({
      ...newProfile(),
      wins: 2,
      best: { castle: 7000 },
    });
  });

  it('races alone add their coins (none) but not races, wins or best times; races against others add everything', () => {
    let p = addRace(newProfile(), { track: 'castle', place: 1, players: 1, time: 7000, coins: 0 });
    expect(p).toEqual(newProfile());
    p = addRace(p, { track: 'castle', place: 1, players: 3, time: 7200, coins: 17 });
    p = addRace(p, { track: 'castle', place: 2, players: 3, time: 7100, coins: 9 });
    p = addRace(p, { track: 'castle', place: 3, players: 3, time: -1, coins: 6 });
    expect(p).toMatchObject({ races: 3, wins: 1, coins: 32, best: { castle: 7100 } });
  });
});
