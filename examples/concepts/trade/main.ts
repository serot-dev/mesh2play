// Mesh2Play — developed by Serot.Dev — MIT License
// Trading between players, three ways, all kept by the hub so nobody can cheat:
// - A direct trade: what you offer is held in escrow until the other player accepts, you cancel,
//   or the offer expires; then everything changes hands at once, or comes back.
// - A fixed-price market: an item listed is locked; of two buyers at the same moment, one gets it.
// - An auction: bids hold the bidder's gold until someone bids more; the highest bid wins.
//
// Gold and items exist only through final receipts, signed by judges (the Proof-of-Play example).
// So the starting purse is one too: each player asks the other two to sign a `grant` receipt for
// it; they sign only the purse the rules give, and only once (its checkpoint is `starter:<account>`).
import { HubError, type ItemView, type ListingView, type TradeView } from '@mesh2play/hub';
import { signReceipt, type Receipt, type ReceiptSignature } from '@mesh2play/proof';
import { isAccount, plain, playground, type Player } from '../kit';

/** The rules: every new player starts with 100 gold and the items of its class. */
const START: Record<string, string[]> = { Ana: ['weapon.sword', 'armor.shield'], Ben: ['ring.gold'], Cai: ['weapon.bow'] };
const purseFor = (name: string) => ({ add: { gold: 100 }, items: (START[name] ?? []).map((kind) => ({ kind })) });
const ICON: Record<string, string> = { 'weapon.sword': '⚔️', 'armor.shield': '🛡️', 'ring.gold': '💍', 'weapon.bow': '🏹' };
const AUCTION_MS = 20_000;

