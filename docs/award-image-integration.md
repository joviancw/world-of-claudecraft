# Friend award images (Windows Award Image service)

Friend award templates can get one AI-generated portrait image each, produced by an
optional Windows GPU machine running the Award Image API v1 (`openapi.json` at the
repo root is the contract). Linux stays authoritative: creating, presenting, and
issuing an award never waits on Windows. The image is fetched later, validated,
stored in Postgres, and swapped in for the golden crest placeholder.

## Flow

1. A player creates an award template (`POST /api/custom-award-templates`).
2. In the same database transaction as the template insert, one row is queued in
   `friend_award_image_requests` (state `waiting`) and the template is marked
   `image_status = 'pending'`. The response returns immediately.
3. Every surface shows the crest placeholder while pending: the reveal, the detail
   dialog, catalog cards, and the Earned and Given list rows.
4. The in-process worker (`server/award_image_worker.ts`) checks the service's health,
   then submits the job, polls it, and downloads the PNG to a temp file under a size cap.
5. The worker validates the content type, the PNG structure (every chunk CRC, the
   header, and the image data), the SHA-256 against the job metadata, the dimensions,
   and portrait orientation.
6. In one transaction it stores the bytes in `friend_award_images`, marks the request
   `stored`, and points the template at it (`image_status = 'ready'`). The public
   catalog cache is busted.
7. The worker acknowledges the job to Windows only after the image is stored locally.
   A failed acknowledgement is retried on its own and never re-downloads.
8. The client's existing polls (catalog cards, My creations, and the live Earned and
   Given lists) replace the crest with the image in place. No new notification is sent.

Rules:
- One image per award template, shared by every grant of it.
- No regeneration, no regenerate UI, and no backfill. Templates created before the
  service was configured keep `image_status = 'none'` and their existing look.
- Editing a template's title or description does not regenerate its image.
- An award with an empty description sends its title as the description, because
  the contract requires at least one character.
- `award_id` sent to Windows is `woc:<realm>:template:<id>`.

Local request states: `waiting`, `submitted`, `remote_queued`, `remote_running`,
`downloading`, `stored`, `ack_pending`, `completed`, `failed`.

## Configuration

Set these in the server's `.env`. For the Docker deploy they are already forwarded by
the `game` service's environment block in `docker-compose.yml`.

| Variable | Default | Meaning |
|---|---|---|
| `AWARD_IMAGE_SERVICE_URL` | unset (off) | Bare origin of the Windows service, e.g. `http://192.168.86.27:8765`. Scheme, host, and port only: no path, query, or credentials. |
| `AWARD_IMAGE_API_KEY` | unset | Bearer key shared with the Windows service. Never commit it. |
| `AWARD_IMAGE_ENABLED` | on when the URL is set | `0` turns the feature off without removing the URL. |
| `AWARD_IMAGE_CONNECT_TIMEOUT_MS` | `3000` | TCP (and TLS) connect timeout. |
| `AWARD_IMAGE_RESPONSE_TIMEOUT_MS` | `10000` | Whole-request timeout for JSON calls. |
| `AWARD_IMAGE_DOWNLOAD_TIMEOUT_MS` | `60000` | Whole-request timeout for the image download. |
| `AWARD_IMAGE_HEALTH_INTERVAL_MS` | `30000` | Health re-check while online. |
| `AWARD_IMAGE_POLL_INTERVAL_MS` | `5000` | Active job poll interval (stretched for deep remote queues, capped at 60 s). |
| `AWARD_IMAGE_RETRY_INITIAL_MS` | `15000` | First offline retry. |
| `AWARD_IMAGE_RETRY_MAX_MS` | `300000` | Offline retry ceiling (5 minutes). |
| `AWARD_IMAGE_MAX_DOWNLOAD_BYTES` | `16777216` | Download size cap (16 MiB). |
| `AWARD_IMAGE_TEMP_DIR` | `<os tmpdir>/woc-award-images` | Where partial downloads land (mode 0600, removed after use). |

With the URL unset, award creation behaves exactly as before and nothing is queued.
With the URL set but the key missing or the URL malformed, requests still queue, and
the admin page shows the problem until it is fixed.

## Retry and failure behavior

- **Offline service** (connection refused, a timeout, or a 500, 502, 503, or 504):
  requests wait indefinitely. Health checks back off exponentially from
  `AWARD_IMAGE_RETRY_INITIAL_MS` to `AWARD_IMAGE_RETRY_MAX_MS`, with jitter in the
  50 to 100% range. When the service returns, the worker handles one job at a time,
  so it never floods Windows.
- **Same request on every retry:** each retry sends the same UUID and an identical
  payload. Windows answers a duplicate with 200, and nothing is generated twice.
- **Health says `accepting_jobs: false`:** new submissions are held. Jobs already
  submitted keep polling.
- **Job lost on Windows (404):** if no image is stored locally, the worker resubmits
  under the same UUID. It never resubmits a job that is already stored.
- **401 (bad key):** the worker pauses for `AWARD_IMAGE_RETRY_MAX_MS` and the admin
  page shows `unauthorized`. There is no tight retry loop.
