// Pure view rules for the My sounds tab: one row's markup, the upload error line,
// and whether any clip is still being labelled. DOM-free so a test imports it.

import {
  USER_SOUND_NAME_MAX,
  type UserSoundUploadFailure,
  type UserSoundView,
} from '../../sim/friend_award_user_sound_rules';
import { esc } from '../esc';
import { t } from '../i18n';
import { clipSecondsText } from './sound_recorder_core';

type Key = Parameters<typeof t>[0];

export function hasPendingUserSounds(sounds: readonly UserSoundView[]): boolean {
  return sounds.some((s) => s.labelStatus === 'pending');
}

export const UPLOAD_ERROR_KEY: Record<UserSoundUploadFailure, Key> = {
  too_long: 'friendAwards.soundsErrTooLong',
  invalid: 'friendAwards.soundsErrInvalid',
  too_large: 'friendAwards.soundsErrTooLarge',
  failed: 'friendAwards.soundsErrFailed',
};

function statusHtml(sound: UserSoundView): string {
  if (sound.labelStatus === 'pending') {
    return (
      `<p class="fa-sound-status" data-fa-sound-label="pending">` +
      `<span class="woc-spinner" aria-hidden="true"></span>${esc(t('friendAwards.soundsLabeling'))}</p>`
    );
  }
  const says = sound.transcript
    ? `<p class="fa-sound-status" data-fa-sound-says>` +
      `${esc(t('friendAwards.soundsTranscriptLine', { text: sound.transcript }))}</p>`
    : '';
  if (sound.labels.length === 0) return says;
  return (
    says +
    `<p class="fa-sound-status" data-fa-sound-label="ready">` +
    `${esc(t('friendAwards.soundsLabelsLine', { labels: sound.labels.join(', ') }))}</p>`
  );
}

/** The inline rename form that replaces a row's name while it is being edited. */
export function userSoundRenameHtml(sound: UserSoundView, value = sound.name): string {
  return (
    `<span class="fa-sound-rename" data-sound-rename-form="${sound.id}">` +
    `<input type="text" class="fa-sound-rename-input" maxlength="${USER_SOUND_NAME_MAX}" ` +
    `value="${esc(value)}" aria-label="${esc(t('friendAwards.soundsNamePlaceholder'))}" />` +
    `<button type="button" class="btn btn-secondary" data-sound-rename-save="${sound.id}">${esc(t('friendAwards.soundsRenameSave'))}</button>` +
    `</span>`
  );
}

export function userSoundRowHtml(sound: UserSoundView): string {
  const name = sound.name || t('friendAwards.soundsUntitled');
  return (
    `<div class="fa-sound-row" data-sound-id="${sound.id}">` +
    `<div class="fa-sound-main">` +
    `<span class="fa-sound-name">${esc(name)}</span> ` +
    `<span class="fa-sound-len">${esc(t('friendAwards.soundsSeconds', { seconds: clipSecondsText(sound.seconds) }))}</span>` +
    statusHtml(sound) +
    `</div>` +
    `<div class="fa-sound-actions">` +
    `<button type="button" class="btn btn-secondary" data-sound-play="${sound.id}">${esc(t('friendAwards.soundsPlay'))}</button>` +
    `<button type="button" class="btn btn-secondary" data-sound-rename="${sound.id}">${esc(t('friendAwards.soundsRename'))}</button>` +
    `<button type="button" class="btn btn-secondary" data-sound-delete="${sound.id}">${esc(t('friendAwards.soundsDelete'))}</button>` +
    `</div></div>`
  );
}
