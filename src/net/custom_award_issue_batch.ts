import { parseFriendAwardImageFields } from '../ui/friend_award_image_url';
import type {
  CustomAwardIssueBatchEntry,
  CustomAwardIssueBatchFailure,
  CustomAwardIssueBatchResult,
  CustomAwardIssueOutcome,
  CustomAwardIssueReveal,
} from '../world_api/deeds';

function outcomeFromCode(code: unknown): Exclude<CustomAwardIssueOutcome, 'ok'> {
  if (code === 'custom_award.not_found') return 'not_found';
  if (code === 'custom_award.self') return 'self';
  if (code === 'custom_award.duplicate') return 'duplicate';
  if (code === 'custom_award.daily_cap') return 'capped';
  if (code === 'custom_award.exhausted') return 'exhausted';
  if (code === 'custom_award.busy') return 'busy';
  return 'failed';
}

function parseReveal(
  body: Record<string, unknown>,
  recipientName: string,
): CustomAwardIssueReveal | undefined {
  const accountId = typeof body.recipientAccountId === 'number' ? body.recipientAccountId : 0;
  if (accountId <= 0) return undefined;
  const portraitRaw = body.recipientPortraitUpdatedAt;
  const portraitUpdatedAt =
    typeof portraitRaw === 'number' && Number.isFinite(portraitRaw)
      ? Math.floor(portraitRaw)
      : null;
  const alertSoundUrl =
    typeof body.alertSoundUrl === 'string' && body.alertSoundUrl.trim() !== ''
      ? body.alertSoundUrl.trim()
      : undefined;
  return {
    recipientAccountId: accountId,
    recipientPortraitUpdatedAt: portraitUpdatedAt,
    ...(alertSoundUrl ? { alertSoundUrl } : {}),
    ...parseFriendAwardImageFields(body),
  };
}

function parseIssuedRow(raw: unknown): CustomAwardIssueBatchEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const recipientName =
    typeof row.recipient === 'string'
      ? row.recipient.trim()
      : typeof row.recipientName === 'string'
        ? row.recipientName.trim()
        : '';
  if (!recipientName) return null;
  return {
    recipientName,
    reveal: parseReveal(row, recipientName),
  };
}

function parseFailedRow(raw: unknown): CustomAwardIssueBatchFailure | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const recipientName = typeof row.recipient === 'string' ? row.recipient.trim() : '';
  if (!recipientName) return null;
  return { recipientName, outcome: outcomeFromCode(row.code) };
}

/** Parse single-recipient or multi-recipient issue JSON from POST /api/custom-awards/issue. */
export function parseCustomAwardIssueBatchResult(
  body: Record<string, unknown>,
): CustomAwardIssueBatchResult {
  if (body.ok !== true) {
    const failedArr = Array.isArray(body.failed) ? body.failed : null;
    if (failedArr) {
      const failed = failedArr
        .map(parseFailedRow)
        .filter((x): x is CustomAwardIssueBatchFailure => x !== null);
      if (failed.length > 0) return { issued: [], failed };
    }
    const recipient =
      typeof body.recipient === 'string'
        ? body.recipient.trim()
        : typeof body.recipientName === 'string'
          ? body.recipientName.trim()
          : '';
    const outcome = outcomeFromCode(body.code);
    return {
      issued: [],
      failed: recipient
        ? [{ recipientName: recipient, outcome }]
        : [{ recipientName: '', outcome }],
    };
  }

  const issuedArr = Array.isArray(body.issued) ? body.issued : null;
  const failedArr = Array.isArray(body.failed) ? body.failed : null;
  if (issuedArr || failedArr) {
    const issued = (issuedArr ?? [])
      .map(parseIssuedRow)
      .filter((x): x is CustomAwardIssueBatchEntry => x !== null);
    const failed = (failedArr ?? [])
      .map(parseFailedRow)
      .filter((x): x is CustomAwardIssueBatchFailure => x !== null);
    return { issued, failed };
  }

  const lone =
    typeof body.recipient === 'string'
      ? body.recipient.trim()
      : typeof body.recipientName === 'string'
        ? body.recipientName.trim()
        : '';
  const reveal = parseReveal(body, lone);
  return {
    issued: lone ? [{ recipientName: lone, reveal }] : [{ recipientName: '', reveal }],
    failed: [],
  };
}