- **Permanent failures:** the request fails and the template goes to
  `image_status = 'failed'`, which shows the existing look with no image. These are:
  - a 422 validation error;
  - a 409 request-id conflict;
  - a remote generation failure;
  - an image rejected repeatedly as invalid or checksum-mismatched (bounded by
    `MAX_PROTOCOL_FAILURES`);
  - an image that is not portrait.
- **Crash recovery:** a worker that crashes mid-step leaves a lease that expires, and
  the job is picked up again. A crash after storing but before acknowledging resumes
  at the acknowledgement.

## Security

- **The key stays on the server.** It is read only by the server, sent only in the
  `Authorization: Bearer` header, and never logged. It is never put in a URL and never
  sent to browsers. The admin readout shows connectivity, counts, and error codes
  only.
- **One host only.** The client connects only to the configured origin, never follows
  redirects (a 3xx is a protocol error), and never fetches a URL taken from a response.
- **Responses are checked.** Every response body is validated against the contract,
  JSON bodies are capped at 64 KiB, and downloads are capped and must be `image/png`.
- **TLS:** with an `https://` origin, certificates are verified (Node's default). The
  check is never disabled.
- **Players never see Windows URLs.** They only see the realm's own content-addressed
  path, `/api/friend-awards/images/<templateId>-<sha256 prefix>.png`. It is served
  from Postgres with immutable caching and `nosniff`, and the client accepts no other
  image URL.
- **Network:** the Windows service is reached over plain HTTP on the LAN by default.
  Prefer HTTPS or a firewall rule that limits port 8765 on the Windows machine to this
  Linux host.

## Storage, migration, and backups

The schema is additive and applied automatically at boot as part of the custom award
templates migration (`server/award_image_requests_db.ts` `AWARD_IMAGE_SCHEMA`). It
adds the following, and nothing is dropped or rewritten:
- the `friend_award_image_requests` table (the durable queue);
- the `friend_award_images` table (PNG bytes as BYTEA, like account portraits);
- the `image_status`, `image_request_id`, and `image_sha256` columns on
  `custom_award_templates`.

Back up the database before the first boot on a new version:

```bash
docker exec eastbrook-db pg_dump -U eastbrook -Fc eastbrook > ~/backups/eastbrook-pre-award-images-$(date -u +%Y%m%dT%H%M%SZ).dump
```

Because images live in Postgres, the nightly `pg_dump` (DEPLOY.md, "Backups") already
includes them. Deleting an award template keeps its stored image and request row (the
request's `template_id` becomes NULL).

## Startup

The worker starts with the game server (`server/main.ts`) and logs under the
`[award-image]` prefix. On start it removes leftover `*.part` files it owns in the temp
directory, then resumes the queue from the database.

## Rollback

- **Feature off:** set `AWARD_IMAGE_ENABLED=0`, or unset `AWARD_IMAGE_SERVICE_URL`, and
  restart. Pending requests stay queued, untouched. Stored images keep being served.
- **Code rollback:** the older server ignores the new tables and columns, so no schema
  rollback is needed. Do not drop the tables: they hold the generated images.

## Admin

Operations, Award images (`/admin/api/award-images`, permission `ops.perf`) shows:
- the service state (online, offline, auth failed, misconfigured, or disabled);
- the last health snapshot;
- per-state queue counts;
- the most recent errors.

It never shows the key or the service URL.

## Testing

Automated (no Windows machine needed):
- `tests/server/award_image_worker.test.ts`: the worker against a mock Windows service
  (`tests/server/helpers/mock_award_image_service.ts`, real HTTP on localhost with
  fault injection) and an in-memory queue. It covers:
  - creation while online and while offline;
  - the placeholder state, and recovery after a restart;
  - automatic submission when the service returns, and long remote queues;
  - storage and acknowledgement, and duplicate prevention;
  - interruptions during submission and during download;
  - invalid images and checksum mismatches;
  - a crash between storing and acknowledging;
  - authentication errors and permanent failures;
  - images staying available after Windows shuts down.
- `tests/award_image_pg_integration.test.ts`: the same worker on the real SQL, gated
  on `TEST_DATABASE_URL` (it creates and drops its own database). It covers:
  - migration idempotence and the transactional create;
  - one request per award;
  - `FOR UPDATE SKIP LOCKED` claims and lease conditioning;
  - end-to-end storage, and retention after an award is deleted.
- `tests/server/award_image_client.test.ts`, `award_image_png.test.ts`,
  `award_image_protocol.test.ts`, `friend_award_image_routes.test.ts`, and
  `tests/friend_award_art.test.ts`: the client, the validators, the image route, and
  the UI placeholder swap.
- `tests/server/custom_awards_routes.test.ts`: create still answers immediately, and
  nothing changes when the service is unset (existing awards and notifications are
  preserved).

Cross-machine end to end (needs the Windows service running):
1. Set `AWARD_IMAGE_SERVICE_URL` and `AWARD_IMAGE_API_KEY` in `.env`, then run
   `npm run server`.
2. Check the Award images admin page shows `online`.
3. Create an award template. Confirm the crest shows at once, then the image replaces
   it, and the request reaches `completed`.
4. Stop the Windows service. Create another award and confirm it is listed as waiting.
   Start the service again and confirm the new award completes without intervention.
5. Stop the Windows service again. Confirm previously generated images still load.
