# Airbnb — AI Trip War Room (Track A — Full-Stack)

**Collaborative Group Itinerary Canvas & Real-Time Logistics Engine**  
Built with **Option B — Plain JavaScript (ES Modules, zero TypeScript)** across Node.js, Express.js, Socket.io, MongoDB + Mongoose, and React + Vite + Tailwind CSS (**Theme 2 — Midnight Obsidian & Electric Sunset Dark**).

## Phase 1 Deliverables Included
- **Monorepo Structure:** `server/` (Express + Mongoose + Socket.io), `client/` (React + Vite + Tailwind CSS), `docker-compose.yml`, `.env.example`, `setup.ps1`.
- **Single Shared Mongoose Connection Pool (`server/src/config/db.js`):** Shared across REST endpoints and Socket.io gateway.
- **6 Core Mongoose Schemas & Indexes:** `User`, `Trip`, `ItineraryItem` (`{ tripId: 1, dayIndex: 1 }`), `VenueMetadata` (`{ destination: 1, "coordinates.lat": 1, "coordinates.lng": 1 }`), `ChatMessage`, `Interaction`.
- **JWT Auth (`<= 1h`) + Refresh Token + 4-Tier RBAC:** Enforced server-side across `Viewer`, `Planner`, `Leader`, and `Admin`.
- **Deterministic Offline Dataset (`144` venues across Lisbon, Tokyo, Paris):** Zero external API keys required.
- **UI Screen 1 (`/auth`) & Core Navigation Shells (`/dashboard`, `/trips/:tripId`, `/admin/venues`).**

## Seeded Demo Accounts (All 4 RBAC Roles)
| Role | Name | Email | Password | Dietary Tags | Daily Cap |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Leader** | Ananya Sharma | `ananya.sharma@example.com` | `Password123!` | vegetarian, vegan | $150/day |
| **Planner** | Rohit Verma | `rohit.verma@example.com` | `Password123!` | vegetarian | $150/day |
| **Planner** | Meera Patel | `meera.patel@example.com` | `Password123!` | vegan, gluten-free | $180/day |
| **Viewer** | Tanvi Rao | `viewer.guest@example.com` | `Password123!` | vegetarian | $120/day |
| **Admin** | Platform Admin | `admin@airbnb-warroom.local` | `AdminPass123!` | none | $300/day |

Active Invite Code: **`AB-7Q2K`** (`Lisbon, Portugal — Lisbon Coast & Alfama Escape`)

## Quick Start (Local Windows / Node 20+)
```powershell
.\setup.ps1
npm run dev:server
# In a second terminal:
npm run dev:client
```
