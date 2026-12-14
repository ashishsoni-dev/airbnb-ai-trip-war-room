# START HERE - Reviewer Quick-Start Guide
**Project:** Airbnb - AI Trip War Room (Track A - Full-Stack)

## 1. 3-Minute Offline Startup
1. Install dependencies:
   `npm install --prefix server && npm install --prefix client`
2. Seed deterministic dataset (Lisbon, Tokyo, Paris + 4 RBAC roles):
   `npm run seed --prefix server`
3. Start backend and frontend in separate terminals:
   `npm run dev --prefix server`
   `npm run dev --prefix client`
4. Open `http://localhost:5173/auth` in two browser windows (normal + incognito) to test real-time multi-user sync.

## 2. Seeded Demo Accounts
- **Leader:** `ananya.sharma@example.com` / `Password123!` (Invite Code: `AB-7Q2K`)
- **Planner:** `rohit.verma@example.com` / `Password123!`
- **Viewer:** `viewer.guest@example.com` / `Password123!`
- **Admin:** `admin@airbnb-warroom.local` / `AdminPass123!`

## 3. Automated Tests & Benchmarks
- Run Jest test suite (5 suites / 18 tests): `npm test --prefix server`
- Run 8-client load & KPI benchmark: `npm run benchmark`