// Lets issue/login paths force an immediate inbox/activity poll.

let realmPoke: (() => void) | null = null;
let homePoke: (() => void) | null = null;
let gameInboxPoke: (() => void) | null = null;

export function registerCustomAwardRealmActivityPoke(fn: () => void): void {
  realmPoke = fn;
}

export function registerCustomAwardHomeInboxPoke(fn: () => void): void {
  homePoke = fn;
}

export function registerCustomAwardGameInboxPoke(fn: () => void): void {
  gameInboxPoke = fn;
}

export function pokeCustomAwardRealmActivity(): void {
  realmPoke?.();
}

export function pokeCustomAwardHomeInbox(): void {
  homePoke?.();
}

export function pokeCustomAwardGameInbox(): void {
  gameInboxPoke?.();
}