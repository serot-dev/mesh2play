// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Short-lived, single-use connection tickets.
 *
 * WebTransport and WebRTC do not carry your session cookie. The client first
 * asks for a ticket over HTTPS (where the cookie IS sent), then presents it as
 * the first message of the fast connection. Tickets are HMAC-signed, expire
 * in seconds and can only be used once.
 *
 * @example
 * ```ts
 * const tickets = new TicketIssuer(process.env.TICKET_SECRET!);
 * app.post('/api/ticket', auth, (req, res) => res.json({ ticket: await tickets.issue(req.user.id) }));
 * // in WebTransportServerTransport: authenticate: (t) => tickets.redeem(t)
 * ```
 */
export class TicketIssuer {
  private key: Promise<CryptoKey>;
  private used = new Map<string, number>(); // nonce → expiry

  constructor(
    secret: string,
    private readonly ttlMs = 30_000,
    private readonly now: () => number = () => Date.now(),
  ) {
    if (secret.length < 32) throw new Error('TicketIssuer: secret must be at least 32 characters');
    this.key = crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
      'sign',
      'verify',
    ]);
  }

  private static b64(bytes: ArrayBuffer | Uint8Array): string {
    let s = '';
    for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  /** Issues a ticket for a subject (account or session id). */
  async issue(subject: string): Promise<string> {
    const nonce = TicketIssuer.b64(crypto.getRandomValues(new Uint8Array(12)));
    const body = `${encodeURIComponent(subject)}.${this.now() + this.ttlMs}.${nonce}`;
    const sig = await crypto.subtle.sign('HMAC', await this.key, new TextEncoder().encode(body));
    return `${body}.${TicketIssuer.b64(sig)}`;
  }

  /** Validates and consumes a ticket. Returns the subject, or `null`. */
  async redeem(ticket: unknown): Promise<string | null> {
    if (typeof ticket !== 'string' || ticket.length > 512) return null;
    const parts = ticket.split('.');
    if (parts.length !== 4) return null;
    const [subject, exp, nonce, sig] = parts as [string, string, string, string];
    const body = `${subject}.${exp}.${nonce}`;
    let ok: boolean;
    try {
      const raw = Uint8Array.from(atob(sig.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
      ok = await crypto.subtle.verify('HMAC', await this.key, raw, new TextEncoder().encode(body));
    } catch {
      return null;
    }
    const t = this.now();
    if (!ok || Number(exp) < t || this.used.has(nonce)) return null;
    this.used.set(nonce, Number(exp));
    for (const [n, e] of this.used) if (e < t) this.used.delete(n); // forget expired nonces
    return decodeURIComponent(subject);
  }
}
