// Shared copy for template earn slots (catalog + hub + Deeds).

import type { CustomAwardCatalogEntry } from '../world_api/deeds';
import type { CustomAwardTemplateView } from '../world_api/deeds';
import { t } from './i18n';

type SlotsSource = Pick<CustomAwardCatalogEntry, 'maxGrants' | 'grantsUsed' | 'exhausted'>;

export function customAwardSlotsLabel(source: SlotsSource): string {
  if (source.maxGrants !== null && source.maxGrants > 0) {
    if (source.exhausted || source.grantsUsed >= source.maxGrants) {
      return t('friendAwards.catalogExhausted');
    }
    return t('friendAwards.catalogSlots', {
      remaining: String(Math.max(0, source.maxGrants - source.grantsUsed)),
    });
  }
  return t('friendAwards.catalogSlotsUnlimited');
}

export function customAwardSlotsFromTemplate(row: CustomAwardTemplateView): string {
  return customAwardSlotsLabel(row);
}