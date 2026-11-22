// The Eastbrook Vale monument inspect card: the monthly realm-builder roll on
// stock realms, or the latest friend awards on a private realm with custom
// awards (src/net/realm_builder_roll.ts).
//
// Chrome and a11y follow src/ui/noticeboard_popup.ts exactly, and for the same
// reasons: it reuses the tutorial card family (.tut-card plus the .rb-*
// extensions) rather than the .window machinery because it is transient
// feedback, not a managed HUD window, so it owns no focus trap, no ESC
// arbitration and no z-order entanglement with the window stack. That decides
// role="status" over role="dialog" too: a dialog promises focus capture and a
// managed close, none of which a transient card provides. If the roll ever
// becomes interactive (paging, profile links), adopt the full markDialogRoot
// recipe instead of widening this.
//
// Honouree names are world data and splice verbatim, like player names and the
// signpost's guild names: only the chrome, the month and the unclaimed plate's
// placeholder (src/ui/realm_builder_name.ts) localize.

import { isFriendAwardHonour } from '../sim/content/realm_builder_friend_award_spotlight';
import {
  isPlaceholderRealmBuilder,
  monumentSpotlightKind,
  type RealmBuilderHonour,
} from '../sim/content/realm_builders';
import { formatDateTime, t } from './i18n';
import { displayRealmBuilderName } from './realm_builder_name';
import type { RealmBuilderPlateLines } from './realm_builder_plate';
import { realmBuilderPlateLines } from './realm_builder_plate';

/** The half of the renderer this card's event also has to reach. */
export interface RealmBuilderStatue {
  setRealmBuilderHonouree(lines: RealmBuilderPlateLines): void;
}

/**
 * Present the roll the sim just emitted: the card, AND the statue's plate.
 *
 * Online the sim's event is the authoritative roll (the server republishes on
 * every dashboard write), while the plate was baked from a one-shot read at
 * boot. Routing the event through the plate too is what makes an operator's
 * mid-session save reach the statue and not only the card; the re-bake is a
 * no-op when the name has not changed.
 */
export function presentRealmBuilder(
  popup: RealmBuilderPopup,
  statue: RealmBuilderStatue,
  current: RealmBuilderHonour,
  past: readonly RealmBuilderHonour[],
): void {
  popup.attachStatue(statue);
  const plate = realmBuilderPlateLines(current);
  statue.setRealmBuilderHonouree(plate);
  popup.show(current, past);
}

