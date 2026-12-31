// Mesh2Play — developed by Serot.Dev — MIT License
/** Guilds. */
import { assert, expectError, type Kit } from './kit';

export async function guildsChecks({ o, check, uniq, user }: Kit): Promise<void> {
  await check('guilds: create, join, leave, ownership', async () => {
    const a = await user(), b = await user();
    const g = await a.c.createGuild(`Guild ${uniq()}`.slice(0, 24));
    await expectError(a.c.createGuild(`Other ${uniq()}`.slice(0, 24)), 'conflict');
    await b.c.joinGuild(g.id);
    await a.c.leaveGuild(g.id);
    const after = await b.c.guild(g.id);
    assert(after.owner === b.id && after.members.length === 1, 'ownership moves on');
  });

  if (o.guildCap) await check('guilds: a full guild refuses new members (limit_reached)', async () => {
    const owner = await user();
    const g = await owner.c.createGuild(`Cap ${uniq()}`.slice(0, 24));
    for (let i = 1; i < o.guildCap!; i++) await (await user()).c.joinGuild(g.id);
    const late = await user();
    await expectError(late.c.joinGuild(g.id), 'limit_reached');
    await owner.c.leaveGuild(g.id);
    await late.c.joinGuild(g.id); // a place freed up
    assert((await late.c.guild(g.id)).members.length === o.guildCap, 'full again');
  });
}
