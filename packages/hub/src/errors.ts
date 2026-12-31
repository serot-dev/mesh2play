// Mesh2Play — developed by Serot.Dev — MIT License
/** How a request fails. */
import type { HubErrorCode } from './types';

export class Fail extends Error {
  /** `more`: said with the code (`HubError.more`). */
  constructor(readonly status: number, readonly code: HubErrorCode, readonly more: Record<string, unknown> = {}) {
    super(code);
  }
}

export const fail = (status: number, code: HubErrorCode, more?: Record<string, unknown>): never => {
  throw new Fail(status, code, more);
};

/** Something failed inside: for whoever runs the hub, in the server's log (the answer never says what). */
export function broke(where: string, e: unknown): void {
  console.error(`mesh2play hub: ${where} failed: ${e instanceof Error ? e.stack ?? e.message : String(e)}`);
}
