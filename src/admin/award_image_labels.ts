// Labels for the Award Images page (server/award_image_worker.ts states). Unknown
// values from a newer server fall back to the raw id so nothing renders blank.

import { t } from './i18n';
import type { AwardImageLocalStatus, AwardImageServiceState } from './types';

export function awardImageStateLabel(state: AwardImageServiceState | string): string {
  switch (state) {
    case 'disabled':
      return t('awardImages.state.disabled');
    case 'misconfigured':
      return t('awardImages.state.misconfigured');
    case 'unknown':
      return t('awardImages.state.unknown');
    case 'online':
      return t('awardImages.state.online');
    case 'offline':
      return t('awardImages.state.offline');
    case 'auth_failed':
      return t('awardImages.state.authFailed');
    default:
      return state;
  }
}

export function awardImageStatusLabel(status: AwardImageLocalStatus | string): string {
  switch (status) {
    case 'waiting':
      return t('awardImages.status.waiting');
    case 'submitted':
      return t('awardImages.status.submitted');
    case 'remote_queued':
      return t('awardImages.status.remoteQueued');
    case 'remote_running':
      return t('awardImages.status.remoteRunning');
    case 'downloading':
      return t('awardImages.status.downloading');
    case 'stored':
      return t('awardImages.status.stored');
    case 'ack_pending':
      return t('awardImages.status.ackPending');
    case 'completed':
      return t('awardImages.status.completed');
    case 'failed':
      return t('awardImages.status.failed');
    default:
      return status;
  }
}

/** Display order for the queue table: the life of a request, start to finish. */
export const AWARD_IMAGE_STATUS_ORDER: readonly AwardImageLocalStatus[] = [
  'waiting',
  'submitted',
  'remote_queued',
  'remote_running',
  'downloading',
  'stored',
  'ack_pending',
  'completed',
  'failed',
];

/** Requests that still need a step from this server (excludes completed and failed). */
export function awardImageOpenCount(counts: Partial<Record<AwardImageLocalStatus, number>>): number {
  return AWARD_IMAGE_STATUS_ORDER.filter((s) => s !== 'completed' && s !== 'failed').reduce(
    (sum, s) => sum + (counts[s] ?? 0),
    0,
  );
}
