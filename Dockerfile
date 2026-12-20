# ---- Stage 1: Build Rust release binary ----
FROM rust:1.85-slim-bookworm AS builder

WORKDIR /src/backend
RUN apt-get update && apt-get install -y --no-install-recommends \
    pkg-config \
    libssl-dev \
    gcc \
    libc6-dev \
    && rm -rf /var/lib/apt/lists/*

# Cache dependencies separately for fast rebuilds
COPY backend/Cargo.toml backend/Cargo.lock* ./
RUN mkdir -p src && echo "fn main() {}" > src/main.rs
RUN cargo build --release || true

# Copy real source and compile release binary
COPY backend/src ./src
RUN touch src/main.rs && cargo build --release

# ---- Stage 2: Minimal runtime image ----
FROM debian:bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
RUN mkdir -p /app/static /app/db

COPY --from=builder /src/backend/target/release/kolkata-transit-backend /app/kolkata-transit-backend
COPY data/kolkata_network.json /app/static/kolkata_network.json

ENV HOST=0.0.0.0
ENV PORT=8080
ENV NETWORK_PATH=/app/static/kolkata_network.json
ENV DATABASE_PATH=/app/db/transit.db

EXPOSE 8080

CMD ["/app/kolkata-transit-backend"]
