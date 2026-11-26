// Patch scoreboard: weighted Friend Award points per account.

/** One point per award; two when fewer than two people can earn it (max_grants === 1). */
export function patchPointsForAward(maxGrants: number | null | undefined): number {
  return maxGrants === 1 ? 2 : 1;
}