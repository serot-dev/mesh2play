/** TEST ONLY: the key, token and TURN urls the Cloudflare TURN stand-in accepts and answers. */
export const CF_KEY: string;
export const CF_TOKEN: string;
export const CF_TURN_URLS: string[];
/** TEST ONLY: fake Cloudflare Realtime TURN credentials API, as a `fetch` function; `calls()` counts the credentials made. */
export function cloudflareTurnMock(): ((url: string | URL | Request, init?: RequestInit) => Promise<Response>) & { calls(): number };
