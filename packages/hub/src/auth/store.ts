// Mesh2Play — developed by Serot.Dev — MIT License
/** User account as stored in the database. */
export interface Account {
  id: string;
  email: string | null;
  passwordHash: string | null;
  googleSub: string | null;
  /** Bumping this number invalidates every open session. */
  sessionVersion: number;
  banned: boolean;
  createdAt: number;
}

/**
 * What `AuthService` needs from your database.
 * Implement it on PostgreSQL, SQLite, D1… (an in-memory one is included to start).
 * Requirement: `email` and `googleSub` must be unique.
 */
export interface AccountStore {
  findByEmail(email: string): Promise<Account | null>;
  findByGoogleSub(sub: string): Promise<Account | null>;
  findById(id: string): Promise<Account | null>;
  /** Must return `null` if the email or googleSub already exists (unique constraint). */
  create(data: Omit<Account, 'id' | 'createdAt' | 'sessionVersion' | 'banned'>): Promise<Account | null>;
  update(id: string, patch: Partial<Omit<Account, 'id'>>): Promise<void>;
}

/** In-memory store (development and tests). */
export class MemoryAccountStore implements AccountStore {
  private rows = new Map<string, Account>();

  async findByEmail(email: string) {
    for (const a of this.rows.values()) if (a.email === email) return { ...a };
    return null;
  }
  async findByGoogleSub(sub: string) {
    for (const a of this.rows.values()) if (a.googleSub === sub) return { ...a };
    return null;
  }
  async findById(id: string) {
    const a = this.rows.get(id);
    return a ? { ...a } : null;
  }
  async create(data: Omit<Account, 'id' | 'createdAt' | 'sessionVersion' | 'banned'>) {
    for (const a of this.rows.values()) {
      if ((data.email && a.email === data.email) || (data.googleSub && a.googleSub === data.googleSub)) return null;
    }
    const acc: Account = { ...data, id: crypto.randomUUID(), createdAt: Date.now(), sessionVersion: 0, banned: false };
    this.rows.set(acc.id, acc);
    return { ...acc };
  }
  async update(id: string, patch: Partial<Omit<Account, 'id'>>) {
    const a = this.rows.get(id);
    if (a) this.rows.set(id, { ...a, ...patch });
  }
}
