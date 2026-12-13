# System Architecture — AI Trip War Room

## 1. Five-Layer Cooperative Architecture

    +-------------------------------------------------------------------+
    |  1. CLIENT LAYER (React + Vite + Tailwind CSS)                    |
    |     - /auth (JWT + 4-Tier RBAC + Dietary/Budget Profile)          |
    |     - /dashboard (Rooms + Hybrid Recommendations + Analytics)     |
    |     - /trips/:tripId (Day Board + Voting + AI Concierge + Budget) |
    |     - /admin/venues (JSON/YAML Uploader + 4-Rule Validator)       |
    +-------------------------------+-----------------------------------+
                    | REST (HTTPS/JSON)             | WebSocket (Socket.io)
                    v                               v
    +-------------------------------+   +-------------------------------+
    |  2. APPLICATION API LAYER     |   |  3. BOARD SYNC GATEWAY        |
    |     Express.js (/api/v1)      |   |     tripGateway.js            |
    |     - JWT Auth & Refresh      |   |     - JWT Handshake Auth      |
    |     - 4-Tier RBAC Guards      |   |     - Namespaced tripId Rooms |
    |     - XSS/NoSQL Sanitizer     |   |     - Sync Ping/Pong Monitor  |
    +---------------+---------------+   +---------------+---------------+
                    |                                   |
                    +-----------------+-----------------+
                                      v
    +-------------------------------------------------------------------+
    |  4. DOMAIN & AI LOGISTICS ENGINES                                 |
    |     - boardStateManager.js (In-memory board + positionVersion)    |
    |     - conciergeEngine.js (4-Rule Filter + 40/30/30 RAG Ranker)    |
    |     - conflictDetector.js (<1s Overlap & Budget Breach Detector)  |
    |     - budgetEngine.js (Integer-Cents Even & Weighted Split Math)  |
    |     - recommendationEngine.js (55% Content + 45% Group Affinity)  |
    +---------------------------------+---------------------------------+
                                      v
    +-------------------------------------------------------------------+
    |  5. PERSISTENCE LAYER (Single Shared Mongoose Connection Pool)    |
    |     MongoDB Collections: users, trips, itinerary_items,           |
    |     venue_metadata, chat_messages, interactions                   |
    +-------------------------------------------------------------------+

## 2. Database Schema & Compound Indexes (MongoDB)

1. **users**: `{ _id, email (unique), displayName, passwordHash, role, preferences: { dietaryTags, budgetCeiling }, refreshTokens, createdAt }`
2. **trips**: `{ _id, inviteCode (unique), leaderUserId, destination, startDate, endDate, totalBudget, participantIds, participantRoles, status, settings, createdAt }`
3. **itinerary_items**: `{ _id, tripId, venueCode, title, dayIndex, startTime, endTime, pricePerPerson, lifecycleStage, pinnedByUserId, positionVersion, votes, voteClosesAt }` — Compound Index: `{ tripId: 1, dayIndex: 1 }`
4. **venue_metadata**: `{ _id, venueCode (unique), destination, name, category, pricePerPerson, dietaryTags, hours: { open, close }, coordinates: { lat, lng }, rating, description }` — Compound Index: `{ destination: 1, "coordinates.lat": 1, "coordinates.lng": 1 }`
5. **chat_messages**: `{ _id, tripId, userId, type, body, reactions, metadata, ts, createdAt }`
6. **interactions**: `{ _id, userId, tripId, destination, category, liked, coTraveledWith, createdAt }`

## 3. Lock-Free Optimistic Concurrency (`positionVersion`)

To prevent silent overwrites without blocking concurrent planners with database locks:
1. Every `ItineraryItem` maintains an integer `positionVersion` (starting at `1`).
2. When Planner A and Planner B simultaneously drag/move the same card (`positionVersion: 3`), both submit `expectedVersion: 3`.
3. `boardStateManager.js` processes events sequentially on the single Node.js event loop: Planner A's write matches `3`, increments `positionVersion` to `4`, and broadcasts `trip.board.update`.
4. Planner B's write arrives milliseconds later with `expectedVersion: 3 !== 4`; the server rejects the write and emits `trip.board.conflict` (`stale_version`) with the authoritative card state so Planner B's UI reconciles immediately.

## 4. AI Concierge 4-Rule Hard-Constraint & Grounded RAG Pipeline

1. **Hard Filter 1 (Budget Ceiling):** `venue.pricePerPerson <= activeBudgetCeiling`.
2. **Hard Filter 2 (Dietary Intersection):** Every dietary tag declared by group participants must be present in `venue.dietaryTags`.
3. **Hard Filter 3 (Operating Hours + 30-Min Buffer):** Requested slot plus 30-minute transit buffer must fall inside `[hours.open, hours.close]`.
4. **Hard Filter 4 (Haversine Proximity):** When anchored to an existing card, `haversineKm(anchor, venue) <= 2.0 km`.
5. **Weighted Ranking:** `0.40 * proximityScore + 0.30 * ratingScore + 0.30 * budgetHeadroomScore`.
6. **Zero-Hallucination Grounding:** Responses cite exact `` IDs from `VenueMetadata` or return a deterministic explanation when zero venues match.