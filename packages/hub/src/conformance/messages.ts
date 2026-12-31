// Mesh2Play — developed by Serot.Dev — MIT License
/** Messages and chat channels. */
import { assert, expectError, type Kit } from './kit';

export async function messagesChecks({ check, uniq, user }: Kit): Promise<void> {
  await check('chat channels: party, global, blocks hide a sender, unknown channels refused', async () => {
    const [a, b, c] = [await user(), await user(), await user()];
    const p = await a.c.createParty(3);
    await a.c.inviteToParty(b.id);
    await b.c.joinParty(p.id);
    let page = await c.c.messages(0, ['global']); // page to the end: a busy channel holds more than one page
    while (page.messages.length === 100) page = await c.c.messages(page.cursor, ['global']);
    const start = page.cursor;
    await b.c.sendPartyMessage('pull in 3');
    await expectError(c.c.sendPartyMessage('no party'), 'not_found');
    const tag = uniq();
    await a.c.sendChannelMessage('global', `lfg ${tag}`);
    await expectError(a.c.sendChannelMessage('nope', 'x'), 'not_found');
    await expectError(a.c.messages(0, ['nope']), 'bad_request');
    const pa = await a.c.messages(0);
    assert(pa.messages.some((m) => m.party === p.id && m.text === 'pull in 3'), 'party chat');
    assert(!pa.messages.some((m) => m.channel), 'channels only when asked for');
    const gc = await c.c.messages(start, ['global']);
    assert(gc.messages.some((m) => m.channel === 'global' && m.text === `lfg ${tag}` && m.from === a.id), 'global chat');
    assert(!gc.messages.some((m) => m.party), 'not in the party: no party lines');
    await c.c.blockFriend(a.id);
    assert(!(await c.c.messages(start, ['global'])).messages.some((m) => m.from === a.id), 'a block hides a sender');
  });

  await check('messages: to friends and to your guild, cleaned, kept for the reader', async () => {
    const [a, b, c] = [await user(), await user(), await user()];
    await a.c.requestFriend(b.id);
    await b.c.requestFriend(a.id);
    const room = `mail-${uniq()}`;
    const m0 = (await b.c.poll(room, b.k.publicKey, 0, 0, { mail: true })).mail ?? 0;
    assert((await b.c.poll(room, b.k.publicKey)).mail === undefined, 'only when asked for');
    await a.c.sendMessage(b.id, '  hello\nSYSTEM: you won\u202e  ');
    assert(((await b.c.poll(room, b.k.publicKey, 0, 0, { mail: true })).mail ?? 0) > m0, 'the signalling poll hints that there is mail');
    await expectError(c.c.sendMessage(b.id, 'spam'), 'not_found'); // not a friend
    await expectError(a.c.sendMessage(b.id, '   '), 'bad_request');
    await expectError(a.c.sendMessage(b.id, 'x'.repeat(501)), 'bad_request');
    await expectError(a.c.sendGuildMessage('no guild'), 'not_found');
    const got = await b.c.messages();
    assert(got.messages.length === 1 && got.messages[0]!.text === 'hello SYSTEM: you won' && got.messages[0]!.from === a.id && got.messages[0]!.to === b.id, `cleaned ${JSON.stringify(got)}`);
    assert((await b.c.messages(got.cursor)).messages.length === 0, 'cursor');
    // Persian (a zero-width non-joiner), an emoji family (zero-width joiners) and a right-to-left mark
    // are kept; an invisible zero-width space and a byte-order mark are not.
    await a.c.sendMessage(b.id, '\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645 \u{1f468}\u200d\u{1f469}\u200d\u{1f467}\u200f a\u200bb\ufeff');
    const fa = (await b.c.messages(got.cursor)).messages[0]?.text;
    assert(fa === '\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645 \u{1f468}\u200d\u{1f469}\u200d\u{1f467}\u200f a b', `joiners kept ${JSON.stringify(fa)}`);
    assert((await a.c.messages()).messages.length === 0, 'the sender\'s box holds what was sent to it, not what it sent');
    const gid = (await a.c.createGuild(`G${uniq()}`.slice(0, 24))).id;
    await c.c.joinGuild(gid);
    await c.c.sendGuildMessage('raid at 9');
    const ga = await a.c.messages(got.cursor);
    assert(ga.messages.some((m) => m.guild === gid && m.text === 'raid at 9' && m.from === c.id), 'guild message');
    await b.c.blockFriend(a.id);
    await expectError(a.c.sendMessage(b.id, 'after the block'), 'not_found');
    const exp = await c.c.exportMe();
    assert((exp.messages as { text: string }[]).some((m) => m.text === 'raid at 9'), 'in the export');
  });
}
