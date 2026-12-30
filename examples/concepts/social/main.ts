// Mesh2Play — developed by Serot.Dev — MIT License
// Friends, parties and guilds. The hub keeps them, so they are there on every device and when a
// friend is offline: requests wait to be accepted, messages wait to be read (30 days).
// - Friends: a request, accepted or declined. Only friends can message you or invite you.
// - Blocking: a blocked player sees you exactly as an unknown account, and learns nothing.
// - A party: a small group with a leader, its own chat and its own room to play in together
//   (and to queue together for a match).
// - A guild: a lasting club with a name and its own chat.
import { HubError, type FriendView, type GuildView, type MailView, type PartyView } from '@mesh2play/hub';
import { isAccount, plain, playground, type Player } from '../kit';

playground(
  async (p: Player) => {
    const hub = p.game.hub!;
    const me = p.game.account!.id;
    const WHY: Record<string, [string, string]> = {
      not_found: ['No player with that code, or not reachable (they may have blocked you).', 'No hay ningún jugador con ese código, o no se puede contactar (puede que te haya bloqueado).'],
      limit_reached: ['A limit was reached (friends, requests or members).', 'Se ha llegado a un límite (amigos, solicitudes o miembros).'],
      forbidden: ['Only the leader can do that.', 'Solo el líder puede hacer eso.'],
      conflict: ['That name is taken, or you are already in.', 'Ese nombre ya existe, o ya estás dentro.'],
      bad_request: ['That is not valid.', 'Eso no es válido.'],
      rate_limited: ['Too many messages: wait a moment.', 'Demasiados mensajes: espera un momento.'],
    };
    const tell = (e: unknown) => p.log(`❌ ${e instanceof HubError ? p.t(...(WHY[e.code] ?? [e.code, e.code])) : String(e)}`);
    const act = (fn: () => Promise<unknown>) => async () => {
      try {
        await fn();
      } catch (e) {
        tell(e);
      }
      await refresh();
    };

    p.view.innerHTML = `
      <div style="font-size:13px;opacity:.8">${p.t('My friend code', 'Mi código de amigo')}: <code>${me.slice(0, 8)}…</code></div>
      <h4 style="margin:8px 0 4px">${p.t('Players here', 'Jugadores aquí')}</h4>
      <div class="nearby" style="line-height:1.9"></div>
      <h4 style="margin:8px 0 4px">${p.t('Friends', 'Amigos')}</h4>
      <div class="friends" style="line-height:1.9"></div>
      <h4 style="margin:8px 0 4px">${p.t('Party', 'Grupo')}</h4>
      <div class="party" style="line-height:1.9"></div>
      <h4 style="margin:8px 0 4px">${p.t('Guild', 'Gremio')}</h4>
      <div class="guild" style="line-height:1.9"></div>
      <h4 style="margin:8px 0 4px">${p.t('Messages', 'Mensajes')}</h4>
      <div class="mail" style="padding:6px 8px;background:#0b0e14;border-radius:6px;min-height:44px;max-height:120px;overflow:auto;font-size:13px"></div>
      <div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap">
        <select class="channel"></select>
        <input class="text" maxlength="200" placeholder="${p.t('message', 'mensaje')}" style="flex:1;min-width:100px" />
        <button class="send">${p.t('Send', 'Enviar')}</button>
      </div>`;
    const $ = <T extends HTMLElement>(c: string) => p.view.querySelector(`.${c}`) as T;

    // Players met in this room (in a game: in the world, a match, a leaderboard) say who they are.
    const links = await p.join();
    const nameOf = new Map<string, string>([[me, p.name]]);
    const introduce = (peer: string) => links.send(peer, { t: 'account', id: me, name: p.name });
    links.onStatus((peer, s) => s === 'open' && introduce(peer));
    for (const peer of links.open) introduce(peer);
    links.onMessage((_from, raw) => {
      const m = raw as { t?: string; id?: unknown; name?: unknown };
      if (m?.t === 'account' && isAccount(m.id) && typeof m.name === 'string') nameOf.set(m.id, plain(m.name));
    });
    const who = (account: string) => nameOf.get(account) ?? `${account.slice(0, 6)}…`;

    let friends: FriendView[] = [];
    let party: PartyView | null = null;
    let guild: GuildView | null = null;
    let cursor = 0;
    const mail: MailView[] = [];
    const btn = (data: string, label: string) => `<button data-${data}>${label}</button>`;

    /** Reads friends, party, guild and new messages from the hub, and draws them. */
    const refresh = async () => {
      const [f, pr, m] = await Promise.all([hub.friends(), hub.party(), hub.messages(cursor)]);
      friends = f.friends;
      party = pr.party;
      if (guild) guild = await hub.guild(guild.id).catch(() => null);
      mail.push(...m.messages);
      cursor = m.cursor;
      const status = new Map(friends.map((x) => [x.account, x.status]));

      $('nearby').innerHTML =
        [...nameOf]
          .filter(([id]) => id !== me)
          .map(([id, n]) => {
            const s = status.get(id);
            const add = s === undefined ? btn(`add="${id}"`, p.t('Add friend', 'Añadir amigo')) : '';
            const block = s === 'blocked' ? `🚫 ${p.t('blocked', 'bloqueado')} ${btn(`unblock="${id}"`, p.t('Unblock', 'Desbloquear'))}` : btn(`block="${id}"`, p.t('Block', 'Bloquear'));
            return `${n} ${add} ${block}`;
          })
          .join('<br>') || p.t('Nobody yet.', 'Nadie todavía.');

      $('friends').innerHTML =
        friends
          .filter((x) => x.status !== 'blocked')
          .map((x) => {
            const n = who(x.account);
            if (x.status === 'pending_in') return `${n} ${p.t('wants to be your friend', 'quiere ser tu amigo')} ${btn(`accept="${x.account}"`, p.t('Accept', 'Aceptar'))} ${btn(`decline="${x.account}"`, p.t('Decline', 'Rechazar'))}`;
            if (x.status === 'pending_out') return `${n}: ${p.t('request sent', 'solicitud enviada')}`;
            const invite = party && party.leader === me && !party.members.includes(x.account) ? btn(`pinvite="${x.account}"`, p.t('Invite to party', 'Invitar al grupo')) : '';
            return `👥 ${n} ${invite}`;
          })
          .join('<br>') || p.t('No friends yet.', 'Aún sin amigos.');

      $('party').innerHTML = party
        ? `${p.t('Members', 'Miembros')}: ${party.members.map((a) => (a === party!.leader ? `👑 ${who(a)}` : who(a))).join(', ')} · ${p.t('its room', 'su sala')}: <code>${party.room.slice(0, 14)}…</code> ${btn('pleave', p.t('Leave', 'Salir'))}`
        : `${btn('pcreate', p.t('Create a party', 'Crear un grupo'))} ` +
          pr.invites.map((i) => `${who(i.from)} ${p.t('invites you', 'te invita')} ${btn(`pjoin="${i.party}"`, p.t('Join', 'Unirme'))}`).join(' ');

      $('guild').innerHTML = guild
        ? `🏰 <b>${plain(guild.name, 40)}</b> · ${guild.members.map(who).join(', ')} ${btn('ginvite', p.t('Invite my friends', 'Invitar a mis amigos'))} ${btn('gleave', p.t('Leave', 'Salir'))}`
        : `<input class="gname" maxlength="24" value="${p.t(`${p.name} Clan`, `Clan de ${p.name}`)}" style="width:120px" /> ${btn('gcreate', p.t('Found a guild', 'Fundar un gremio'))}`;

      $('mail').innerHTML = mail
        .slice(-30)
        .map((x) => {
          const where = x.guild ? `🏰 ${p.t('guild', 'gremio')}` : x.party ? `👥 ${p.t('party', 'grupo')}` : `✉ ${p.t('private', 'privado')}`;
          // A guild invitation is a private message carrying the guild's id: offer to join it.
          const inv = /guild:([\w-]{8,64})/.exec(x.text);
          const join = inv && !guild ? ` ${btn(`gjoin="${inv[1]}"`, p.t('Join', 'Unirme'))}` : '';
          const text = x.text.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]!);
          return `<div>[${where}] <b>${who(x.from)}</b>: ${text}${join}</div>`;
        })
        .join('');
      const ch = $<HTMLSelectElement>('channel');
      const keep = ch.value;
      ch.innerHTML = [
        ...friends.filter((x) => x.status === 'friends').map((x) => `<option value="to:${x.account}">✉ ${who(x.account)}</option>`),
        ...(party ? [`<option value="party">👥 ${p.t('party', 'grupo')}</option>`] : []),
        ...(guild ? [`<option value="guild">🏰 ${p.t('guild', 'gremio')}</option>`] : []),
      ].join('');
      if ([...ch.options].some((o) => o.value === keep)) ch.value = keep;
    };

    p.view.onclick = (e) => {
      const d = (e.target as HTMLElement).closest('button')?.dataset;
      if (!d) return;
      if (d.add) void act(async () => {
        await hub.requestFriend(d.add!);
        p.log(`📨 ${p.t('Friend request sent to', 'Solicitud de amistad enviada a')} ${who(d.add!)}.`);
      })();
      if (d.accept) void act(async () => {
        await hub.requestFriend(d.accept!); // asking back accepts
        p.log(`👥 ${p.t('You are now friends with', 'Ahora eres amigo de')} ${who(d.accept!)}.`);
      })();
      if (d.decline) void act(() => hub.removeFriend(d.decline!));
      if (d.block) void act(async () => {
        await hub.blockFriend(d.block!);
        p.log(`🚫 ${who(d.block!)} ${p.t('blocked: they can no longer reach you, and are not told.', 'bloqueado: ya no puede contactarte, y no se le avisa.')}`);
      })();
      if (d.unblock) void act(() => hub.removeFriend(d.unblock!));
      if (d.pcreate !== undefined) void act(async () => {
        await hub.createParty(4);
        p.log(`👥 ${p.t('Party created: invite your friends.', 'Grupo creado: invita a tus amigos.')}`);
      })();
      if (d.pinvite) void act(async () => {
        await hub.inviteToParty(d.pinvite!);
        p.log(`📨 ${p.t('Party invitation sent to', 'Invitación al grupo enviada a')} ${who(d.pinvite!)}.`);
      })();
      if (d.pjoin) void act(async () => {
        await hub.joinParty(d.pjoin!);
        p.log(`👥 ${p.t('Joined the party.', 'Te has unido al grupo.')}`);
      })();
      if (d.pleave !== undefined) void act(() => hub.leaveParty());
      if (d.gcreate !== undefined) void act(async () => {
        guild = await hub.createGuild($<HTMLInputElement>('gname').value.trim());
        p.log(`🏰 ${p.t('Guild founded', 'Gremio fundado')}: ${guild.name}.`);
      })();
      if (d.ginvite !== undefined) void act(async () => {
        const mates = friends.filter((x) => x.status === 'friends' && !guild!.members.includes(x.account));
        for (const f of mates) await hub.sendMessage(f.account, `🏰 ${p.t('Join my guild', 'Únete a mi gremio')} ${guild!.name} (guild:${guild!.id})`);
        p.log(`📨 ${p.t('Guild invitation sent to', 'Invitación al gremio enviada a')} ${mates.length} ${p.t('friends.', 'amigos.')}`);
      })();
      if (d.gjoin) void act(async () => {
        guild = await hub.joinGuild(d.gjoin!);
        p.log(`🏰 ${p.t('Joined the guild', 'Te has unido al gremio')} ${guild.name}.`);
      })();
      if (d.gleave !== undefined) void act(async () => {
        await hub.leaveGuild(guild!.id);
        guild = null;
      })();
    };
    $('send').onclick = act(async () => {
      const text = $<HTMLInputElement>('text').value.trim(), ch = $<HTMLSelectElement>('channel').value;
      if (!text || !ch) return;
      if (ch === 'party') await hub.sendPartyMessage(text);
      else if (ch === 'guild') await hub.sendGuildMessage(text);
      else await hub.sendMessage(ch.slice(3), text);
      $<HTMLInputElement>('text').value = '';
    });

    await refresh();
    setInterval(() => void refresh().catch(() => {}), 1000); // requests, invitations and messages from others
  },
  { players: 3 },
);
