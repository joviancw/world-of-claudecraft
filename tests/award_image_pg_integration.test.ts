// Real-Postgres coverage for the award image queue: the migration's idempotence, the
// template insert and image request committing in one transaction, one request per
// award, FOR UPDATE SKIP LOCKED claims, lease-conditioned write-backs, and the real
// worker driving the real SQL against the mock Windows service end to end.
//
// Gate: TEST_DATABASE_URL (an admin URL on the dev Postgres from npm run db:up). The
// suite creates and drops its own database and never touches the database the URL
// points at. Pattern: tests/realm_motd_pg_integration.test.ts.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAwardImageClient } from '../server/award_image_client';
import { parseAwardImageConfig } from '../server/award_image_config';
import {
  awardImageQueueStore,
  enqueueAwardImageRequest,
  getTemplateAwardImage,
  newAwardImageRequestId,
} from '../server/award_image_requests_db';
import { AwardImageWorker } from '../server/award_image_worker';
import {
  CUSTOM_AWARD_TEMPLATES_SCHEMA,
  CUSTOM_AWARD_TEMPLATES_SCHEMA_MIGRATION,
  customAwardTemplatesStore,
} from '../server/custom_award_templates_db';
import { MockAwardImageService } from './server/helpers/mock_award_image_service';

const ADMIN_URL = process.env.TEST_DATABASE_URL;
const VERIFY_DB = 'wocc_award_image_verify';
const REALM = 'pgtest';
const KEY = 'pg-integration-key-0123456789abcdef';

function verifyUrl(admin: string): string {
  const u = new URL(admin);
  u.pathname = `/${VERIFY_DB}`;
  return u.toString();
}

const describeDb = ADMIN_URL ? describe : describe.skip;

