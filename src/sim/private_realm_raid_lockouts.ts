// Private-realm weekend: heroic and weekly raid lockouts treated as off.

import type { SimContext } from './sim_context';

export function privateRealmRelaxesRaidLockouts(ctx: Pick<SimContext, 'cfg'>): boolean {
  return ctx.cfg.privateRealm?.dungeons.relaxRaidLockouts === true;
}