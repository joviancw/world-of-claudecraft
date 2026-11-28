// My sounds tab (website): record from the microphone or upload a clip of up to 10
// seconds, name it, play or delete it. Clips are labelled and transcribed by the server in
// the background (the spinner row), then the award sound picker prefers them. The labelling
// poll (pending_poll.ts) retries failed reads, pauses while hidden, and wakes when the page
// regains focus, so the list never needs a tab switch to catch up. The returned disposer
// stops it when the tab is left.

import { previewFriendAwardAlertSound } from '../../game/friend_award_alert_preview';
import { USER_SOUND_NAME_MAX, type UserSoundView } from '../../sim/friend_award_user_sound_rules';
import { esc } from '../esc';
import { t } from '../i18n';
import type { FriendAwardsHubHost } from './host';
import { elementShowing, startPendingPoll } from './pending_poll';
import type { RecorderFailure } from './sound_recorder';
import { type ActiveRecording, startRecording } from './sound_recorder';
import {
  hasPendingUserSounds,
  UPLOAD_ERROR_KEY,
  userSoundRenameHtml,
  userSoundRowHtml,
} from './sounds_view_core';

const RECORDER_FAILURE_KEY: Record<RecorderFailure, Parameters<typeof t>[0]> = {
  insecure: 'friendAwards.soundsMicInsecure',
  unsupported: 'friendAwards.soundsMicUnsupported',
  denied: 'friendAwards.soundsMicDenied',
};

const LABEL_POLL_MS = 3000;