describeDb('award image queue against real Postgres', () => {
  let admin: Pool;
  let pool: Pool;
  let characterId: number;
  let titleN = 0;

  beforeAll(async () => {
    admin = new Pool({ connectionString: ADMIN_URL, max: 2 });
    const own = new URL(ADMIN_URL as string).pathname.replace(/^\//, '');
    expect(own).not.toBe(VERIFY_DB);
    await admin.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [VERIFY_DB],
    );
    await admin.query(`DROP DATABASE IF EXISTS ${VERIFY_DB}`);
    await admin.query(`CREATE DATABASE ${VERIFY_DB}`);
    pool = new Pool({ connectionString: verifyUrl(ADMIN_URL as string), max: 8 });
    // Minimal stand-ins for the tables the template SQL joins (the real ones come
    // from db.ts SCHEMA, applied first at boot).
    await pool.query(`
      CREATE TABLE characters (id SERIAL PRIMARY KEY, realm TEXT NOT NULL, account_id INT NOT NULL, name TEXT NOT NULL);
      CREATE TABLE custom_awards (
        id BIGSERIAL PRIMARY KEY, template_id BIGINT, rejected BOOLEAN NOT NULL DEFAULT false,
        recipient_character_id INT, visibility TEXT, hidden BOOLEAN NOT NULL DEFAULT false,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now());`);
    characterId = (
      await pool.query<{ id: number }>(
        `INSERT INTO characters (realm, account_id, name) VALUES ($1, 1, 'Giver') RETURNING id`,
        [REALM],
      )
    ).rows[0].id;
    await pool.query(CUSTOM_AWARD_TEMPLATES_SCHEMA);
    await pool.query(CUSTOM_AWARD_TEMPLATES_SCHEMA_MIGRATION);
  }, 120_000);

  afterAll(async () => {
    await pool?.end().catch(() => {});
    if (admin) {
      await admin
        .query(
          `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
          [VERIFY_DB],
        )
        .catch(() => {});
      await admin.query(`DROP DATABASE IF EXISTS ${VERIFY_DB}`).catch(() => {});
      await admin.end().catch(() => {});
    }
  }, 30_000);

  const templates = () => customAwardTemplatesStore(() => pool, REALM);

  async function createTemplate(withImage: boolean, description = 'A deed worth an award.') {
    const title = `Award ${++titleN}`;
    const r = await templates().create(
      characterId,
      title,
      title.toLowerCase(),
      description,
      true,
      null,
      'full',
      1000,
      withImage ? { imageRequestId: newAwardImageRequestId() } : undefined,
    );
    if (r.kind !== 'ok') throw new Error(`create failed: ${r.kind}`);
    return r.id;
  }

  async function template(id: number) {
    const { rows } = await pool.query(
      'SELECT image_status, image_request_id, image_sha256 FROM custom_award_templates WHERE id = $1',
      [id],
    );
    return rows[0];
  }

  async function request(templateId: number) {
    const { rows } = await pool.query('SELECT * FROM friend_award_image_requests WHERE template_id = $1', [
      templateId,
    ]);
    return rows[0];
  }

  async function clearQueue() {
    await pool.query(
      `UPDATE friend_award_image_requests SET local_status = 'completed' WHERE local_status NOT IN ('completed', 'failed')`,
    );
  }

  it('re-applies the migration cleanly over populated tables', async () => {
    const id = await createTemplate(true);
    await pool.query(CUSTOM_AWARD_TEMPLATES_SCHEMA);
    await pool.query(CUSTOM_AWARD_TEMPLATES_SCHEMA_MIGRATION);
    await pool.query(CUSTOM_AWARD_TEMPLATES_SCHEMA_MIGRATION);
    expect((await template(id)).image_status).toBe('pending');
    await expect(
      pool.query(`UPDATE friend_award_image_requests SET local_status = 'bogus' WHERE template_id = $1`, [id]),
    ).rejects.toThrow(/check/i);
    await clearQueue();
  });

  it('commits the template and its image request together, and only one per award', async () => {
    const id = await createTemplate(true);
    const t = await template(id);
    const r = await request(id);
    expect(t.image_status).toBe('pending');
    expect(r.request_id).toBe(t.image_request_id);
    expect(r.local_status).toBe('waiting');
    expect(r.award_ref).toBe(`woc:${REALM}:template:${id}`);
    const listed = (await templates().listForAccount(1)).find((row) => row.id === id);
    expect(listed?.image).toEqual({ imagePending: true });

    const again = await enqueueAwardImageRequest(pool, {
      realm: REALM,
      templateId: id,
      requestId: newAwardImageRequestId(),
      title: 'x',
      description: 'y',
    });
    expect(again).toBe(false);
    const { rows } = await pool.query('SELECT count(*)::int AS n FROM friend_award_image_requests WHERE template_id = $1', [id]);
    expect(rows[0].n).toBe(1);

    // Without the service configured nothing is queued and the template keeps 'none'.
    const plain = await createTemplate(false);
    expect((await template(plain)).image_status).toBe('none');
    expect(await request(plain)).toBeUndefined();
    await clearQueue();
  });

  it('hands each due job to exactly one of several concurrent workers', async () => {
    const ids = [await createTemplate(true), await createTemplate(true), await createTemplate(true)];
    const a = awardImageQueueStore(() => pool, REALM);
    const b = awardImageQueueStore(() => pool, REALM);
    const claims = await Promise.all(
      Array.from({ length: 8 }, (_, i) => (i % 2 ? a : b).claimDue(60_000, true)),
    );
    const got = claims.filter((c) => c !== null).map((c) => c?.templateId);
    expect(got.sort()).toEqual([...ids].sort());
    expect(await a.claimDue(60_000, true)).toBeNull();
    await clearQueue();
  });

  it('conditions every write-back on the lease, and recovers expired leases', async () => {
    const id = await createTemplate(true);
    const store = awardImageQueueStore(() => pool, REALM);
    const first = await store.claimDue(1_000, true);
    expect(first?.templateId).toBe(id);
    const forged = { ...(first as NonNullable<typeof first>), leaseToken: newAwardImageRequestId() };
    expect((await store.update(forged, { localStatus: 'submitted', delayMs: 0 })).updated).toBe(false);
    expect(await store.claimDue(1_000, true)).toBeNull(); // still leased

    await new Promise((r) => setTimeout(r, 1_200));
    const second = await store.claimDue(60_000, true);
    expect(second?.id).toBe(first?.id);
    // The crashed worker's stale token can no longer write.
    expect((await store.update(first as NonNullable<typeof first>, { localStatus: 'failed', delayMs: 0 })).updated).toBe(false);
    expect(
      await store.storeImage(first as NonNullable<typeof first>, { png: Buffer.from('x'), sha256: 'a'.repeat(64), width: 1, height: 2 }, 1),
    ).toBe(false);
    expect((await template(id)).image_status).toBe('pending');
    expect((await store.update(second as NonNullable<typeof second>, { localStatus: 'submitted', delayMs: 0 })).updated).toBe(true);
    await clearQueue();
  }, 20_000);

  describe('the worker end to end with the mock Windows service', () => {
    let mock: MockAwardImageService;
    let tempDir: string;

    beforeAll(async () => {
      mock = new MockAwardImageService(KEY);
      await mock.start();
      tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'award-image-pg-'));
    });

    afterAll(async () => {
      await mock?.stop();
      fs.rmSync(tempDir, { recursive: true, force: true });
    });

    function worker() {
      const cfg = parseAwardImageConfig({
        AWARD_IMAGE_SERVICE_URL: mock.origin,
        AWARD_IMAGE_API_KEY: KEY,
        AWARD_IMAGE_TEMP_DIR: tempDir,
        AWARD_IMAGE_POLL_INTERVAL_MS: '250',
        AWARD_IMAGE_HEALTH_INTERVAL_MS: '1000',
        AWARD_IMAGE_RETRY_INITIAL_MS: '1000',
        AWARD_IMAGE_RETRY_MAX_MS: '2000',
      });
      return new AwardImageWorker({
        config: cfg,
        store: awardImageQueueStore(() => pool, REALM),
        client: createAwardImageClient(cfg),
        log: () => {},
      });
    }

    async function driveUntil(w: AwardImageWorker, done: () => Promise<boolean>, ms = 20_000) {
      const end = Date.now() + ms;
      while (!(await done()) && Date.now() < end) {
        const wait = await w.runOnce();
        await new Promise((r) => setTimeout(r, Math.min(wait, 250)));
      }
    }

    it('stores the image in Postgres, acknowledges, and keeps serving it after Windows stops', async () => {
      const id = await createTemplate(true, '');
      const w = worker();
      await driveUntil(w, async () => (await request(id))?.local_status === 'completed');
      const r = await request(id);
      expect(r.local_status).toBe('completed');
      expect(r.acknowledged_at).not.toBeNull();
      expect(mock.jobs.get(r.request_id)?.status).toBe('acknowledged');
      // An empty description was sent as the title (the contract needs one character).
      expect(mock.jobs.get(r.request_id)?.payload.description).toBe(mock.jobs.get(r.request_id)?.payload.title);

      const t = await template(id);
      expect(t.image_status).toBe('ready');
      const stored = await getTemplateAwardImage(pool, REALM, id);
      expect(stored?.sha256).toBe(t.image_sha256);
      expect(stored?.sha256).toBe(r.image_sha256);

      const catalog = (await templates().listCatalog(50, 0)).find((row) => row.id === id);
      expect(catalog?.image.imageUrl).toBe(`/api/friend-awards/images/${id}-${t.image_sha256.slice(0, 16)}.png`);

      await mock.stop();
      expect((await getTemplateAwardImage(pool, REALM, id))?.png.length).toBeGreaterThan(0);
      await mock.start();
    }, 30_000);

    it('marks the award failed on a permanent remote failure, leaving no image', async () => {
      mock.behavior.failJobs = true;
      const id = await createTemplate(true);
      const w = worker();
      await driveUntil(w, async () => (await request(id))?.local_status === 'failed');
      mock.behavior.failJobs = false;
      expect((await request(id)).last_error_code).toBe('generation_failed');
      expect((await template(id)).image_status).toBe('failed');
      expect(await getTemplateAwardImage(pool, REALM, id)).toBeNull();
      const listed = (await templates().listForAccount(1)).find((row) => row.id === id);
      expect(listed?.image).toEqual({});
    }, 30_000);

    it('keeps the stored image when its award is deleted', async () => {
      const id = await createTemplate(true);
      const w = worker();
      await driveUntil(w, async () => (await request(id))?.local_status === 'completed');
      const requestId = (await request(id)).request_id;
      await templates().delete(1, id);
      const { rows } = await pool.query(
        `SELECT r.template_id, i.sha256 FROM friend_award_image_requests r
         JOIN friend_award_images i ON i.request_id = r.request_id WHERE r.request_id = $1`,
        [requestId],
      );
      expect(rows[0].template_id).toBeNull();
      expect(rows[0].sha256).toMatch(/^[0-9a-f]{64}$/);
    }, 30_000);
  });
});
