// Player-made award clips (recorded or uploaded, 10 s max). The normalized mp3 is a
// few KB to ~150 KB, so it lives in the row (like account portraits): no file paths,
// included in database backups. List reads never select the audio column.

import type { Pool } from 'pg';
import {
  cleanUserSoundTranscript,
  parseUserSoundLabelStatus,
  type UserSoundLabelStatus,
} from '../src/sim/friend_award_user_sound_rules';

export const FRIEND_AWARD_USER_SOUNDS_SCHEMA = `
CREATE TABLE IF NOT EXISTS friend_award_user_sounds (
  id BIGSERIAL PRIMARY KEY,
  owner_account_id INT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL DEFAULT '',
  seconds REAL NOT NULL,
  mp3 BYTEA NOT NULL,
  label_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (label_status IN ('pending', 'ready', 'failed')),
  labels JSONB NOT NULL DEFAULT '[]'::jsonb,
  transcript TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE friend_award_user_sounds ADD COLUMN IF NOT EXISTS transcript TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS friend_award_user_sounds_owner_idx
  ON friend_award_user_sounds (owner_account_id, id DESC);
`;

export const INSERT_USER_SOUND_SQL = `
INSERT INTO friend_award_user_sounds (owner_account_id, name, seconds, mp3)
VALUES ($1, $2, $3, $4)
RETURNING id`;

export const LIST_USER_SOUNDS_SQL = `
SELECT id, name, seconds, label_status, labels, transcript,
       extract(epoch from created_at) * 1000 AS created_ms
FROM friend_award_user_sounds
WHERE owner_account_id = $1
ORDER BY id DESC`;

export const GET_USER_SOUND_AUDIO_SQL = `
SELECT mp3 FROM friend_award_user_sounds WHERE id = $1`;

export const SET_USER_SOUND_LABELS_SQL = `
UPDATE friend_award_user_sounds
SET label_status = $2, labels = $3::jsonb, transcript = $4 WHERE id = $1`;

export const RENAME_USER_SOUND_SQL = `
UPDATE friend_award_user_sounds SET name = $3 WHERE id = $1 AND owner_account_id = $2 RETURNING id`;

export const DELETE_USER_SOUND_SQL = `
DELETE FROM friend_award_user_sounds WHERE id = $1 AND owner_account_id = $2 RETURNING id`;

/** Every clip the picker may choose from: labelling finished (or gave up). */
export const LIST_USER_SOUND_PICK_CANDIDATES_SQL = `
SELECT id, name, labels, transcript FROM friend_award_user_sounds
WHERE label_status <> 'pending'
ORDER BY id`;

export const LIST_PENDING_USER_SOUND_IDS_SQL = `
SELECT id FROM friend_award_user_sounds WHERE label_status = 'pending' ORDER BY id LIMIT 200`;

export interface UserSoundRow {
  id: number;
  name: string;
  seconds: number;
  labelStatus: UserSoundLabelStatus;
  labels: string[];
  transcript: string;
  createdAt: number;
}

export interface UserSoundPickCandidate {
  id: number;
  name: string;
  labels: string[];
  transcript: string;
}

export interface FriendAwardUserSoundsStore {
  insert(ownerAccountId: number, name: string, seconds: number, mp3: Buffer): Promise<number>;
  listFor(ownerAccountId: number): Promise<UserSoundRow[]>;
  getAudio(id: number): Promise<Buffer | null>;
  setLabels(
    id: number,
    status: 'ready' | 'failed',
    labels: string[],
    transcript?: string,
  ): Promise<void>;
  remove(ownerAccountId: number, id: number): Promise<boolean>;
  rename(ownerAccountId: number, id: number, name: string): Promise<boolean>;
  listPickCandidates(): Promise<UserSoundPickCandidate[]>;
  listPendingIds(): Promise<number[]>;
}

export function parseLabels(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((l): l is string => typeof l === 'string')
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && l.length <= 60)
    .slice(0, 8);
}

const ensured = new WeakMap<Pool, Promise<void>>();

/** Create the table on first use (single-flight: concurrent first calls share one CREATE). The
 *  schema is owned by this module, not db.ts. A failed attempt is forgotten so the next call retries. */
function ensureSchema(pool: Pool): Promise<void> {
  let pending = ensured.get(pool);
  if (!pending) {
    pending = pool.query(FRIEND_AWARD_USER_SOUNDS_SCHEMA).then(() => undefined);
    ensured.set(pool, pending);
    pending.catch(() => ensured.delete(pool));
  }
  return pending;
}

export function createFriendAwardUserSoundsStore(getPool: () => Pool): FriendAwardUserSoundsStore {
  const pool = async (): Promise<Pool> => {
    const p = getPool();
    await ensureSchema(p);
    return p;
  };
  return {
    async insert(ownerAccountId, name, seconds, mp3) {
      const { rows } = await (await pool()).query(INSERT_USER_SOUND_SQL, [
        ownerAccountId,
        name,
        seconds,
        mp3,
      ]);
      return Number(rows[0].id);
    },
    async listFor(ownerAccountId) {
      const { rows } = await (await pool()).query(LIST_USER_SOUNDS_SQL, [ownerAccountId]);
      return rows.map((r) => ({
        id: Number(r.id),
        name: String(r.name ?? ''),
        seconds: Number(r.seconds),
        labelStatus: parseUserSoundLabelStatus(r.label_status),
        labels: parseLabels(r.labels),
        transcript: cleanUserSoundTranscript(r.transcript),
        createdAt: Number(r.created_ms),
      }));
    },
    async getAudio(id) {
      const { rows } = await (await pool()).query(GET_USER_SOUND_AUDIO_SQL, [id]);
      return rows[0]?.mp3 ? (rows[0].mp3 as Buffer) : null;
    },
    async setLabels(id, status, labels, transcript = '') {
      await (await pool()).query(SET_USER_SOUND_LABELS_SQL, [
        id,
        status,
        JSON.stringify(parseLabels(labels)),
        cleanUserSoundTranscript(transcript),
      ]);
    },
    async remove(ownerAccountId, id) {
      const { rows } = await (await pool()).query(DELETE_USER_SOUND_SQL, [id, ownerAccountId]);
      return rows.length > 0;
    },
    async rename(ownerAccountId, id, name) {
      const { rows } = await (await pool()).query(RENAME_USER_SOUND_SQL, [
        id,
        ownerAccountId,
        name,
      ]);
      return rows.length > 0;
    },
    async listPickCandidates() {
      const { rows } = await (await pool()).query(LIST_USER_SOUND_PICK_CANDIDATES_SQL);
      return rows.map((r) => ({
        id: Number(r.id),
        name: String(r.name ?? ''),
        labels: parseLabels(r.labels),
        transcript: cleanUserSoundTranscript(r.transcript),
      }));
    },
    async listPendingIds() {
      const { rows } = await (await pool()).query(LIST_PENDING_USER_SOUND_IDS_SQL);
      return rows.map((r) => Number(r.id));
    },
  };
}
