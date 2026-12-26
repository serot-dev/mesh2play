import type { JWK } from 'jose';

/** TEST ONLY: fake Google OAuth + Play Developer API, as a `fetch` function. */
export function googlePlayMock(): (url: string | URL | Request, init?: RequestInit) => Promise<Response>;
export function googleCerts(): { keys: JWK[] };
