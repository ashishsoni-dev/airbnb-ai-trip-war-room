import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { createApp } from '../src/app.js';
import { runSeed } from '../src/seed/seedDatabase.js';

let mongoServer;
let app;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  const uri = mongoServer.getUri();
  process.env.MONGO_URI = uri;
  await connectDB(uri);
  await runSeed({ closeAfter: false });
  app = createApp();
}, 30000);

afterAll(async () => {
  await disconnectDB();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

describe('Phase 1 — Foundation, Auth, 4-Tier RBAC, Trips & Geospatial Venues', () => {
  let leaderToken;
  let leaderRefreshToken;
  let viewerToken;
  let plannerToken;
  let adminToken;
  let createdInviteCode;

  test('1. GET /api/v1/health confirms active shared DB pool', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.db.state).toBe('connected');
  });

  test('2. Auth login across all 4 RBAC roles issues short-lived JWT (<= 1h) + refreshToken', async () => {
    const leaderRes = await request(app).post('/api/v1/auth/login').send({
      email: 'ananya.sharma@example.com',
      password: 'Password123!'
    });
    expect(leaderRes.status).toBe(200);
    expect(leaderRes.body.user.role).toBe('leader');
    expect(leaderRes.body.expiresInSeconds).toBeLessThanOrEqual(3600);
    leaderToken = leaderRes.body.accessToken;
    leaderRefreshToken = leaderRes.body.refreshToken;

    const plannerRes = await request(app).post('/api/v1/auth/login').send({
      email: 'rohit.verma@example.com',
      password: 'Password123!'
    });
    expect(plannerRes.status).toBe(200);
    plannerToken = plannerRes.body.accessToken;

    const viewerRes = await request(app).post('/api/v1/auth/login').send({
      email: 'viewer.guest@example.com',
      password: 'Password123!'
    });
    expect(viewerRes.status).toBe(200);
    viewerToken = viewerRes.body.accessToken;

    const adminRes = await request(app).post('/api/v1/auth/login').send({
      email: 'admin@airbnb-warroom.local',
      password: 'AdminPass123!'
    });
    expect(adminRes.status).toBe(200);
    adminToken = adminRes.body.accessToken;
  });

  test('3. POST /api/v1/auth/refresh rotates refreshToken and issues fresh accessToken', async () => {
    const res = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: leaderRefreshToken });
    expect(res.status).toBe(200);
    expect(res.body.accessToken).toBeTruthy();
    expect(res.body.refreshToken).not.toBe(leaderRefreshToken);
    leaderToken = res.body.accessToken;
  });

  test('4. 4-Tier RBAC blocks Viewer & Planner (403) from /api/v1/admin/venues while Admin succeeds (200)', async () => {
    const viewerAttempt = await request(app)
      .get('/api/v1/admin/venues')
      .set('Authorization', `Bearer ${viewerToken}`);
    expect(viewerAttempt.status).toBe(403);

    const plannerAttempt = await request(app)
      .get('/api/v1/admin/venues')
      .set('Authorization', `Bearer ${plannerToken}`);
    expect(plannerAttempt.status).toBe(403);

    const adminAttempt = await request(app)
      .get('/api/v1/admin/venues')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminAttempt.status).toBe(200);
    expect(adminAttempt.body.stats.totalVenues).toBeGreaterThanOrEqual(144);
  });

  test('5. Leader creates Trip Room with unique inviteCode and Planner joins via inviteCode', async () => {
    const createRes = await request(app)
      .post('/api/v1/trips')
      .set('Authorization', `Bearer ${leaderToken}`)
      .send({
        title: 'Lisbon Weekend Sprint',
        destination: 'Lisbon, Portugal',
        startDate: '2026-11-20',
        endDate: '2026-11-23',
        totalBudget: 1500,
        maxParticipants: 6
      });
    expect(createRes.status).toBe(201);
    expect(createRes.body.inviteCode).toMatch(/^AB-[A-Z0-9]{4}$/);
    createdInviteCode = createRes.body.inviteCode;

    const joinRes = await request(app)
      .post('/api/v1/trips/join')
      .set('Authorization', `Bearer ${plannerToken}`)
      .send({ inviteCode: createdInviteCode });
    expect(joinRes.status).toBe(200);
    expect(joinRes.body.tripId).toBe(createRes.body.tripId);
  });

  test('6. GET /api/v1/destinations/:destination/venues filters accurately by Haversine radius', async () => {
    const res = await request(app).get(
      '/api/v1/destinations/Lisbon%2C%20Portugal/venues?near=38.7139,-9.1394&radiusKm=1.5'
    );
    expect(res.status).toBe(200);
    expect(res.body.venues.length).toBeGreaterThan(0);
    res.body.venues.forEach((v) => {
      expect(v.distanceKm).toBeLessThanOrEqual(1.5);
    });
  });
});
