// Website client for a player's own award clips (server/friend_award_user_sound_routes.ts):
// list mine, upload (a file or a microphone recording), delete. Every failure resolves to
// a value (null / a failure code), never a throw, so the painter stays simple.

import { apiUrl } from '../client_origin';
import {
  cleanUserSoundTranscript,
  parseUserSoundLabelStatus,
  type UserSoundUploadFailure,
  type UserSoundView,
} from '../sim/friend_award_user_sound_rules';
import type { UserSoundsSource } from '../world_api/deeds';

// The source contract lives on the IWorld seam (src/world_api/deeds.ts); re-exported here
// for the callers that build one.
export type { UserSoundsSource, UserSoundUploadResult } from '../world_api/deeds';

export interface UserSoundsAuth {
  base: string;
  token: string;
}

export function parseUserSound(raw: unknown): UserSoundView | null {
  const r = raw as Record<string, unknown> | null;
  if (
    !r ||
    typeof r.id !== 'number' ||
    typeof r.name !== 'string' ||
    typeof r.seconds !== 'number' ||
    typeof r.audioUrl !== 'string'
  ) {
    return null;
  }
  return {
    id: r.id,
    name: r.name,
    seconds: r.seconds,
    labelStatus: parseUserSoundLabelStatus(r.labelStatus),
    labels: Array.isArray(r.labels)
      ? r.labels.filter((l): l is string => typeof l === 'string')
      : [],
    transcript: cleanUserSoundTranscript(r.transcript),
    audioUrl: r.audioUrl,
  };
}

export function uploadFailureFromResponse(status: number, code: unknown): UserSoundUploadFailure {
  if (status === 413 || code === 'friend_award.sound_too_large') return 'too_large';
  if (code === 'friend_award.sound_too_long') return 'too_long';
  if (code === 'friend_award.sound_invalid') return 'invalid';
  return 'failed';
}

export function userSoundsClient(
  auth: () => UserSoundsAuth,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
): UserSoundsSource {
  const headers = (a: UserSoundsAuth) => ({ Authorization: `Bearer ${a.token}` });
  return {
    get base() {
      return auth().base;
    },
    async list() {
      const a = auth();
      try {
        const res = await fetchImpl(apiUrl('/api/friend-awards/user-sounds', a.base), {
          headers: headers(a),
        });
        if (!res.ok) return null;
        const body = (await res.json()) as { sounds?: unknown };
        if (!Array.isArray(body.sounds)) return null;
        return body.sounds.flatMap((s) => {
          const view = parseUserSound(s);
          return view ? [view] : [];
        });
      } catch {
        return null;
      }
    },
    async upload(clip, name) {
      const a = auth();
      const qs = name ? `?name=${encodeURIComponent(name)}` : '';
      try {
        const res = await fetchImpl(apiUrl(`/api/friend-awards/user-sounds${qs}`, a.base), {
          method: 'POST',
          headers: { ...headers(a), 'Content-Type': 'application/octet-stream' },
          body: clip,
        });
        const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        if (res.ok) {
          const sound = parseUserSound(body.sound);
          if (sound) return { ok: true, sound };
        }
        return { ok: false, reason: uploadFailureFromResponse(res.status, body.code) };
      } catch {
        return { ok: false, reason: 'failed' };
      }
    },
    async remove(id) {
      const a = auth();
      try {
        const res = await fetchImpl(apiUrl(`/api/friend-awards/user-sounds?id=${id}`, a.base), {
          method: 'DELETE',
          headers: headers(a),
        });
        return res.ok;
      } catch {
        return false;
      }
    },
    async rename(id, name) {
      const a = auth();
      const qs = `?id=${id}&name=${encodeURIComponent(name)}`;
      try {
        const res = await fetchImpl(apiUrl(`/api/friend-awards/user-sounds${qs}`, a.base), {
          method: 'PATCH',
          headers: headers(a),
        });
        if (!res.ok) return null;
        const body = (await res.json()) as { name?: unknown };
        return typeof body.name === 'string' ? body.name : null;
      } catch {
        return null;
      }
    },
  };
}