export async function paintSounds(
  panel: HTMLElement,
  host: FriendAwardsHubHost,
): Promise<(() => void) | null> {
  const source = host.userSounds;
  if (!source || !host.signedIn()) {
    panel.innerHTML = `<div class="fa-empty">${esc(t('friendAwards.loginToCreate'))}</div>`;
    return null;
  }
  const doc = panel.ownerDocument;
  const wrap = doc.createElement('div');
  wrap.className = 'fa-sounds';
  wrap.innerHTML =
    `<p class="fa-create-hint">${esc(t('friendAwards.soundsDesc'))}</p>` +
    `<div class="fa-sounds-controls">` +
    `<input type="text" class="fa-sound-name-input" maxlength="${USER_SOUND_NAME_MAX}" ` +
    `placeholder="${esc(t('friendAwards.soundsNamePlaceholder'))}" ` +
    `aria-label="${esc(t('friendAwards.soundsNamePlaceholder'))}" />` +
    `<button type="button" class="btn btn-secondary fa-sound-record">${esc(t('friendAwards.soundsRecord'))}</button>` +
    `<label class="btn btn-secondary fa-sound-upload-label">${esc(t('friendAwards.soundsUpload'))}` +
    `<input type="file" accept="audio/*" class="fa-sound-file" hidden /></label>` +
    `</div>` +
    `<div class="fa-sound-feedback" role="status" aria-live="polite"></div>` +
    `<div class="fa-sound-list"></div>`;
  panel.replaceChildren(wrap);

  const nameInput = wrap.querySelector<HTMLInputElement>('.fa-sound-name-input');
  const recordBtn = wrap.querySelector<HTMLButtonElement>('.fa-sound-record');
  const fileInput = wrap.querySelector<HTMLInputElement>('.fa-sound-file');
  const feedback = wrap.querySelector<HTMLElement>('.fa-sound-feedback');
  const listEl = wrap.querySelector<HTMLElement>('.fa-sound-list');
  if (!nameInput || !recordBtn || !fileInput || !feedback || !listEl) return null;

  let stopped = false;
  let recording: ActiveRecording | null = null;
  // The clip whose name is being edited, and the text typed so far (kept across repaints).
  let renaming: { id: number; value: string } | null = null;
  let lastSounds: readonly UserSoundView[] = [];

  const say = (text: string): void => {
    feedback.textContent = text;
  };

  // Keeps the list in step with the server while any clip is still being labelled (or the
  // last read failed), and re-reads when the page regains focus.
  const poll = startPendingPoll<UserSoundView[]>({
    intervalMs: LABEL_POLL_MS,
    read: () => source.list(),
    apply: (sounds) => {
      paintList(sounds);
      return hasPendingUserSounds(sounds);
    },
    // A newer paint replaced this one: stop for good. A detached hub (in game) is not dead.
    alive: () => panel.contains(wrap),
    canRead: () => elementShowing(wrap),
  });

  const refresh = async (): Promise<void> => {
    const sounds = await source.list();
    if (stopped) return;
    if (!sounds) {
      listEl.innerHTML = `<div class="fa-error">${esc(t('game.leaderboard.retry'))}</div>`;
      poll.start(); // retry on its own until the list loads
      return;
    }
    paintList(sounds);
    if (hasPendingUserSounds(sounds)) poll.start();
  };

  const paintList = (sounds: readonly UserSoundView[]): void => {
    // A label poll repaints the list; keep an open rename form and what was typed in it.
    const open = listEl.querySelector<HTMLInputElement>('.fa-sound-rename-input');
    if (renaming && open) renaming.value = open.value;
    lastSounds = sounds;
    if (sounds.length === 0) {
      listEl.innerHTML = `<div class="fa-empty">${esc(t('friendAwards.soundsEmpty'))}</div>`;
      return;
    }
    listEl.innerHTML = sounds.map(userSoundRowHtml).join('');
    const byId = new Map(sounds.map((s) => [s.id, s]));
    if (renaming) {
      const target = byId.get(renaming.id);
      const main = listEl.querySelector<HTMLElement>(
        `[data-sound-id="${renaming.id}"] .fa-sound-main`,
      );
      if (target && main) {
        main
          .querySelector('.fa-sound-name')
          ?.replaceWith(
            ...Array.from(
              doc
                .createRange()
                .createContextualFragment(userSoundRenameHtml(target, renaming.value)).childNodes,
            ),
          );
        main.querySelector<HTMLInputElement>('.fa-sound-rename-input')?.focus();
      } else {
        renaming = null;
      }
    }
    for (const btn of listEl.querySelectorAll<HTMLElement>('[data-sound-rename]')) {
      btn.addEventListener('click', () => {
        const sound = byId.get(Number(btn.dataset.soundRename));
        if (!sound) return;
        renaming = { id: sound.id, value: sound.name };
        paintList(lastSounds);
      });
    }
    for (const btn of listEl.querySelectorAll<HTMLElement>('[data-sound-rename-save]')) {
      btn.addEventListener('click', () => void saveRename(Number(btn.dataset.soundRenameSave)));
    }
    listEl
      .querySelector<HTMLInputElement>('.fa-sound-rename-input')
      ?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') void saveRename(renaming?.id ?? -1);
        if (e.key === 'Escape') {
          renaming = null;
          paintList(lastSounds);
        }
      });
    for (const btn of listEl.querySelectorAll<HTMLElement>('[data-sound-play]')) {
      btn.addEventListener('click', () => {
        const sound = byId.get(Number(btn.dataset.soundPlay));
        if (sound) previewFriendAwardAlertSound(sound.audioUrl, source.base);
      });
    }
    for (const btn of listEl.querySelectorAll<HTMLElement>('[data-sound-delete]')) {
      btn.addEventListener('click', () => {
        void source.remove(Number(btn.dataset.soundDelete)).then((ok) => {
          say(ok ? t('friendAwards.soundsDeleted') : t('friendAwards.soundsErrFailed'));
          void refresh();
        });
      });
    }
  };

  const saveRename = async (id: number): Promise<void> => {
    const input = listEl.querySelector<HTMLInputElement>(
      `[data-sound-rename-form="${id}"] .fa-sound-rename-input`,
    );
    if (!input) return;
    const saved = await source.rename(id, input.value.trim());
    if (stopped) return;
    if (saved === null) {
      renaming = { id, value: input.value };
      say(t('friendAwards.soundsRenameFailed'));
      return;
    }
    renaming = null;
    say(t('friendAwards.soundsRenamed'));
    void refresh();
  };

  const submit = async (clip: Blob): Promise<void> => {
    say(t('friendAwards.soundsUploading'));
    const result = await source.upload(clip, nameInput.value.trim());
    if (stopped) return;
    if (!result.ok) {
      say(t(UPLOAD_ERROR_KEY[result.reason]));
      return;
    }
    say(t('friendAwards.soundsSaved'));
    nameInput.value = '';
    void refresh();
  };

  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (file) void submit(file);
  });

  recordBtn.addEventListener('click', () => {
    if (recording) {
      recording.stop();
      return;
    }
    void (async () => {
      const started = await startRecording((left) =>
        say(t('friendAwards.soundsRecording', { seconds: left })),
      );
      if (typeof started === 'string') {
        say(t(RECORDER_FAILURE_KEY[started]));
        return;
      }
      recording = started;
      recordBtn.textContent = t('friendAwards.soundsStop');
      const clip = await started.result;
      recording = null;
      recordBtn.textContent = t('friendAwards.soundsRecord');
      if (stopped) return;
      if (clip) await submit(clip);
      else say(t('friendAwards.soundsErrFailed'));
    })();
  });

  await refresh();
  return () => {
    stopped = true;
    poll.stop();
    recording?.stop();
  };
}
