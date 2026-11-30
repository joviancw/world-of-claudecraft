// Routes every friend-award celebration (realm announcement, inbox poll, realm
// activity feed, giver feedback, dev preview) into the reveal painter. Owns the
// giver-banner suppression stamp so a Deeds-issued award does not double up with
// the server's own "sent" chat line. Host-agnostic: the HUD supplies the
// player name, the log sink, and the Deeds refresh.

import type { CustomAwardInboxRow, CustomAwardIssueReveal } from '../../../world_api/deeds';
import {
  armCustomAwardGiverBatchCelebration,
  celebrationBatchKey,
  celebrationRecipientIncludes,
  collapseCustomAwardCelebrationRows,
  skipDuplicateGiverSpectatorCelebration,
} from '../../custom_award_celebration_batch';
import {
  type CustomAwardAnnouncementParts,
  parseCustomAwardSent,
} from '../../custom_award_log_feedback';
import { customAwardRevealPortraitFields } from '../../custom_award_reveal_portrait';
import { HUD_LOG } from '../../hud_tones';
import { t } from '../../i18n';
import type { CustomAwardRevealPainter } from './custom_award_reveal_painter';
import { customAwardRevealDedupeKey } from './custom_award_reveal_view';

/** After a Deeds issue, skip a duplicate giver banner when the server line lands. */
const ISSUED_SUPPRESS_MS = 4000;

export interface CustomAwardCelebrationsHost {
  selfName(): string;
  log(text: string, color: string): void;
  refreshDeeds(): void;
}

export interface CustomAwardRevealOpts {
  playSound?: boolean;
  description?: string;
  isRecipient?: boolean;
  recipientAccountId?: number;
  recipientPortraitUpdatedAt?: number | null;
  alertSoundUrl?: string;
  imageUrl?: string;
  imagePending?: boolean;
}

const RECIPIENT_BATCH_DEDUPE_MS = 15_000;

export class CustomAwardCelebrations {
  private suppressSentUntil = 0;
  private readonly recipientBatchShown = new Map<string, { until: number; earned: boolean }>();

  constructor(
    private readonly host: CustomAwardCelebrationsHost,
    private readonly painter: CustomAwardRevealPainter,
  ) {}

  hostSelfName(): string {
    return this.host.selfName();
  }

  /** True while a Deeds-issued celebration already covers the server's sent line. */
  get suppressingSentLine(): boolean {
    return performance.now() < this.suppressSentUntil;
  }

  /** Repaint the Deeds Friend Awards tab when it is open. */
  refreshDeeds(): void {
    this.host.refreshDeeds();
  }

  /** Realm-wide unlock (log line from the server). */
  unlocked(parts: CustomAwardAnnouncementParts): void {
    const selfName = this.host.selfName();
    const isRecipient = celebrationRecipientIncludes(parts.recipient, selfName);
    this.enqueue(parts, { playSound: true, isRecipient });
  }

  private skipDuplicateRecipientBatch(row: CustomAwardInboxRow, isRecipient: boolean): boolean {
    if (!isRecipient) return false;
    const key = celebrationBatchKey(row);
    const now = performance.now();
    const prev = this.recipientBatchShown.get(key);
    if (prev && now < prev.until && prev.earned) return true;
    this.recipientBatchShown.set(key, { until: now + RECIPIENT_BATCH_DEDUPE_MS, earned: true });
    return false;
  }

  /** One inbox or realm-activity row. Refreshes Deeds when we are the recipient. */
  row(row: CustomAwardInboxRow): boolean {
    if (skipDuplicateGiverSpectatorCelebration(row, this.host.selfName())) return false;
    const selfName = this.host.selfName();
    const isRecipient =
      row.recipientName === selfName || celebrationRecipientIncludes(row.recipientName, selfName);
    if (this.skipDuplicateRecipientBatch(row, isRecipient)) return false;
    this.enqueue(
      { recipient: row.recipientName, title: row.title, giver: row.giverName },
      {
        description: row.description,
        playSound: true,
        isRecipient,
        alertSoundUrl: row.alertSoundUrl,
        imageUrl: row.imageUrl,
        imagePending: row.imagePending,
        ...customAwardRevealPortraitFields(row),
      },
    );
    return isRecipient;
  }

  /** Realm activity feed (website issue and missed chat announcements). */
  realmActivity(row: CustomAwardInboxRow): void {
    if (this.row(row)) this.host.refreshDeeds();
  }

  /** Awards from the inbox poll while offline or out of chat fan-out range. */
  inboxRows(rows: readonly CustomAwardInboxRow[]): void {
    for (const row of collapseCustomAwardCelebrationRows(rows)) this.row(row);
    if (rows.length > 0) this.host.refreshDeeds();
  }

  /** Giver feedback after a Deeds template issue (before the chat line may land). */
  issued(
    title: string,
    recipient: string,
    reveal?: CustomAwardIssueReveal,
    multiRecipient?: boolean,
  ): void {
    if (multiRecipient) armCustomAwardGiverBatchCelebration(title, this.host.selfName());
    this.suppressSentUntil =
      performance.now() + (multiRecipient ? ISSUED_SUPPRESS_MS * 3 : ISSUED_SUPPRESS_MS);
    this.enqueue(
      { recipient, title, giver: this.host.selfName() },
      {
        isRecipient: false,
        recipientAccountId: reveal?.recipientAccountId,
        recipientPortraitUpdatedAt: reveal?.recipientPortraitUpdatedAt ?? null,
        alertSoundUrl: reveal?.alertSoundUrl,
        imageUrl: reveal?.imageUrl,
        imagePending: reveal?.imagePending,
      },
    );
    this.host.log(t('hudChrome.customAward.sent', { title, name: recipient }), HUD_LOG.GOOD);
    this.host.refreshDeeds();
  }

  /** Giver banner from the server's "sent" chat line. */
  issuedLine(detailLine: string): void {
    const sent = parseCustomAwardSent(detailLine);
    if (!sent) return;
    this.enqueue(
      { recipient: sent.recipient, title: sent.title, giver: this.host.selfName() },
      { isRecipient: false },
    );
  }

  /** Dev Command Center: sample reveal without granting an award. */
  preview(): void {
    this.painter.previewRecipient({
      recipient: this.host.selfName() || 'Adventurer',
      title: 'Fish Whisperer',
      giver: 'Ann Example',
      description: 'Caught every lurkfin in the marsh without a single splash.',
    });
  }

  private enqueue(parts: CustomAwardAnnouncementParts, opts?: CustomAwardRevealOpts): void {
    const selfName = this.host.selfName();
    const isRecipient =
      opts?.isRecipient ??
      (parts.recipient === selfName || celebrationRecipientIncludes(parts.recipient, selfName));
    this.painter.enqueue({
      recipient: parts.recipient,
      title: parts.title,
      giver: parts.giver,
      description: opts?.description,
      recipientAccountId: opts?.recipientAccountId,
      recipientPortraitUpdatedAt: opts?.recipientPortraitUpdatedAt ?? null,
      alertSoundUrl: opts?.alertSoundUrl,
      imageUrl: opts?.imageUrl,
      imagePending: opts?.imagePending,
      isRecipient,
      playSound: opts?.playSound ?? true,
      dedupeKey: `${customAwardRevealDedupeKey(parts)}\0${isRecipient ? 'earned' : 'spectator'}`,
    });
  }
}
