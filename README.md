# Airbnb — AI Trip War Room (Track A — Full-Stack)

Real-time multiplayer trip-planning canvas, grounded RAG AI Concierge, proactive conflict detector, contested-slot voting engine, integer-cents budget splitter, and hybrid group recommendation platform.

## Selected Track & Tech Stack
- **Track:** Track A — Full-Stack (React Client + Node/Express REST + Socket.io Real-Time Gateway + MongoDB)
- **Language:** 100% Plain JavaScript (ES Modules, zero TypeScript)
- **Backend:** Node.js, Express.js, Socket.io, Mongoose, JWT (`jsonwebtoken`), `bcryptjs`
- **Frontend:** React 18, Vite, Tailwind CSS (Theme 2: Midnight Obsidian & Electric Sunset Dark)
- **Testing & Benchmarking:** Jest, Supertest, `socket.io-client`, `mongodb-memory-server`

## Quick Start (Local Development)

1. **Install dependencies:**

    npm install
    npm install --prefix server
    npm install --prefix client

2. **Configure environment variables:**

    Copy `.env.example` to `.env` (or `server/.env`). Never commit `.env` files.

3. **Seed deterministic demo data (all 4 RBAC roles, active trips, 144+ venues):**

    npm run seed --prefix server

4. **Run automated test suites & 8-client KPI load benchmark:**

    npm test
    npm run benchmark

5. **Start Backend & Frontend servers:**

    npm run dev --prefix server
    npm run dev --prefix client

## Single-Command Docker Compose Startup

    docker-compose up --build

- Client UI: `http://localhost:5173`
- Backend API & Socket.io Gateway: `http://localhost:5000`
- Health Check: `http://localhost:5000/api/v1/health`

## Seeded Demo Accounts (Password: `Password123!`)
- **Leader:** `ananya.sharma@example.com` (Active Lisbon Trip Invite Code: `AB-7Q2K`)
- **Planner:** Query `User.findOne({ role: 'planner' })` or register via `/auth`
- **Viewer:** Query `User.findOne({ role: 'viewer' })` or register via `/auth`
- **Admin:** Query `User.findOne({ role: 'admin' })` or register via `/auth` (Access `/admin/venues`)

## Documentation Index
- `docs/ARCHITECTURE.md` — 5-layer system architecture, MongoDB schema & indexes, `positionVersion` optimistic concurrency, and AI RAG pipeline.
- `docs/API_REFERENCE.md` — Complete REST API (`/api/v1`) and Socket.io event specifications.
- `docs/RETROSPECTIVE.md` — Measured KPI benchmark results, architectural trade-offs, and future enhancements.
- `docs/postman_collection.json` — Importable Postman collection covering all endpoints.