/** "August 2026" in the reader's own language, from the honour's number pair. */
function honourMonthLabel(honour: RealmBuilderHonour): string {
  return formatDateTime(new Date(Date.UTC(honour.year, honour.month - 1, 1)), {
    year: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
}

function friendAwardMode(): boolean {
  return monumentSpotlightKind() === 'friendAward';
}

export class RealmBuilderPopup {
  private root: HTMLElement | null = null;
  private current: RealmBuilderHonour | null = null;
  private past: readonly RealmBuilderHonour[] = [];
  /** The plate presentRealmBuilder last routed through, so a language switch
   *  can re-bake it (the placeholder is localized text) without a re-inspect. */
  private statue: RealmBuilderStatue | null = null;

  attachStatue(statue: RealmBuilderStatue): void {
    this.statue = statue;
  }

  show(current: RealmBuilderHonour, past: readonly RealmBuilderHonour[]): void {
    this.current = current;
    this.past = past;
    this.hide();
    const ui = document.getElementById('ui');
    if (!ui) return;

    const friendAwards = friendAwardMode();
    const root = document.createElement('div');
    root.className = 'tut-card rb-popup';
    root.setAttribute('role', 'status');

    const title = document.createElement('div');
    title.className = 'tut-title';
    title.textContent = friendAwards
      ? t('hudChrome.realmBuilder.friendAwardTitle')
      : t('hudChrome.realmBuilder.title');
    root.appendChild(title);

    const currentBlock = document.createElement('div');
    currentBlock.className = 'rb-current';
    const currentLabel = document.createElement('div');
    currentLabel.className = 'rb-label';
    currentLabel.textContent = friendAwards
      ? t('hudChrome.realmBuilder.friendAwardCurrentLabel')
      : t('hudChrome.realmBuilder.currentLabel');
    const currentName = document.createElement('div');
    currentName.className = 'rb-name';
    currentName.textContent = displayRealmBuilderName(current);
    currentBlock.append(currentLabel, currentName);
    if (friendAwards && isFriendAwardHonour(current)) {
      const awardTitle = document.createElement('div');
      awardTitle.className = 'rb-award-title';
      awardTitle.textContent = current.awardTitle ?? '';
      currentBlock.appendChild(awardTitle);
      if (current.giverName) {
        const giver = document.createElement('div');
        giver.className = 'rb-giver';
        giver.textContent = t('hudChrome.realmBuilder.friendAwardFromGiver', {
          giver: current.giverName,
        });
        currentBlock.appendChild(giver);
      }
    } else if (!isPlaceholderRealmBuilder(current)) {
      const currentMonth = document.createElement('div');
      currentMonth.className = 'rb-month';
      currentMonth.textContent = honourMonthLabel(current);
      currentBlock.appendChild(currentMonth);
    }
    if (isPlaceholderRealmBuilder(current)) {
      const hint = document.createElement('div');
      hint.className = 'rb-hint';
      hint.textContent = friendAwards
        ? t('hudChrome.realmBuilder.friendAwardPlaceholderHint')
        : t('hudChrome.realmBuilder.placeholderHint');
      currentBlock.appendChild(hint);
    }
    root.appendChild(currentBlock);

    const pastTitle = document.createElement('div');
    pastTitle.className = 'rb-past-title';
    pastTitle.textContent = friendAwards
      ? t('hudChrome.realmBuilder.friendAwardPastTitle')
      : t('hudChrome.realmBuilder.pastTitle');
    root.appendChild(pastTitle);

    const list = document.createElement('div');
    list.className = 'rb-list';
    if (past.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'rb-empty';
      empty.textContent = friendAwards
        ? t('hudChrome.realmBuilder.friendAwardPastEmpty')
        : t('hudChrome.realmBuilder.pastEmpty');
      list.appendChild(empty);
    } else {
      for (const honour of past) {
        const item = document.createElement('div');
        item.className = 'rb-item';
        if (friendAwards && isFriendAwardHonour(honour)) {
          const award = document.createElement('div');
          award.className = 'rb-item-award';
          award.textContent = honour.awardTitle ?? '';
          const name = document.createElement('div');
          name.className = 'rb-item-name';
          name.textContent = honour.name;
          item.append(award, name);
        } else {
          const month = document.createElement('div');
          month.className = 'rb-item-month';
          month.textContent = honourMonthLabel(honour);
          const name = document.createElement('div');
          name.className = 'rb-item-name';
          name.textContent = honour.name;
          item.append(month, name);
        }
        list.appendChild(item);
      }
    }
    root.appendChild(list);

    const close = document.createElement('button');
    close.className = 'tut-skip';
    close.type = 'button';
    close.textContent = t('hudChrome.realmBuilder.close');
    close.addEventListener('click', () => this.hide());
    root.appendChild(close);

    ui.appendChild(root);
    this.root = root;
  }

  hide(): void {
    this.root?.remove();
    this.root = null;
  }

  /** Re-localize after an in-game language switch (the Hud's
   *  woc:languagechange fan-out): re-bake the plate it last presented (only
   *  the placeholder actually moves; a real name is a no-op re-bake), then
   *  repaint the open card's chrome strings. */
  relocalize(): void {
    if (this.current && this.statue) {
      this.statue.setRealmBuilderHonouree(realmBuilderPlateLines(this.current));
    }
    if (this.root && this.current) this.show(this.current, this.past);
  }
}