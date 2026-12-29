# Cockpit

SolidJS 2 frontend application for the Central dashboard, with TanStack Solid Start 2 providing file-based routing,
SSR, and server functions. TanStack Solid Start and Router are pinned to release candidates because their SolidJS 2
support has no stable release yet.

Cockpit code follows SolidJS 2 semantics: JSX props stay reactive, stores use draft-first updates, async data flows
through derived stores and `Loading`/`Errored` boundaries, mutations use actions with optimistic state, effects
separate tracked computation from imperative work, and component lifecycle cleanup uses `onSettled`.

Solid holds back signal writes made together with an action until the action is done. State that must show right away,
like a disabled submit button, needs `createOptimistic` inside of the action or a `flush()` before the action starts.

Async sources that are read during server rendering must not reject: Solid's stream renderer attaches its promise
handlers late, so a request that fails early would terminate the server process. Wrap the request in `toAsyncResult`
(`src/utils/asyncResult.ts`) and render it as `<Loading><ResultBoundary error={…}>…</ResultBoundary></Loading>`, with the
boundary inside of `Loading`. Tests named `*.ssr.test.tsx` run with Solid's server renderer in a Node environment
(`renderWithBlockedShell` in `src/testing/renderOnServer.tsx` reproduces the early failure).

Current primary routes:

- `/` for the overview dashboard
- `/finance/transactions` for income, expenses, transfers, and refunds
- `/finance/accounts` for financial account management
- `/jarvis` for the dedicated Jarvis workspace (not in the navigation yet)

## Jarvis Route

The `/jarvis` route is a browser-native voice HUD inspired by the linked Tkinter startup demo:

- Standby keeps the reactor rings and HUD alive while the voice system is armed.
- Listening and turn-processing drive a more aggressive animation state.
- Spoken reply playback feeds live output energy back into the center reactor, so the browser animation reacts to the streamed TTS audio.

## Layout

Pages are laid out mobile first:

- Every route wraps its content in `PageContent`, a scrollable vertical stack of sections that stays at a readable
  width (`max-w-6xl`) on wide screens.
- Content that sits side by side uses `Grid` (as many equal columns as fit, one column on phones) or its own small
  grid, such as the three KPIs on the transactions page. There is no page-wide column grid and no `col-span`.
- A `Section` takes the height of its content; pass `h-full` where sections in a row should line up.
- Inside a section, columns follow the section's width through container queries (`@md:`, `@4xl:`, ...), not the
  viewport, so a form looks the same in a narrow column on desktop and on a phone.

## Installable App

Cockpit is a progressive web app that opens in its own window without browser UI (`public/manifest.json`):

- iPhone and iPad: Safari, Share, "Add to Home Screen". Android: Chrome menu, "Install app". Desktop: install icon in the
  address bar of Chrome or Edge, or "Add to Dock" in Safari on macOS.
- Installation needs HTTPS (or `localhost`), which Tailscale Serve provides. The device must be connected to the tailnet.
- There is no service worker, so the app does not work offline and always shows the deployed version.
- The PNG icons and `favicon.ico` in `public/` are rendered from `public/icons/icon.svg` and `icon-maskable.svg` (more
  margin and no rounded corners, also used for `apple-touch-icon.png`). Render them again after changing the SVGs, for
  example on macOS with `sips -s format png -z 512 512 icon.svg --out icon-512.png`.
- `PageLayout` keeps content inside of the safe area. Overlays with `position: fixed` have to do this themselves.

## Keep Screen On

The "Keep screen on" switch at the bottom of the navigation stops the device from turning off its screen while Cockpit is
visible (Screen Wake Lock API). It is off by default and stored per device in `localStorage`.

- Browsers release the lock when the page is hidden; Cockpit requests it again when the page becomes visible.
- The switch shows "Blocked" and a warning icon if the device refuses the lock, for example to save battery.
- If the browser blocks `localStorage`, the switch works but does not remember the choice.
- It is hidden without browser support or HTTPS. Installed apps on iPhone and iPad need iOS/iPadOS 18.4.

## Styling

