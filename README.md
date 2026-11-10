# Mitro

**Mitro — Where friends ask the real questions.**

Mitro ("friends" in Hindi) is a community-driven platform designed to capture
the true pulse of the nation. Built for Gen Z and Millennials, it's a
streamlined space to engage with trending questions, lock in your final
opinions, debate with peers, and follow real-world results. Build your
reputation for having the sharpest intuition and see who actually calls it
right.

Technically: a Kalshi-inspired community prediction platform, adapted for
India — registered members vote **Yes/No with a confidence level** on
user-submitted questions instead of trading real-money contracts. Each
question has a live, confidence-weighted consensus score and a historic trend
chart, updated in real time over WebSockets. New questions go through an
admin moderation queue before they're visible.

(The codebase, npm package names, and local dev database/account names still
use the original working title "Predictor" internally — purely a naming
detail with no user-facing effect.)

## Stack

- **apps/api** — Fastify, Prisma (PostgreSQL), Redis, Socket.IO
- **apps/web** — React, Vite, Recharts
- **packages/shared** — Zod schemas and TypeScript types shared by both

## Prerequisites

- Node.js 20+
- PostgreSQL 16 and Redis running locally (via Homebrew, Docker, or otherwise)

## Setup

```bash
npm install

# Start Postgres + Redis (pick one):
docker compose up -d
# — or, if you installed them via Homebrew —
brew services start postgresql@16
brew services start redis

# Create the database (first time only)
createdb predictor
psql -d predictor -c "CREATE ROLE predictor LOGIN PASSWORD 'predictor' CREATEDB;"
psql -d predictor -c "ALTER DATABASE predictor OWNER TO predictor; ALTER SCHEMA public OWNER TO predictor;"

cp apps/api/.env.example apps/api/.env

npm run db:migrate   # apps/api: prisma migrate dev
npm run db:seed      # apps/api: creates admin/alice/bob + a sample question
```

Seeded accounts (password `password123`): `admin@predictor.local` (ADMIN),
`alice@predictor.local`, `bob@predictor.local`.

## Run

```bash
npm run dev:api   # http://localhost:4000
npm run dev:web   # http://localhost:5173
```

## Test

```bash
npm test   # aggregate-math unit tests (apps/api)
```

## Core flow

1. A registered user submits a question (`POST /questions`) → status `PENDING`.
2. An admin approves/rejects it via the moderation page (`/admin`) → `OPEN`/`REJECTED`.
3. Members cast a Yes/No vote with a 0–100 confidence slider. The consensus
   score is `Σ(confidence where YES) / Σ(all confidence)`, recomputed on every
   vote and cached in Redis.
4. Every vote also (throttled to ≤1/10s per question) appends a row to
   `AggregateSnapshot`, which feeds the trend chart, and broadcasts a
   `question:update` event over Socket.IO to everyone viewing that question.
5. An admin resolves the question YES/NO; each voter's `accuracyScore` is
   updated based on how close their confidence was to the actual outcome.
