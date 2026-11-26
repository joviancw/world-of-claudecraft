<!-- Local guidance for the Friend Awards hub subsystem. No em dashes, en dashes, or emojis. -->

# Friend Awards hub (`src/ui/friend_awards/`)

One hub controller, two hosts. The website view (`#friend-awards-view` in
`index.html` and `play.html`) and the in-game Book of Deeds "Friend Awards" rail
tab (`src/ui/deeds_window.ts`) mount the very same five tabs: Browse, My
creations, Earned, Given out, Available to earn.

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
- `catalog_cards.ts`: card HTML and detail payloads shared by the tabs.
- `web_host.ts`: sources built from the REST `Api` (website, first character is
  the giver, portrait uploader mounted above the create form).
- `game_host.ts`: sources taken from `IWorld` (`customAwards`,
  `customAwardTemplates`; both are `null` offline, which hides the tab).

## Rules
- New tab or behavior goes in a sibling painter module, never into `hub.ts`.
- Sources are the `CustomAwardsSource` / `CustomAwardTemplatesSource` facets in
  `src/world_api/deeds.ts`; a new read is added there and implemented in the
  REST clients under `src/net/`, not fetched ad hoc in a painter.
- Wire click handlers on a node the painter just created, never on the long-lived
  panel (a repaint would stack duplicate handlers).
- The in-game window keeps the hub root DETACHED between repaints (its subtree is
  wiped on every render) and re-attaches it; keep the hub free of window state.
- Tests: `tests/friend_awards_hub.test.ts`.