The cockpit uses a moulded glass look defined in `src/styles.css`:

- `--glass-*` tokens hold the translucent fills, rim lights and shadows for light and dark mode.
- `glass-panel` (sections, drawers) and `glass-control` (buttons, form fields) live in the `components` layer, so
  utilities on the same element (border width/colour, tints) still override them.
- In light mode, panels are nearly flat and controls are slightly recessed: the same white rim as the panels and a darker
  fill, which sets them apart. In dark mode, controls are raised.
- `glass-panel` blurs its backdrop. A `backdrop-filter` makes the panel the containing block of `position: fixed`
  descendants, so render overlays (dialogs, popovers) outside of panels, e.g. through a `Portal`.
- `glass-tray` is the recessed, unblurred content area that the panels float on.
- `glass-item` (navigation items) stays transparent and turns into a `glass-control` on hover or when its link is
  the current page (`aria-current="page"`).
- `glass-control` and `glass-item` show a `--color-focus` outline on keyboard focus (`:focus-visible`), so do not add
  `outline-none` to them.

The Jarvis HUD has no frame of its own: its grid fades out into the page, and its panels and controls use the same
glass components and theme colours as the rest of the cockpit.

## Run

From repository root:

```bash
pnpm nx run app-cockpit:start
```

Directly from `apps/cockpit`:

```bash
pnpm run start:dev
```

The standalone Vite server runs on port `5000` and expects the backend of the dev stack on `http://localhost:3010`.
The full dev stack (`pnpm dev`) serves Cockpit with HMR on port `3000`.

## Validate

From repository root:

```bash
pnpm nx run app-cockpit:format-check
pnpm nx run app-cockpit:typecheck
pnpm nx run app-cockpit:test
pnpm nx run app-cockpit:build
```

The tests do not hydrate server-rendered pages. After changes to `ResultBoundary` or its use, check by hand that Retry
works on a page whose first request failed on the server: start cockpit with an unreachable `BACKEND_BASE_URL`, open
`/finance/transactions`, start the backend and press Retry.

## Time Zones

The server always works in UTC, the browser in its own time zone. Code that depends on local time gets the time zone from
`useTimeZone` (`src/utils/datetime/`). It starts with UTC on a page that the server rendered and switches to the browser's
time zone right after hydration, so dates and data are corrected if the local day differs from the UTC day.

## Weather Widget

The weather widget module owns its loading contract:

- The route loader calls weather-module helpers for the initial widget data on the cockpit server.
- Widget refreshes continue through a TanStack Start server function, so browsers never call backend directly.
- Cockpit reads the backend weather API via `GET /api/v1/weather/current?lat=<latitude>&lon=<longitude>&timezone=<tz>`.
- The header shows when the backend got the data from the weather provider (`meta.fetchedAt`), in German.
- An open page refreshes the weather every 10 minutes, and right away when the user returns to the tab with older data.
- Configure the backend base URL on the cockpit server with `BACKEND_BASE_URL` (runtime) or `VITE_BACKEND_API_BASE_URL` (build-time fallback).

If neither is set, cockpit uses `http://localhost:3010` as the local orchestrator default. Other runtimes should set `BACKEND_BASE_URL` explicitly instead of relying on endpoint probing.

