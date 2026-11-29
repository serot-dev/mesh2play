# Characters

One account, several characters: each has its own name, unique on the hub, and its own save. The cap is yours to choose (`maxCharacters` in the Node hub, `max_characters` in the PHP hub; default 3, up to 100).

## 1. The character screen

```ts
const hub: HubClient = game.hub!;
const { characters, max } = await hub.characters();     // oldest first
ui.showSlots(characters, max);                          // e.g. "2 / 3"

try {
  const hero = await hub.createCharacter('Aragorn');
  ui.addSlot(hero);
} catch (e) {
  if (e instanceof HubError && e.code === 'name_taken') ui.error('That name is taken');
  else if (e instanceof HubError && e.code === 'limit_reached') ui.error('No free slot');
  else throw e;
}
```

The rules, the same in both hubs:

- A name is 3–24 letters, digits, spaces, `_` or `-`, in any alphabet, but Latin, Greek and Cyrillic are not mixed in one name ("Аdmin" with a Cyrillic А would pass for "Admin"); this rule holds for guild names too. A letter may carry up to 3 combining marks, which Hindi, Bengali, Tamil or Arabic names need (निखिल, محمّد), but not a Latin, Greek or Cyrillic one: those have precomposed forms, and `HubClient` sends names in that form (NFC), so "José" typed with a separate accent is the usual "José". Names are unique on the whole hub, ignoring case in any alphabet: once "Aragorn" exists, nobody can make "ARAGORN", nor "élène" after "ÉLÈNE". "José" and "Jose" are different names.
- `renameCharacter(id, name)` follows the same rules. A change of case only ("aragorn" → "Aragorn") always works.
- `deleteCharacter(id)` deletes the character and its save, and frees its name and its slot.
- Characters are in the player's data export and are erased with the account.

## 2. Playing as a character

Each character has its own save, with the same versions as the account save (`load`/`save`):

```ts
const hub: HubClient = game.hub!;
const { version, data } = await hub.loadCharacter<{ level: number; zone: string }>(hero.id);
world.enter(data ?? { level: 1, zone: 'start' });

let v = version;
async function persist() {
  v = (await hub.saveCharacter(hero.id, v, world.progress())).version; // 409 `conflict`: another device saved first
}
```

Another account asking for this character's save gets `not_found`.

## What stays with the account

What the hub keeps for an account is shared by its characters: friends, guild, party, messages, gold and items (receipts), store purchases. That is like a bank shared by every character on the account. If your game binds things to one character, do it on top:

- **Items:** put the character id in the item's attributes (`attrs: { character: hero.id }`) when your tribunal grants it, and show each character only its own. The hub does not enforce this: the items still belong to the account.
- **Guild or party per character:** let the player pick which character speaks for them. Use its name in your UI and in chat lines (`text: '[Aragorn] ready'`), or keep a `player:<id>` shared space that maps characters to guilds.
- **Names in the world:** peers show the character name your game sends in its own messages. To look it up later, keep it in your own shared space (`player:<account>`), which only the player can write.

## Why characters and not several accounts

A cap on accounts per person cannot be enforced: a new email is a new account. A cap on characters per account can be, and it keeps one login, one friends list and one data export per person.
