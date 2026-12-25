# Changelog — Kolkata Go

All notable changes to **Kolkata Go** are documented in this file.
This project follows [Semantic Versioning](https://semver.org/): `MAJOR.MINOR.PATCH`.

---

## [1.11.0] — 2026-12-25

### Added
- **Show more routes:** The planner lists the best few routes first, with a button for the rest.
- **Rider-confirmed fares:** The Barasat–B.Garden bus now shows ₹12 to Exide, ₹14 to Hazra, and ₹28 to Eco Park from B.Garden. The Barasat fare (₹40) is an estimate.
- **Try again button** when a route search fails, and clear messages when location or the connection does not work.

### Changed
- **Smoother on phones:** Less freezing when typing, opening the planner, moving the map, and reconnecting. Images are now WebP.
- **Live updates in place:** Routes refresh without closing the one you have open.
- **Walking counts double** when the planner compares routes. The quickest option can be a few minutes slower on some trips, occasionally more.

### Fixed
- **Nearest boarding stop:** The planner no longer tells you to walk ahead to a later stop of the same bus, such as Shalimar instead of IIEST First Gate for RT-6 and Barasat–B.Garden.
- **Shibpur stops:** IIEST First Gate moved to its real position, and RT-6 and Barasat–B.Garden now stop at Godown Gate instead of College Ghat.
- **Green Line hours:** 06:00–22:30, and 09:00–22:30 on Sundays.
- **Backtracking routes:** Removed rides that pass the same stop twice.
- **iPhone:** The page no longer zooms in when you tap a text field.
- **Android Build:** Bumped `versionCode` to `16` and `versionName` to `1.11.0`.

---

## [1.10.4] — 2026-12-24

### Fixed
- **Support page UPI flow:** Removed the **"Open a UPI app"** raw `upi://pay` link (blocked by UPI apps for personal P2P IDs with a misleading bank-limit error). Promoted **"Copy UPI ID"** to the primary button with an auto-resetting copied confirmation and guidance to paste the ID into GPay, PhonePe, or Paytm or scan the QR code.
- **Android Build:** Bumped `versionCode` to `15` and `versionName` to `1.10.4`.

---

## [1.10.3] — 2026-12-24

### Changed
- **Map performance:** Switched Leaflet to `preferCanvas: true` in `MapCanvas`, marked background polylines non-interactive, and replaced full network/incident layer teardowns on unrelated UI state changes with ref-backed callbacks and fast in-place opacity restyling.
- **Route cards:** Added `content-visibility: auto` on route cards for smoother scrolling and painting on long result lists.
- **Cleaner GET requests:** Only send `Content-Type: application/json` when a request includes a body, avoiding unnecessary CORS preflight requests on `GET` calls.

### Fixed
- **Planner responsiveness & race conditions:** Added `AbortController` and request-ID guards to `computeRoutes`, cleared stale `routeError`/`snappedInfo` when clearing destination, preserved `selectedRouteId` across live refreshes via leg-signature matching, prevented auto-GPS from overwriting user-chosen origins (and expanded GPS bounds to the full network), and made `showToast` cancel its previous timeout.
- **Search panel & itinerary UX:** Closed autocomplete on outside clicks, synced input text on Swap even when focused, stopped collapsing the mobile sheet from Full to Half during route refreshes, keyed `ItineraryDrawer` by route + departure time/day to prevent stale train schedules, and aligned `DEFAULT_ORIGIN` and `QUICK_DESTS` coordinates with actual network nodes.
- **Android Build:** Bumped `versionCode` to `14` and `versionName` to `1.10.3`.

---

## [1.10.2] — 2026-12-24

### Fixed
- **Mobile planner sheet lag:** Eliminated per-frame React re-renders and CSS `height` reflows while dragging the mobile bottom sheet by animating strictly with GPU-composited `transform: translate3d(0, Ypx, 0)` throttled to `requestAnimationFrame`, committing state and map layout updates once on release. Added `[contain:layout_style]` on the sheet and `overscroll-y-contain` on the route list.
- **Android Build:** Bumped `versionCode` to `13` and `versionName` to `1.10.2`.

---

## [1.10.1] — 2026-12-24

### Added
- **Normalized & fuzzy stop search:** Backend (`backend/src/graph.rs`) and frontend (`frontend/src/lib/searchMatch.ts`) now normalize dots, spaces, punctuation, capitalization, and consecutive initials (so `BE College`, `B.E. College`, and `B. E. College` match identically), support order-independent tokens, and handle typos/transpositions with Damerau-Levenshtein matching (e.g. `Sibpur` / `Sihbpur` → Shibpur, `Esplanad` → Esplanade).
- **Map-search fallback in Bus/Metro Directory:** When no local stop matches a `From – To` query, the directory geocodes the place via Photon and suggests the nearest transit stops.
- **Nearest-stop preview in Trip Planner:** Every geocoded place suggestion now displays its closest transit stop and distance beneath it.
- **Missed & abandoned search logging:** Added a privacy-preserving `search_misses` SQLite table (no IP or user ID stored, capped at 500 entries), rate-limited `POST /api/search/miss`, admin-protected `GET /api/admin/search-misses`, and an **Unmatched & abandoned searches** section on `/admin`.

### Fixed
- **Mobile planner bottom sheet:** You can now drag the planner card up or down from anywhere on the card (header, whitespace, buttons, and route cards), not only the top handle bar. Taps remain clickable, inner list scrolling coordinates cleanly with expand/collapse, and flick-drags commit the true final height.
- **Cross-city Photon mismatches & bounding box:** Expanded the Photon and raw-coordinate search bounds to cover the full network (`87.90,22.24,88.88,23.08`), filtered out bogus partial matches missing distinctive query words (e.g. `First Gate, Sector V` for `IIEST First Gate`), prioritized strong transit-hub matches on Enter, and fixed the stale `searchNodes` response race in `SearchPanel`.
- **Android Build:** Bumped `versionCode` to `12` and `versionName` to `1.10.1`.

---

## [1.10.0] — 2026-12-23

### Added
- Every page has its own address (`/routes`, `/metro`, `/privacy`), title, and description, and search engines can read its text. Old `/#...` links still open the right page.
- Sitemap, `robots.txt`, structured data, and a preview image for shared links.
- "Page not found" page.
- Pages opened before also open offline.

### Changed
- The website is built with Next.js 16 and React 19 instead of Vite and React 18. It is still served as static files, and the Android app uses the same build.
- Pages appear at once, without waiting for the app to start. The logo screen remains on the planner.
- The font comes from our own website instead of Google Fonts. The Privacy Policy says so.
- **Android Build:** Bumped `versionCode` to `11` and `versionName` to `1.10.0`.

---

## [1.9.0] — 2026-12-23

### Added
- "Buy me a coffee" page (`#support`) with a UPI QR code, linked from the navbar ("Support Me"), footer, and Contact page.

### Changed
- The Data page, Privacy Policy, and Terms say that bus and auto data was collected with Google's AI Mode and Gemini. Claims that this data is verified are gone. India Rail Info is named as the source of suburban train timings.
- The Privacy Policy says where data is stored (Vercel, Render, and Cloudflare R2 in Asia-Pacific) and what a UPI payment shows.
- **Android Build:** Bumped `versionCode` to `10` and `versionName` to `1.9.0`.

---

## [1.8.0] — 2026-12-23

### Added
- Logo screen while the app starts.
- Skeletons in the bus and Metro directory and the review queue, and a loading sign on the planner map.
- A "server is waking up" notice when loading takes longer than five seconds.

### Changed
- The logo file is 59 KB instead of 1.8 MB. The full-size original is in `frontend/design`.
- The font no longer delays the first paint.
- **Android Build:** Bumped `versionCode` to `9` and `versionName` to `1.8.0`.

### Fixed
- The app keeps retrying while the server wakes up, instead of loading forever after a failed first request.
- Live updates reconnect after the server returns an error page.
- The review queue offers "Try again" when it cannot load, instead of saying it is empty.

---

## [1.7.1] — 2026-12-22

### Changed
- **Navbar:** "Try App" is now "Plan a Trip" and also shows on phones. Features replaces Data in the top bar; Data stays in the menu and footer.
- The menu opens over the page, and closes with Escape or a tap outside it.
- The bus directory has shorter labels and search hints, so results start higher on phones.
- **Android Build:** Bumped `versionCode` to `8` and `versionName` to `1.7.1`.

### Fixed
- The navbar no longer overflows on tablets, which made the whole page scroll sideways.
- Leaving the bus directory or Contribute page right after its map opens no longer causes an error.
- The Contact page shows the full address.

---

## [1.7.0] — 2026-12-22

### Added
- Features, Community Rules, Privacy Policy, and Terms of Use pages (`#features`, `#rules`, `#privacy`, `#terms`), linked from a footer now shown on every page except the planner.
- Notices on the report and contribution forms about what is public and how location is used.

### Changed
- **Android Build:** Bumped `versionCode` to `7` and `versionName` to `1.7.0`.
- Home and About now say that a moderator approves routes before they go live.
- The app no longer creates or sends a random device ID, which the server had stopped using.

---

## [1.6.1] — 2026-12-22

### Security
- Only the app's own website and the Android app can call the API from a browser (`ALLOWED_ORIGINS`).
- Visitors' positions are rounded to about 100 m before walking paths are requested from OSRM. Walks under 250 m from or to a visitor's position are drawn as a straight line instead.
- Calls to OSRM and Nominatim are limited to about one per second per service for the whole server, and pause when a service pushes back.
- Route requests outside the Kolkata area are refused, and request and list sizes are capped.
- Database errors go to the server log instead of to visitors.
- The Docker image runs as an unprivileged user.

### Changed
- **Android Build:** Bumped `versionCode` to `6` and `versionName` to `1.6.1`.
- Database queries and route searches no longer hold up other requests.
- Reports are deleted 7 days after they expire, and rejected contributions 90 days after submission.

### Fixed
- One failed walking lookup no longer discards the others.
- Sample reports are added only to a brand-new database.

---

## [1.6.0] — 2026-12-22

### Security
- Rate limits and votes are tied to the visitor's network address instead of headers the visitor can change.
- Community contributions go live only after admin approval, are limited to bus and auto, and can no longer replace metro, rail, or walking links.
- A disruption report affects at most one nearby route, and closing a route needs three people.
- Picking a traffic scenario affects only your own view; the city-wide default needs the admin token.
- Contribution lookups are limited to 150 stops and 20 requests per 15 minutes.
- Stop names are escaped in map tooltips, and only `http(s)` source links are accepted.

### Added
- Admin page at `#admin` for approving contributions and setting the city-wide traffic scenario.
- Optional database backup to an S3-compatible bucket, so data survives restarts on hosts without a persistent disk.

### Changed
- **Android Build:** Bumped `versionCode` to `5` and `versionName` to `1.6.0`.
- The full network is compressed, cached, and downloaded again only when routes change; live conditions come from the new `/api/network/live`.

### Fixed
- All approved contributions are restored on restart, in the order they were approved (previously only the newest 100, newest first).
- Expired reports stop affecting routes within a minute.

---

## [1.5.0] — 2026-12-21

### Added
- **Saved Places & Recent Trips:** Local `Home` / `College` quick slots and last 5 recent trips (`frontend/src/lib/storage.ts`), plus one-tap save from active destinations.
- **Quick Route Comparison Strip:** Pinned 3-tile selector above route cards comparing **Fastest**, **Cheapest**, and **Fewest hops / Direct**.
- **Interactive Leg Highlight & Zoom:** Tapping any step in `ItineraryDrawer` dims the rest of the route and zooms smoothly onto that leg (`Full route` button to reset).
- **Floating GPS Recenter & Accuracy Ring:** Added a translucent accuracy circle around live GPS fixes and a floating recenter button that tracks dynamically above the mobile sheet.
- **Keyboard Autocomplete Navigation:** Full `↑` / `↓` / `Enter` / `Esc` navigation with ARIA listbox/option semantics and auto-scroll-into-view in `SearchPanel`.
- **Route Card Skeletons:** Replaced the plain loading spinner with shimmer skeleton cards matching the comparison strip and route layout.

### Changed
- **Cleaner Route Cards & Mobile Sheet:** Compact leg chips with walk icons (`<Footprints />`), explicit `Direct` / `N transfers` badges, clean 2-line trade-off summaries (no mid-word truncation), right-sized `44dvh` empty mobile `Split` sheet, and smooth `fitBounds` re-centering when toggling or dragging the mobile sheet.
- **Android Build:** Bumped `versionCode` to `4` and `versionName` to `1.5.0`.

---

## [1.4.0] — 2026-12-21

### Added
- **Illustrated Home Feature Cards:** Redesigned all 4 Home page capability cards with custom `16:9` Kolkata transit illustrations (`feature-multimodal.jpg`, `feature-directory.jpg`, `feature-conditions.jpg`, `feature-community.jpg`), hover elevation, and direct navigation links.
- **`Leave now` Departure Time & Day Picker:** Added IST time & `Sun–Sat` day selector inside the Trip Planner (`departAt` / `dayOfWeek`), unlocking live filtering for the `1,488`-train suburban rail timetable and Metro operating hours.
- **`Next 5 trains` Panel:** Added expandable upcoming train departures on rail legs inside `ItineraryDrawer`, powered by `GET /api/rail/trains` (now accepts graph node IDs like `r_sealdah` directly).
- **East, North-East & South-East Kolkata Expansion (already merged in `39d0561`):** `+53` verified routes and `+34` stops (`597` nodes, `9,613` directed edges, `363` active routes, `100%` reachable).

### Fixed
- **Mobile Top-Bar Overlap:** Floating `Layers` / `Alerts` / `Report` pills now smoothly fade out and disable clicks whenever the mobile bottom sheet enters `Full` mode or is dragged above `72%` of the viewport.
- **Bus Route Label Parsing:** Expanded `shortLegLabel()` to format `RT-`, `ACT-`, `AC-`, `VS-`, `ST-`, `DN-`, `KB-`, `EB-`, `AS-`, `SD-`, `C-`, `M-`, `S-`, `E-`, `T-`, `5-N`, `6-N`, and slash variants accurately.

### Changed
- **Home Stats Fallbacks:** Updated fallback numbers to `597` nodes, `9,613` directed edges, and `363+` routes.
- **Android Build:** Bumped `versionCode` to `3` and `versionName` to `1.4.0`.

---

## [1.3.0] — 2026-12-21

### Added
- **Street-Following Walking Routes:**
  - Snapped all `472` walking transfer edges (`236` pairs) in `data/kolkata_network.json` to real Kolkata streets and footpaths using the free **OSRM foot router** (`routing.openstreetmap.de/routed-foot`, cached in `data/raw/osrm_walk_cache.json`, `0` fallbacks).
  - Added cached live pedestrian routing (`backend/src/walk_router.rs`) for `access_walk`, `egress_walk`, and `direct_walk` legs with `router.project-osrm.org` fallback, bounded concurrency, and real walking distance/time recalculation.
  - Added rounded line joins (`lineJoin: 'round'`) on dashed walking polylines in `MapCanvas`.
- **Suburban Railway Time-Dependent Routing (`1,488` trains):**
  - Added ER + SER suburban EMU timetable (`data/suburban_timetable.json`, `91` stations, `191` indexed segments, `185` Mon–Sat-only, `105` galloping, `14` ladies specials, `12` AC locals).
  - Live IST (or custom `departAt` / `dayOfWeek`) schedule matching, weekday filtering, Metro operating-hour checks, and train schedule cards inside `ItineraryDrawer`.
  - New endpoints: `GET /api/rail/stats` and `GET /api/rail/trains`.
- **North Kolkata Bus Network Expansion (`563` nodes, `8,161` directed edges, `310` routes):**
  - Audited all 13 North Kolkata hubs and added `51` verified routes (`53` route objects including asymmetric/circular loops) and `100` new stops.

### Changed
- **Android Build:** Bumped `versionCode` to `2` and `versionName` to `1.3.0`.
- **Docker Deploy:** Updated `Dockerfile` to bundle `data/suburban_timetable.json` and set `TIMETABLE_PATH=/app/data/suburban_timetable.json`.

---

## [1.2.0] — 2026-12-20

### Added
- **Community Contributions & Peer Review (`#contribute`):** Add missing routes, correct existing routes, or add railway stations / bus stops / auto stands across all modes.
  - Auto-enriches incomplete inputs using the live transit graph, OpenStreetMap Nominatim (zone & GPS inference), intermediate corridor stop suggestions, and Wikipedia reference links.
  - Interactive Leaflet preview map & editable stop list before submission.
  - 3-peer confirmation quorum with 1-vote-per-device/IP dedup, no self-approval, automatic live graph promotion, and `GET /api/contributions/export`.
- **4-Layer Commuter Report Verification:**
  - Anonymous `X-Device-Id` / IP single-vote dedup (`409 Conflict`) and 5-per-15-min rate limiting (`429 Too Many Requests`).
  - Automatic duplicate report merging within 300 m (`N× reported`).
  - GPS “On scene” verification bonus (`≤ 500 m`).
  - Live **Open-Meteo** Kolkata rainfall check every 15 min boosting `Waterlogging` confidence (`Rain verified`).
- **Typed Address & Shop Search in Report Modal:** Report issues by typing any shop name, road, or landmark visible outside the bus window, using GPS, or picking a map pin.
- **Dedicated Bus Routes & Metro Directory (`#routes`, `#metro`):** Search by route number, name, or source→destination stops with real OSRM/OSM map previews, stop-by-stop timelines, and Metro interchange badges; linked directly inside the Trip Planner.
- **Free Cloud Deployment Setup:** Added multi-stage `Dockerfile` (`rust:slim-bookworm` → `debian:bookworm-slim`), `.dockerignore`, `.gitignore`, `render.yaml`, and configurable `HOST=0.0.0.0` binding.
- **App Versioning:** Added `VERSION`, `CHANGELOG.md`, `scripts/bump_version.mjs`, and `appVersion` in `/api/health` and `/api/stats`.

### Changed
- **Mobile UI Overhaul:** Added free drag-to-resize bottom sheet with `Map` / `Split` / `Full` quick toggles, mobile-aware `fitBounds` padding so routes stay centered above the sheet, solid clean `bg-white` sheet background (fixed invalid Tailwind opacity classes), smooth hamburger menu animation (`duration-300`), horizontally scrollable directory tabs, and `100dvh` safe-area support.
- **Expanded Network Data (`463` nodes, `6,352` directed edges, `257` routes):**
  - Completed **Central Kolkata Zone (all 8 hubs):** Esplanade, Babughat, B.B.D. Bagh, Sealdah, Park Circus, Manictala, Beliaghata, and Razabazar.
  - Expanded **Mini Bus RT-6** (asymmetric outbound 18 stops & return 17 stops) and added **Barasat–B. Garden** direct bus (50 stops, two-way).
  - Updated website copy across Home, About, Data & Credibility, and Contact pages.

### Fixed
- Upgraded Docker builder image from `rust:1.85-slim-bookworm` to `rust:slim-bookworm` to satisfy `uuid@1.29.3` (`rustc >= 1.89`).
- Fixed invalid Tailwind v3 opacity utilities (`bg-white/96`, `/92`, `/72`) and `duration-250` class.

---

## [1.1.0] — 2026-12-19

### Added
- Completed **Howrah Zone** (South, South-West, East, North, Central short-distance, local suburbs, and Mini Bus RT-6).
- All 5 operational **Kolkata Metro** lines (Blue, Green, Orange, Purple, Yellow) with real curved OSM tracks.
- OSRM street-matched road polylines across buses, minibuses, and autos.
- Free-text origin/destination geocoding via Komoot Photon (`photon.komoot.io`).
- Home, About, Data & Credibility, and Contact pages with live SQLite visitor counter and custom Kolkata branding.

---

## [1.0.0] — Initial Release

### Added
- Weighted, directed multi-graph routing engine in Rust (`axum` + `tokio` + `rusqlite`) with state-expanded A* pathfinding.
- Multi-criteria route comparison (`Fastest`, `Cheapest`, `Shortest`, `Comfort`), luggage/AC filters, and real-time SSE updates.
- React + TypeScript + Vite + Tailwind CSS + Leaflet frontend with zero-key OpenStreetMap light tiles.
