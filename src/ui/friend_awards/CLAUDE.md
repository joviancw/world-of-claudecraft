<!-- Local guidance for the Friend Awards hub subsystem. No em dashes, en dashes, or emojis. -->

# Friend Awards hub (`src/ui/friend_awards/`)

One hub controller, two hosts. The website view (`#friend-awards-view` in
`index.html` and `play.html`) and the in-game Book of Deeds "Friend Awards" rail
tab (`src/ui/deeds_window.ts`) mount the very same tabs: Browse, My
creations, Earned, Given out, Available to earn, and My sounds (`sounds.ts`):
record or upload a clip of up to 10 seconds, rename it later, and read the
transcript the server made of it; the award sound picker prefers these clips. A host enables
the tab by carrying a `userSounds` source (`friendAwardsShellHtml({ sounds: true })`):
the website builds one from the REST client, the in-game host reads `IWorld.userSounds`
(online `ClientWorld` only; the offline `Sim` has none, so the tab is absent there).

## Layout
- `host.ts`: `FriendAwardsHubHost`, the only seam. The hub never knows where it is
  mounted: it asks the host for the signed-in session (templates + awards sources
  + giver name), the public catalog, and tells it when an award was issued.
- `hub.ts`: `FriendAwardsHub`, tab switching and per-tab paint dispatch. Tabs and
  panels are found by `data-fa-tab` / `data-fa-panel`, so the static website
  markup and the generated in-game shell (`shell.ts`) are interchangeable. All
  state is per instance.
- `browse.ts`, `lists.ts`, `authored.ts`: one painter per tab (`authored.ts` owns
  create, issue, edit, and the alert-clip status poll; its disposer stops the poll).
  Every poller in this directory (clip status, catalog badges, My sounds, the live Earned and
  Given lists) goes through `startPendingPoll` (`pending_poll.ts`, pure core
  `pending_poll_core.ts`): failed reads retry, hidden panels pause, and focus or visibility
  wakes it. Never hand-roll a `setInterval` or a capped retry here: that is the "stale until I
  click off and back" bug.
- `sounds.ts` + `sounds_view_core.ts` + `sound_recorder.ts` / `sound_recorder_core.ts`:
  the My sounds tab, its pure row/error view, and the MediaRecorder capture with its
  pure container/time rules. REST client: `src/net/friend_award_user_sounds_client.ts`.
- `catalog_cards.ts`: card HTML and detail payloads shared by the tabs.
- `web_host.ts`: sources built from the REST `Api` (website, first character is
  the giver, portrait uploader mounted above the create form).
- `game_host.ts`: sources taken from `IWorld` (`customAwards`,
  `customAwardTemplates`, `userSounds`; all `null` offline, which hides the tab).

## Rules
- New tab or behavior goes in a sibling painter module, never into `hub.ts`.
- Sources are the `CustomAwardsSource` / `CustomAwardTemplatesSource` facets in
  `src/world_api/deeds.ts`; a new read is added there and implemented in the
  REST clients under `src/net/`, not fetched ad hoc in a painter.
- Wire click handlers on a node the painter just created, never on the long-lived
  panel (a repaint would stack duplicate handlers).
- The in-game window keeps the hub root DETACHED between repaints (its subtree is
  wiped on every render) and re-attaches it; keep the hub free of window state.
- Tests: `tests/friend_awards_hub.test.ts`, `tests/friend_awards_sounds.test.ts`,
  `tests/deeds_window_friend_awards_sounds.test.ts` (the in-game mount).
