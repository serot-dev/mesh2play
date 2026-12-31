// Mesh2Play — developed by Serot.Dev — MIT License
/** Saves, names and characters. */
import { assert, expectError, type Kit } from './kit';

export async function charactersChecks({ check, uniq, user }: Kit): Promise<void> {
  await check('saves: optimistic concurrency', async () => {
    const { c } = await user();
    assert((await c.load()).version === 0, 'empty save');
    const s = await c.save(0, { level: 3, gold: 10 });
    assert(s.version === 1, 'version bump');
    await expectError(c.save(0, { level: 99 }), 'conflict');
    const l = await c.load();
    assert(l.version === 1 && (l.data as { level: number }).level === 3, 'loaded data');
  });

  await check('names: scripts that need combining marks, no look-alike accents, no stacked marks', async () => {
    const tag = uniq().replace(/\D/g, '').slice(-6);
    // Hindi, Bengali, Tamil and Arabic names need combining marks (they were all refused).
    for (const n of ['निखिल', 'ঋত্বিক', 'தமிழ்', 'محمّد']) {
      const { c } = await user();
      assert((await c.createCharacter(`${n}${tag}`)).name === `${n}${tag}`, `${n} accepted`);
    }
    const { c } = await user();
    // "José" with a separate accent would be a second "José" that looks the same: refused as sent raw…
    await expectError(c.call('POST', '/characters', { name: `Jose\u0301${tag}` }), 'bad_request');
    // …and HubClient sends the usual (NFC) form, so the player typing it that way gets it.
    assert((await c.createCharacter(`Jose\u0301${tag}`)).name === `Jos\u00e9${tag}`, 'NFC from the client');
    await expectError(c.call('POST', '/characters', { name: `न\u093f\u093f\u093f\u093f${tag}` }), 'bad_request'); // 4 marks on one letter
    await expectError(c.call('POST', '/characters', { name: `\u0301ab${tag}` }), 'bad_request'); // a mark on nothing
  });

  await check('characters: cap, unique names, a save each, private, erased with the account', async () => {
    const { c } = await user();
    const other = await user();
    const { characters: none, max } = await c.characters();
    assert(none.length === 0 && max >= 1, 'starts empty, with a cap');
    const tag = uniq().slice(-8);
    // Latin with Cyrillic (or Greek) in one name could pass for another player: refused; one script, or with CJK, is fine.
    await expectError(c.createCharacter(`\u0410dmin${tag.slice(0, 4)}`), 'bad_request');
    await expectError(other.c.createGuild(`G\u03bfld${tag.slice(0, 4)}`), 'bad_request');
    const made = [];
    for (let i = 0; i < max; i++) made.push(await c.createCharacter(`Hero${tag}${i}`));
    await expectError(c.createCharacter(`Extra${tag}`), 'limit_reached');
    await expectError(other.c.createCharacter(`HERO${tag}0`), 'name_taken'); // any case, any account
    await expectError(c.createCharacter('  a'), 'bad_request');
    const first = made[0]!;
    assert((await c.characters()).characters.map((x) => x.id).join() === made.map((x) => x.id).join(), 'oldest first');
    assert((await c.renameCharacter(first.id, `hero${tag}0`)).name === `hero${tag}0`, 'a change of case is a rename');
    // Each character has its own save, apart from the account's.
    await c.save(0, { account: true });
    const s = await c.saveCharacter(first.id, 0, { level: 7 });
    assert(s.version === 1, 'character save version');
    await expectError(c.saveCharacter(first.id, 0, { level: 8 }), 'conflict');
    assert(((await c.loadCharacter(first.id)).data as { level: number }).level === 7, 'character data');
    if (made[1]) assert((await c.loadCharacter(made[1].id)).version === 0, 'another character starts empty');
    assert(((await c.load()).data as { account: boolean }).account === true, 'account save untouched');
    await expectError(other.c.loadCharacter(first.id), 'not_found');
    await expectError(other.c.saveCharacter(first.id, 1, {}), 'not_found');
    await expectError(other.c.deleteCharacter(first.id), 'not_found');
    const exp = await c.call<{ characters: { id: string; save: { version: number } }[] }>('GET', '/me/export');
    assert(exp.characters.length === max && exp.characters[0]!.save.version === 1, 'in the data export');
    await c.deleteCharacter(first.id);
    await expectError(c.loadCharacter(first.id), 'not_found');
    assert((await other.c.createCharacter(`Hero${tag}0`)).name === `Hero${tag}0`, 'a deleted name is free again');
    await c.call('DELETE', '/me', { confirm: 'DELETE', password: 'a-good-password' });
    if (made[1]) assert((await other.c.renameCharacter((await other.c.characters()).characters[0]!.id, `Hero${tag}1`)).name === `Hero${tag}1`, 'names of an erased account are free');
  });
}
