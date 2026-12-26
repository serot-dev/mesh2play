// Mesh2Play — developed by Serot.Dev — MIT License
// Whether this computer helps other players connect (a carrier on the game's mesh): on by default on a
// computer, never on a phone or a tablet, and the player can turn it off in the settings.
import { canCarry } from '@mesh2play/weave';

const KEY = 'pf.bridge';

/** This device may offer to be a bridge, and its player has not turned it off. */
export function bridgeAllowed(): boolean {
  if (!canCarry()) return false;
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
