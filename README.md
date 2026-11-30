# Midway Now — Prototype for Paul Maurer Shows

A live information board for a traveling carnival, rebuilt as a self-hosted
prototype after the Polsia version was deleted on 2026-11-28. Guests see live
ride status, show times, and grounds essentials; crew update ride status with
one tap — and changes made with no signal queue up and sync when connectivity
returns. Single-company scope (Paul Maurer Shows only): no subscriptions, no
billing, no multi-tenant machinery.

**Pilot event:** Seattle Downtown Christmas Market (Nov 19 – Dec 27, 2026).

## Run it

No build step. One runtime dependency — the Supabase JS client, loaded from
a CDN — powers the shared backend; if it can't load, the board still works
in per-phone local mode. Either:

- Open `index.html` in any browser (double-click the file), or
- Serve the folder: `python3 -m http.server` then visit `http://localhost:8000`, or
- Enable **GitHub Pages** on this repo (Settings → Pages → deploy from `main`,
  root folder) and open the published URL — handy for testing on phones at the
  fairgrounds.

## What's in here

| File | Purpose |
|---|---|
| `index.html` | Guest board + crew view markup |
| `styles.css` | Plain CSS, mobile-first |
| `data.js` | All event/ride/show/grounds data in one object (`window.MIDWAY_DATA`) so a backend can replace it |
| `app.js` | Rendering, EN/ES toggle, crew status buttons, offline queue + sync |

## Features, mapped to the blueprint

- **Guest board** — event header, live ride status list (Open / Down / Closed,
  color-coded), height requirements, food stands with prices, show times,
  grounds essentials (restrooms, first aid, lost & found), "last updated"
  time, 30-second auto-refresh.
- **Crew view** — one-tap Open / Down / Closed buttons per ride.
- **Offline queue (the core feature)** — with the "Simulate offline" toggle on
  (or a real connection drop), crew changes go into a localStorage-backed
  queue with a visible pending-updates badge; the guest board keeps showing
  the last synced state. On reconnect the queue writes to the shared backend
  in order, clears, and writes to the on-screen sync log.
- **Shared live board (added 2026-11-29)** — statuses live in a Supabase
  project (`midway-now`, Paul Maurer Shows.Org org): a `ride_status` table
  holds each ride's current status, a `status_log` table keeps the shared
  who/what/when history the crew Sync Log is built from, and a realtime
  subscription pushes other phones' changes to every open board within
  seconds. The crew name picker stamps each change (`updated_by`).
- **Bilingual EN/ES** — one toggle switches the whole UI (guest and crew);
  the choice persists across reloads.

## What's stubbed (prototype limits)

- **No real sign-in or crew authorization.** The crew view is one tap away
  from the guest board — fine for a prototype demo, **not** for public use.
  The Polsia build had per-event crew access granted by email; that needs a
  backend.
- **Backend access is prototype-grade.** The board ships Supabase's
  publishable (public) key and the tables' row-level policies allow public
  read/write, so anyone who opens the page can change a status — the same
  trust level as the no-sign-in crew view. Real crew accounts (Supabase
  Auth) and locked-down policies are the step that makes this production-
  safe. If the backend is unreachable, the board falls back to per-phone
  localStorage, exactly as the original prototype behaved.
- **No admin/event editing UI.** Event data is edited by hand in `data.js`.

## Known data gaps (carried over honestly from the source build)

- **Carousel height requirement was never entered** — shown as "—". Fill in
  `heightRequirement` in `data.js` once PMS confirms it.
- **No food stands or prices were ever entered** — the Food section shows an
  honest "No food stands added yet" state rather than invented prices.
- **Event open/close times were a 10:36 default** in the source; `data.js`
  keeps the dates (Nov 19 – Dec 27, 2026) and drops the fake times. Real
  market hours should replace the show-time entries when known.

## Suggested next steps

1. Confirm the carousel height requirement and the market's food stands and
   prices; fill in `data.js`.
2. Test the crew flow on two phones at the Seattle Christmas Market (one
   "offline," one watching the board) — changes should now appear on the
   other phone live, and offline changes should sync on reconnect.
3. Add real crew accounts (Supabase Auth) and tighten the database policies
   before any public use beyond the pilot.
4. Add the remaining rides for the market once PMS confirms the lineup.
