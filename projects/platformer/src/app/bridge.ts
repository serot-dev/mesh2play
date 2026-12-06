// Mesh2Play — developed by Serot.Dev — MIT License
// Whether this computer helps other players connect (a bridge of Weave Relays): on by default on a
// computer, never on a phone or a tablet, and the player can turn it off in the settings.
import { weaveCanBridge } from '@mesh2play/mesh';

const KEY = 'pf.bridge';

/** This device may offer to be a bridge, and its player has not turned it off. */
export function bridgeAllowed(): boolean {
  if (!weaveCanBridge()) return false;
  try {
    return globalThis.localStorage?.getItem(KEY) !== 'off';
  } catch {
    return true; // storage refused (private mode): the default
  }
}

export function setBridgeAllowed(on: boolean): void {
  try {
    globalThis.localStorage?.setItem(KEY, on ? 'on' : 'off');
  } catch {
    /* kept for this visit only */
  }
}