playground(
  async (p: Player) => {
    /** What each refusal from the hub means, for a player. */
    const WHY: Record<string, [string, string]> = {
      item_locked: ['That item is held in an open trade or sale.', 'Ese objeto está retenido en un intercambio o venta abiertos.'],
      insufficient: ['Not enough gold.', 'No hay oro suficiente.'],
      conflict: ['Not allowed: it is your own sale.', 'No permitido: es tu propia venta.'],
      sold_out: ['Already sold to someone else.', 'Ya se vendió a otra persona.'],
      too_low: ['The bid is too low.', 'La puja es demasiado baja.'],
      expired: ['Too late: it has ended.', 'Demasiado tarde: ya ha terminado.'],
      not_found: ['It no longer exists.', 'Ya no existe.'],
      forbidden: ['Not allowed.', 'No permitido.'],
      bad_request: ['That request is not valid.', 'Esa petición no es válida.'],
    };
    const tell = (e: unknown) =>
      p.log(`❌ ${e instanceof HubError ? p.t(...(WHY[e.code] ?? [e.code, e.code])) : String(e)}`);
    const hub = p.game.hub!;
    const me = p.game.account!.id;

    p.view.innerHTML = `
      <div class="wallet" style="padding:8px;background:#0b0e14;border-radius:6px;font-size:17px;min-height:26px"></div>
      <h4 style="margin:10px 0 4px">${p.t('Direct trade', 'Intercambio directo')}</h4>
      <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center">
        ${p.t('Give', 'Dar')} <select class="give"></select>
        ${p.t('to', 'a')} <select class="to"></select>
        ${p.t('for', 'por')} <input class="want" type="number" min="0" value="30" style="width:60px" /> 🪙
        <button class="offer">${p.t('Offer', 'Ofrecer')}</button>
      </div>
      <div class="trades" style="margin-top:6px;line-height:1.9"></div>
      <h4 style="margin:10px 0 4px">${p.t('Market', 'Mercado')}</h4>
      <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center">
        ${p.t('Sell', 'Vender')} <select class="sellItem"></select>
        ${p.t('for', 'por')} <input class="price" type="number" min="1" value="40" style="width:60px" /> 🪙
        <label><input class="auction" type="checkbox" /> ${p.t('auction (20 s)', 'subasta (20 s)')}</label>
        <button class="sell">${p.t('List', 'Poner a la venta')}</button>
      </div>
      <div class="market" style="margin-top:6px;line-height:1.9"></div>
      <details style="margin-top:8px"><summary>${p.t('Cheats (the hub refuses them)', 'Trampas (el hub las rechaza)')}</summary>
        <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px">
          <button class="c-locked">${p.t('Sell an item held in a trade', 'Vender un objeto retenido en un intercambio')}</button>
          <button class="c-rich">${p.t('Bid 9,999 gold', 'Pujar 9.999 de oro')}</button>
          <button class="c-own">${p.t('Buy my own listing', 'Comprar mi propia venta')}</button>
          <button class="c-purse">${p.t('Ask for a second starting purse', 'Pedir una segunda bolsa inicial')}</button>
        </div>
      </details>`;
    const $ = <T extends HTMLElement>(c: string) => p.view.querySelector(`.${c}`) as T;

    // Players tell each other their account id (trades are addressed to accounts, receipts too).
    const links = await p.join();
    const key = await p.game.deviceKey(); // signs as a judge
    const nameOf = new Map<string, string>([[me, p.name]]);
    const accountOf = new Map<string, string>(); // device key → account
    const introduce = (peer: string) => links.send(peer, { t: 'account', id: me, name: p.name });
    links.onStatus((peer, s) => s === 'open' && introduce(peer));
    for (const peer of links.open) introduce(peer);
    let sigs: ReceiptSignature[] = [];
    links.onMessage((from, raw) => {
      const m = raw as { t?: string; id?: unknown; name?: unknown; receipt?: Receipt; sig?: ReceiptSignature | null };
      if (m?.t === 'account' && isAccount(m.id) && typeof m.name === 'string') {
        nameOf.set(m.id, plain(m.name));
        accountOf.set(from, m.id);
      }
      if (m?.t === 'purse' && m.receipt) {
        // Judge a starting purse: the asker's own account, exactly what the rules give, only once.
        const r = m.receipt, account = accountOf.get(from);
        const fair = !!account && r.kind === 'grant' && r.player === account && r.checkpoint === `starter:${account}` && r.value === 0
          && JSON.stringify(r.data) === JSON.stringify(purseFor(nameOf.get(account) ?? ''));
        links.send(from, { t: 'purse-sig', sig: fair ? signReceipt(key.secretKey, p.me, r) : null });
        p.log(fair
          ? `✔ ${p.t('Signed the starting purse of', 'Firmada la bolsa inicial de')} ${who(account!)}.`
          : `✖ ${p.t('Refused to sign a purse for', 'Me niego a firmar una bolsa para')} ${who(account ?? '')}: ${p.t('not what the rules give, or not the first.', 'no es lo que dan las reglas, o no es la primera.')}`);
      }
      if (m?.t === 'purse-sig' && m.sig && m.sig.node === from) sigs.push(m.sig);
    });

    /** Asks the other two players to sign a purse receipt, then sends it to the hub. */
    const askPurse = async (checkpoint: string) => {
      const judges = links.open.filter((id) => accountOf.has(id));
      const receipt: Receipt = { kind: 'grant', player: me, data: purseFor(p.name), sector: 0, tick: 0, checkpoint, value: 0 };
      sigs = [];
      for (const j of judges) links.send(j, { t: 'purse', receipt });
      await new Promise((r) => setTimeout(r, 1500)); // the judges that answered by then
      const [res] = (await hub.submitReceipts([{ receipt, signatures: sigs, members: judges }])).results;
      const n = `${sigs.length}/${judges.length}`;
      p.log(res!.status === 'final'
        ? `💰 ${p.t('Starting purse recorded by the hub', 'Bolsa inicial registrada por el hub')} (${n} ${p.t('judges signed', 'jueces firmaron')}).`
        : `❌ ${p.t('Hub: purse rejected', 'Hub: bolsa rechazada')} (${n} ${p.t('judges signed', 'jueces firmaron')}).`);
    };
    const who = (account: string) => nameOf.get(account) ?? '?';
    const show = (i: { kind: string }) => ICON[i.kind] ?? plain(i.kind);

    let items: ItemView[] = [];
    let listings: ListingView[] = [];
    /** Reads holdings, trades and the market from the hub, and draws them. */
    const refresh = async () => {
      const [assets, { trades }, market] = await Promise.all([hub.assets(), hub.trades(), hub.market({})]);
      items = assets.items;
      listings = market.listings;
      $('wallet').innerHTML =
        `🪙 <b>${assets.balances.gold ?? 0}</b> &nbsp; ` +
        (items.map((i) => `${show(i)}${i.locked ? '🔒' : ''}`).join(' ') || '—');
      const free = items.filter((i) => !i.locked);
      for (const sel of [$<HTMLSelectElement>('give'), $<HTMLSelectElement>('sellItem')]) {
        const keep = sel.value;
        sel.innerHTML = free.map((i) => `<option value="${i.uid}">${show(i)}</option>`).join('');
        if (free.some((i) => i.uid === keep)) sel.value = keep;
      }
      const to = $<HTMLSelectElement>('to');
      const keepTo = to.value;
      to.innerHTML = [...nameOf].filter(([id]) => id !== me).map(([id, n]) => `<option value="${id}">${n}</option>`).join('');
      if (keepTo) to.value = keepTo;
      $('trades').innerHTML = trades
        .map((t: TradeView) => {
          const what = `${(t.give.items ?? []).map((uid) => show(items.find((i) => i.uid === uid) ?? { kind: '📦' })).join(' ') || '📦'} ⇄ ${t.get.currency?.gold ?? 0} 🪙`;
          const left = Math.max(0, Math.ceil((t.expires - Date.now()) / 1000));
          return t.to === me
            ? `${who(t.from)} ${p.t('offers', 'ofrece')} ${what} (${left} s) <button data-accept="${t.id}">${p.t('Accept', 'Aceptar')}</button>`
            : `${p.t('My offer to', 'Mi oferta a')} ${who(t.to)}: ${what} (${left} s) <button data-cancel="${t.id}">${p.t('Cancel', 'Cancelar')}</button>`;
        })
        .join('<br>');
      $('market').innerHTML =
        listings
          .map((l) => {
            const seller = l.seller === me ? p.t('me', 'yo') : who(l.seller);
            if (!l.auction) return `${show(l)} ${l.price.amount} 🪙 · ${seller} <button data-buy="${l.id}">${p.t('Buy', 'Comprar')}</button>`;
            const left = Math.max(0, Math.ceil((l.auction.endsAt - Date.now()) / 1000));
            const top = l.auction.bid ? `${p.t('top bid', 'puja más alta')} ${l.auction.bid}` : p.t('no bids', 'sin pujas');
            return `${show(l)} ${p.t('auction', 'subasta')} · ${seller} · ${top} · ${left} s <button data-bid="${l.id}" data-min="${l.auction.minBid}">${p.t('Bid', 'Pujar')} ${l.auction.minBid}</button>`;
          })
          .join('<br>') || p.t('Nothing for sale.', 'Nada a la venta.');
    };
    const act = (fn: () => Promise<unknown>) => async () => {
      try {
        await fn();
      } catch (e) {
        tell(e);
      }
      await refresh();
    };

    // ---- Direct trade ----
    $('offer').onclick = act(async () => {
      const uid = $<HTMLSelectElement>('give').value, to = $<HTMLSelectElement>('to').value;
      if (!uid || !to) return p.log(p.t('Pick an item and a player.', 'Elige un objeto y un jugador.'));
      const gold = Math.max(0, Math.floor(Number($<HTMLInputElement>('want').value)));
      await hub.offerTrade({ to, give: { items: [uid] }, get: { currency: { gold } }, ttlMs: 60_000 });
      p.log(`📨 ${p.t('Offer sent to', 'Oferta enviada a')} ${who(to)}. ${p.t('The item is held until it is accepted, cancelled or expires (60 s).', 'El objeto queda retenido hasta que se acepte, se cancele o caduque (60 s).')}`);
    });
    $('trades').onclick = (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (b?.dataset.accept) void act(async () => {
        await hub.acceptTrade(b.dataset.accept!);
        p.log(`🤝 ${p.t('Trade done: both sides changed hands at once.', 'Intercambio hecho: las dos partes cambiaron de manos a la vez.')}`);
      })();
      if (b?.dataset.cancel) void act(async () => {
        await hub.cancelTrade(b.dataset.cancel!);
        p.log(`↩ ${p.t('Offer cancelled: the item is back.', 'Oferta cancelada: el objeto vuelve.')}`);
      })();
    };

    // ---- Market and auctions ----
    $('sell').onclick = act(async () => {
      const uid = $<HTMLSelectElement>('sellItem').value;
      if (!uid) return p.log(p.t('Nothing free to sell.', 'Nada libre para vender.'));
      const amount = Math.max(1, Math.floor(Number($<HTMLInputElement>('price').value)));
      const auction = $<HTMLInputElement>('auction').checked ? { ms: AUCTION_MS } : undefined;
      await hub.sell(uid, { currency: 'gold', amount }, auction ? { auction } : {});
      p.log(`🏷️ ${auction ? p.t('Auction started (20 s).', 'Subasta iniciada (20 s).') : p.t('Listed for sale.', 'Puesto a la venta.')}`);
    });
    $('market').onclick = (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (b?.dataset.buy) void act(async () => {
        await hub.buyListing(b.dataset.buy!);
        p.log(`🛒 ${p.t('Bought.', 'Comprado.')}`);
      })();
      if (b?.dataset.bid) void act(async () => {
        await hub.bid(b.dataset.bid!, Number(b.dataset.min));
        p.log(`🔨 ${p.t('Bid placed: the gold is held until someone bids more.', 'Puja hecha: el oro queda retenido hasta que alguien puje más.')}`);
      })();
    };

    // ---- Cheats ----
    $('c-locked').onclick = act(async () => {
      const held = items.find((i) => i.locked?.startsWith('trade:'));
      if (!held) return p.log(p.t('First offer an item in a trade.', 'Primero ofrece un objeto en un intercambio.'));
      await hub.sell(held.uid, { currency: 'gold', amount: 1 });
    });
    $('c-rich').onclick = act(async () => {
      const a = listings.find((l) => l.auction && l.seller !== me);
      if (!a) return p.log(p.t('There is no auction by another player.', 'No hay ninguna subasta de otro jugador.'));
      await hub.bid(a.id, 9999);
    });
    $('c-own').onclick = act(async () => {
      const mine = listings.find((l) => l.seller === me && !l.auction);
      if (!mine) return p.log(p.t('First list an item at a fixed price.', 'Primero pon un objeto a precio fijo.'));
      await hub.buyListing(mine.id);
    });

    $('c-purse').onclick = act(() => askPurse(`starter:${me}:again`));

    // Once the other two are here, ask for the starting purse.
    p.status(p.t('waiting for the other players', 'esperando a los demás jugadores'));
    while (accountOf.size < 2) await new Promise((r) => setTimeout(r, 300));
    await askPurse(`starter:${me}`);
    await refresh();
    setInterval(() => void refresh().catch(() => {}), 1000); // others' offers, sales and bids
    p.status(p.t('ready to trade', 'listo para comerciar'));
  },
  // Fresh accounts may judge on this page; a real hub asks judges for standing (the default).
  { players: 3, hub: { judgeMinReputation: 0 } },
);
