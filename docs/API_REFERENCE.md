# API & WebSocket Event Reference (`/api/v1`)

## 1. REST Endpoints

### Authentication (`/api/v1/auth`)
- `POST /api/v1/auth/register` — Create user account (`email`, `password`, `displayName`, `role`, `preferences`).
- `POST /api/v1/auth/login` — Returns short-lived `accessToken` (`<= 1h`) and `refreshToken`.
- `POST /api/v1/auth/refresh` — Exchanges valid `refreshToken` for a new `accessToken`.

### Trip Rooms & Analytics (`/api/v1/trips`)
- `POST /api/v1/trips` — Create Trip Room (returns `tripId` and unique `inviteCode` e.g. `AB-7Q2K`).
- `GET /api/v1/trips` — List Trip Rooms for authenticated user.
- `GET /api/v1/trips/:id` — Fetch full Trip Room details, participants, itinerary items, and budget splits.
- `POST /api/v1/trips/join` — Join an existing Trip Room via `{ "inviteCode": "AB-7Q2K" }`.
- `PATCH /api/v1/trips/:id/settings` — Leader-only room settings & lock toggle (`403` for Viewer/Planner).
- `GET /api/v1/trips/:id/analytics` — Reconciled session metrics (duration, peak planners, AI questions, conflicts resolved, and 100%-reconciled per-person splits).

### Geospatial Venues & AI Concierge
- `GET /api/v1/destinations/:destination/venues?near=lat,lng&radiusKm=n` — Geospatial Haversine venue catalog query.
- `POST /api/v1/trips/:id/ai/ask` — Grounded RAG Concierge query (`{ userId, question, anchorItemId, maxBudget, requestedTime }`).

### Hybrid Recommendations & Admin Dataset Studio
- `GET /api/v1/recommendations?tripId=...&limit=6` — Ranked group recommendations (`55%` content + `45%` group affinity) + `Precision@5` metric.
- `POST /api/v1/recommendations/interactions` — Record user/group interaction signal and return updated recommendations.
- `GET /api/v1/admin/venues` — Admin-only catalog inspection (`403` for non-Admin).
- `POST /api/v1/admin/venues/upload` — Admin-only JSON/YAML dataset ingestion with 4-rule validation (`positive price`, `dietary vocabulary`, `lat/lng bounds`, `24h hours`).

## 2. WebSocket Event Contract (Socket.io)

All real-time events use the standard envelope:

    { "event": "<event.name>", "tripId": "<tripId>", "payload": { ... }, "ts": 1735000000000 }

- `trip.room.join` — Authenticates room membership and returns full hydrated board, presence, and chat state.
- `trip.board.update` — Pin, move (`expectedVersion`), stage transition (`drafting` -> `voting` -> `locked`), or delete card.
- `trip.board.conflict` — Emitted on stale `positionVersion`, `< 1s` schedule overlap, or traveler daily budget breach.
- `trip.presence.update` — Joins, disconnects, and 10-second Leader disconnect grace freeze/promotion notifications.
- `trip.chat.message` — Real-time group messages, emoji reactions, and persisted AI/conflict alerts.
- `trip.vote.open` / `trip.vote.cast` / `trip.vote.resolved` — Timed contested-slot voting lifecycle.
- `trip.ai.suggestion` — Broadcasts grounded AI Concierge cards to the entire room.
- `trip.sync.ping` / `trip.sync.pong` — Sub-100ms client/server drift verification.