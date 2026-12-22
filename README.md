# Kolkata Go — Multi-Modal Public Transit Planner

A high-performance, full-stack multi-modal transit routing web application for **Kolkata** powered by a **Rust (`axum` + `tokio` + SQLite)** routing engine and a **Next.js + TypeScript + Tailwind + Leaflet** clean light commuter map UI.

## Architecture

- **`data/kolkata_network.json`** — Weighted, directed multi-graph `G = (V, E)` of Kolkata's transit network (134 hubs, 478 directed edges):
  - **Metro:** Blue, Green (East–West), Orange (EM Bypass), Purple (DH Rd), Yellow (Airport)
  - **Suburban Rail:** Howrah Main, Sealdah North/South, South Circular
  - **Bus & AC Bus:** Major trunk routes (`AC-39`, `S-12`, `S-5`, `S-9`, `VS-2`, `DN-9`, `E-1`, `ST-7`, `215A`, `230`, `AC-4A`, `30D`, `234`, `S-24`)
  - **Auto-Rickshaw Stands:** Shared last-mile and cross-corridor auto stands
  - **Pedestrian Transfer Links:** Co-located inter-modal hub links
- **`backend/` (Rust)** — In-memory dense multi-graph + uniform spatial grid nearest-node search + state-expanded A* routing + multi-objective trade-off comparison + live edge-weight overlay engine + SQLite (`rusqlite` bundled, WAL mode) persistence + Server-Sent Events (`/api/events`).
- **`frontend/` (Next.js + Leaflet, exported as static files)** — Minimal-input live-GPS commuter UI, CartoDB Voyager light map, side-by-side route trade-off cards, step-by-step itineraries, live traffic scenario switcher (`Normal`, `Office Peak`, `Heavy Monsoon`, `Late Night`), and crowdsourced reporting loop.

## API Endpoints

| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Server health, graph size, active scenario & report count |
| `GET` | `/api/network` | Full transit hubs and edges at baseline (gzip, ETag) |
| `GET` | `/api/network/live?scenario=` | Only the edges whose status or speed currently differs |
| `GET` | `/api/nodes/search?q=` | Fuzzy autocomplete across names & Kolkata aliases |
| `POST` | `/api/route` | Multi-criteria A* routing & side-by-side trade-off options |
| `GET` | `/api/conditions` | Active traffic scenario, counts, and commuter reports |
| `POST` | `/api/conditions/scenario` | Set the city-wide default scenario, admin token required (`normal`, `office_peak`, `heavy_monsoon`, `night_sparse`) |
| `GET` / `POST` | `/api/reports` | List or submit crowdsourced disruptions |
| `POST` | `/api/reports/{id}/upvote` | Corroborate an active disruption |
| `POST` | `/api/reports/{id}/resolve` | Mark a disruption as cleared |
| `POST` | `/api/admin/contributions/{id}/decision` | Approve or reject a community contribution (admin token required) |
| `GET` | `/api/events` | Real-time SSE stream triggering instant UI re-routing |

## Security Settings

| Variable | Purpose |
| :--- | :--- |
| `ADMIN_TOKEN` | Secret (16+ characters) for approving contributions. If unset, nothing can be approved. |
| `CLIENT_IP_HEADER` | Header in which your proxy puts the visitor's IP (`cf-connecting-ip` on Render). Set it only behind a proxy that overwrites this header; if unset, the socket address is used. |
| `ALLOWED_ORIGINS` | Websites allowed to call the API from a browser, comma-separated. Replaces the default, `https://kolkata-go.vercel.app`, so include every address the site is served from (custom domains, preview deployments). `localhost` and the Android app are always allowed. |

Community votes are advisory. To publish contributions, open `/admin` in the app and enter the `ADMIN_TOKEN`. The page is deliberately not in the menu; the server refuses anyone without the token.

The same can be done from a terminal: list pending contributions at `/api/contributions?status=pending_review`, then:

```bash
curl -X POST "$API/admin/contributions/<id>/decision" \
  -H "Authorization: Bearer $ADMIN_TOKEN" -H "Content-Type: application/json" \
  -d '{"decision":"approve"}'
```

Use `"reject"` to decline one. Rejecting an already approved contribution removes it from the network on the next restart.

## Database Backups

Free Render services wipe their disk on every redeploy, restart, and spin-down. To keep reports, votes, and contributions, give the server an S3-compatible bucket. With Cloudflare R2:

1. Create a **private** bucket (the database contains visitor IP addresses).
2. Create an R2 API token with **Object Read & Write** access to that bucket.
3. Set these variables on the service:

| Variable | Value |
| :--- | :--- |
| `BACKUP_S3_ENDPOINT` | `https://<account id>.r2.cloudflarestorage.com` |
| `BACKUP_S3_BUCKET` | Bucket name |
| `BACKUP_S3_ACCESS_KEY_ID` / `BACKUP_S3_SECRET_ACCESS_KEY` | From the API token |
| `BACKUP_S3_REGION` | Optional, default `auto` (set the real region for AWS S3) |

The database is uploaded within 30 seconds of a change and on shutdown, and restored on boot when no local file exists. If a backup exists but cannot be read, the server refuses to start rather than overwrite it.

## Running Locally

### 1. Start the Rust Backend
```bash
cd backend
cargo run --release
```
Runs on `http://127.0.0.1:8080` (creates `./data/transit.db` automatically).

### 2. Start the Frontend
```bash
cd frontend
pnpm install
pnpm dev
```
Runs on `http://localhost:5173` and uses the Rust server at `http://127.0.0.1:8080`.

`pnpm build` writes the finished website to `frontend/out`. Set `NEXT_PUBLIC_API_BASE` (or the older `VITE_API_BASE`) to the backend URL ending in `/api` when the website and server have different addresses. On Vercel, `frontend/vercel.json` holds the build settings. If the domain changes, update `url` in `frontend/src/config/site.ts` and the backend's `ALLOWED_ORIGINS`.

### 3. Regenerate the Kolkata Graph (Optional)
```bash
node scripts/generate_graph.mjs
```