Errors and traces go to the Sentry project `central-cockpit`. Sentry has no SDK for TanStack Solid Start, so cockpit
wires the framework-agnostic SDKs itself: `@sentry/browser` is initialized in `src/router.tsx` (`VITE_SENTRY_DSN` and
`VITE_SENTRY_ENVIRONMENT`, build time) with route-named page load and navigation spans
(`src/utils/sentry/routerTracing.ts`), `@sentry/node` in `instrument.server.mjs` (`SENTRY_DSN`, runtime, loaded with
`node --import`), server request and server function errors are reported by the global middleware in `src/start.ts` (after the
[CSRF check](../../docs/architecture.md#cockpit-appscockpit), which rejects server function calls from other origins),
and `@sentry/vite-plugin` uploads source maps. Input that the backend rejects (status 400 or 409) is not reported. See [error monitoring](../../docs/service-catalog.md#error-monitoring).

Weather widget diagnostics are written by cockpit as structured logger records (`src/utils/logger`) with scope `cockpit.weather.*`, including invalid location payloads, outbound request attempts, and upstream request failures.

## Finance Pages

Both finance routes call backend finance APIs through TanStack Start server functions (see
[finance domain](../../docs/domains/finance.md)).

The `/finance/accounts` route manages financial accounts:

- Create and edit accounts inline; archived accounts move to a collapsed "Archived" section and can be restored.
- An account can have an opening balance with a date, today by default. Clearing the amount removes it. Debts are negative.
- Each account shows its balance of today and, if transactions are recorded for the rest of the month, a forecast for the
  end of the month. Accounts without an opening balance, or with an opening date in the future, show a dash. "Today" is
  the date in the browser's time zone. Balances and dates are formatted in the browser's locale (`useLocale`);
  the server takes it from the `Accept-Language` header.
- Active accounts are reordered by drag and drop through a handle (pointer, touch, and keyboard via
  [`@dnd-kit/dom`](https://dndkit.com/), wired up directly because `@dnd-kit/solid` does not support SolidJS 2 yet).
  The new order shows immediately and rolls back if saving fails.

The `/finance/transactions` route manages income, expenses, transfers, and refunds (ledger entries in code and API):

- The page shows one whole month, including transactions after today, with an income/expense/net summary. It starts with
  the current month. After saving a transaction with a date in another month, a notice tells that the list does not show
  it.
- The form is above the month selection and does not depend on it: it keeps its input when the month changes or fails to
  load.
- The form shows the fields of the selected type. Switching the type keeps the values, but only the fields of the type
  are saved.
- The category field lists all categories on click and accepts new names. If the suggestions fail to load,
  the form works without them.
- Transfers have a source and a destination account and no category. The list shows them without a sign, because they
  change neither income nor expenses.
- The refund action on an expense fills in the form and links the refund to the expense. Refunds can also be recorded
  without a link.
- The account pickers offer active `EUR` accounts and keep an already assigned archived account when editing.
- Amounts can be entered with a decimal comma (`1234,50`) or point (`1234.50`), without thousands separators.
- Amounts and dates are displayed in the browser's locale (`useLocale`). Amounts are sent as decimal strings while backend
  persistence uses integer minor units.

Failed requests for the transactions or accounts are written as structured logger records (`src/utils/logger`) with scope
`cockpit.finance.*` and the events `transactions-refresh-failed` and `accounts-refresh-failed`. The browser only receives
the error message.

## Voice Widget

The voice widget keeps `service-assistant` as the backend boundary, but its primary turn path is now streamed:

- Browser speech segments are cut locally with browser VAD.
- Browser voice activity detection is temporarily disabled.
- The browser streams turns directly to `service-assistant` via `POST /api/v1/assistant/turn/stream`.
- `service-assistant` then performs `STT -> streamed LLM -> chunked TTS`.
- Cockpit starts audio playback as soon as the first synthesized chunk arrives.

`POST /api/v1/assistant/turn` remains available as a non-streaming fallback.

Configure the assistant-service base URL on the cockpit server with `ASSISTANT_SERVICE_BASE_URL` (runtime) or `VITE_ASSISTANT_API_BASE_URL` (browser/build-time fallback).

If neither is set, cockpit uses `http://localhost:3020` as the local orchestrator default.

When cockpit runs in Docker Compose, keep `ASSISTANT_SERVICE_BASE_URL` on the internal service DNS name for server-side calls, but set `VITE_ASSISTANT_API_BASE_URL` to the published host port so browser streaming requests do not try to resolve `service-assistant`.

Voice widget diagnostics are written as structured logger records (`src/utils/logger`) with scope `cockpit.voice.*`.

For local debugging in Node-backed assistant turns, cockpit dumps artifacts into `apps/cockpit/tmp/` as input audio, per-chunk output audio files, and a JSON metadata file.

VAD asset synchronization is disabled while browser VAD is offline.
