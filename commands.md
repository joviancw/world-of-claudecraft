# Operator commands (private realm)

**LAN game URL (API + website when served from the game server):** `https://192.168.86.20:8787`

Set this once per shell when building installers or native shells that must talk to your box:

```bash
export WOC_LAN_ORIGIN=https://192.168.86.20:8787
```

HTTPS on `:8787` needs a local cert (one time):

```bash
npm run dev:cert
```

In `.env`: `WOC_DEV_TLS=1`, plus whatever else your realm needs (`DATABASE_URL`, `PRIVATE_REALM=1`, `WEB_PLAY_GATE=1`, ...). Restart after edits.

```bash
pnpm run server
```

Open the site at `https://192.168.86.20:8787` (accept the browser warning once on each device).

## Build client downloads (desktop installers)

Build on the OS you need (Windows installer on Windows, etc.). **Pack** is fast and unpacked; **build** produces the installers under `release/`.

Linux example (quick smoke, unpacked app):

```bash
export WOC_LAN_ORIGIN=https://192.168.86.20:8787
VITE_DESKTOP_API_ORIGIN="$WOC_LAN_ORIGIN" \
VITE_DESKTOP_LOGIN_ORIGIN="$WOC_LAN_ORIGIN" \
npm run electron:pack
```

Linux example (full website-channel installers in `release/`):

```bash
export WOC_LAN_ORIGIN=https://192.168.86.20:8787
VITE_DESKTOP_API_ORIGIN="$WOC_LAN_ORIGIN" \
VITE_DESKTOP_LOGIN_ORIGIN="$WOC_LAN_ORIGIN" \
npm run electron:build
```

Artifacts are named like `world-of-claudecraft-<version>-linux-x86_64.AppImage` (also `-mac-universal.dmg`, `-win-x64.exe` on their hosts). Hand them to players on the LAN; the baked API origin is your `WOC_LAN_ORIGIN`, not production.

### Desktop auto-update (updates service)

Production installs talk to **`https://updates.worldofclaudecraft.com/desktop`** (`package.json` → `build.publish`). CI uploads installers plus `latest-*.yml` (production API origin) or `dev-*.yml` (any other origin). Details: `docs/desktop-release.md`.

When you bake **`VITE_DESKTOP_API_ORIGIN="$WOC_LAN_ORIGIN"`** (not `https://worldofclaudecraft.com`):

- The packaged app checks **`$WOC_LAN_ORIGIN/desktop`** for updates (derived at build time; `package.json` keeps the production CDN URL for official builds only), on the **`dev`** feed (`dev-linux.yml`, `dev-mac.yml`, `dev.yml`), not `latest`.
- Override the feed base with **`WOC_DESKTOP_UPDATE_URL`** when the installers live on a different host or path.
- The updater **refuses** any feed entry whose `wocApiOrigin` stamp does not match your LAN origin, so production artifacts on the public CDN will not apply to your LAN build.
- Nothing in the game server on `:8787` serves Electron updates today. For a private LAN party, **hand out a new AppImage/installer** when you bump `version` in `package.json` and rebuild, unless you host `release/` (feed yml plus installers) under `/desktop` on your realm yourself.

`npm run electron:build` still writes feed files under `release/` (for example `dev-linux.yml`) next to the installers.

Optional: run the desktop app against the live dev server without packing:

```bash
export WOC_LAN_ORIGIN=https://192.168.86.20:8787
VITE_DESKTOP_API_ORIGIN="$WOC_LAN_ORIGIN" npm run electron:dev
```

## Build native mobile shells (Capacitor)

Same API origin baked into the WebView bundle:

```bash
export WOC_LAN_ORIGIN=https://192.168.86.20:8787
VITE_API_ORIGIN="$WOC_LAN_ORIGIN" npm run native:sync
npm run native:open:android   # or native:open:ios
```

Then build/sign in Android Studio or Xcode.

## Build browser client (served from the game server)

When players load the game from `https://192.168.86.20:8787`, rebuild static assets after client changes:

```bash
npm run build
```

Restart `pnpm run server` so it serves the new `dist/`. For day-to-day UI work instead of full rebuilds, use `npm run dev` on your dev machine (proxies API to `:8787`); LAN guests still use the URL above unless you proxy Vite too.

## Website play unlock countdown

Requires `WEB_PLAY_GATE=1` on the **game server** (restart after setting) and `DATABASE_URL` in `.env`.

**Start countdown:**

```bash
npm run admin:web-play-countdown
```

Non-interactive:

```bash
npm run admin:web-play-countdown -- --seconds 600
```

**Reset countdown** (clear scheduled unlock; site goes back to awards-only, Play still hidden):

```bash
npm run admin:web-play-reset
```

Browsers sync from `GET /api/status`. The last 5 seconds show a large centered 5, 4, 3, 2, 1 on the website, then **GO!** when play unlocks.

## Revoke a friend award

```bash
npm run admin:revoke-award
```