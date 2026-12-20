# Kolkata Go — Multi-Modal Public Transit Planner

A high-performance, full-stack multi-modal transit routing web application for **Kolkata** powered by a **Rust (`axum` + `tokio` + SQLite)** routing engine and a **React + TypeScript + Tailwind + Leaflet** clean light commuter map UI.

## Architecture

- **`data/kolkata_network.json`** — Weighted, directed multi-graph `G = (V, E)` of Kolkata's transit network (134 hubs, 478 directed edges):
  - **Metro:** Blue, Green (East–West), Orange (EM Bypass), Purple (DH Rd), Yellow (Airport)
  - **Suburban Rail:** Howrah Main, Sealdah North/South, South Circular
  - **Bus & AC Bus:** Major trunk routes (`AC-39`, `S-12`, `S-5`, `S-9`, `VS-2`, `DN-9`, `E-1`, `ST-7`, `215A`, `230`, `AC-4A`, `30D`, `234`, `S-24`)
  - **Auto-Rickshaw Stands:** Shared last-mile and cross-corridor auto stands
  - **Pedestrian Transfer Links:** Co-located inter-modal hub links
- **`backend/` (Rust)** — In-memory dense multi-graph + uniform spatial grid nearest-node search + state-expanded A* routing + multi-objective trade-off comparison + live edge-weight overlay engine + SQLite (`rusqlite` bundled, WAL mode) persistence + Server-Sent Events (`/api/events`).
- **`frontend/` (React + Vite + Leaflet)** — Minimal-input live-GPS commuter UI, CartoDB Voyager light map, side-by-side route trade-off cards, step-by-step itineraries, live traffic scenario switcher (`Normal`, `Office Peak`, `Heavy Monsoon`, `Late Night`), and crowdsourced reporting loop.

## API Endpoints

| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Server health, graph size, active scenario & report count |
| `GET` | `/api/network` | Full transit hubs and edges with live status & multipliers |
| `GET` | `/api/nodes/search?q=` | Fuzzy autocomplete across names & Kolkata aliases |
| `POST` | `/api/route` | Multi-criteria A* routing & side-by-side trade-off options |
| `GET` | `/api/conditions` | Active traffic scenario, counts, and commuter reports |
| `POST` | `/api/conditions/scenario` | Switch scenario (`normal`, `office_peak`, `heavy_monsoon`, `night_sparse`) |
| `GET` / `POST` | `/api/reports` | List or submit crowdsourced disruptions |
| `POST` | `/api/reports/{id}/upvote` | Corroborate an active disruption |
| `POST` | `/api/reports/{id}/resolve` | Mark a disruption as cleared |
| `GET` | `/api/events` | Real-time SSE stream triggering instant UI re-routing |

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
Runs on `http://localhost:5173` and proxies `/api` to the Rust server.

### 3. Regenerate the Kolkata Graph (Optional)
```bash
node scripts/generate_graph.mjs
```
