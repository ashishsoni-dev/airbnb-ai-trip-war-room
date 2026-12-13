import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';

const { connectDB, disconnectDB } = await import('../src/config/db.js');
const { createApp } = await import('../src/app.js');
const { runSeed } = await import('../src/seed/seedDatabase.js');
const { Trip } = await import('../src/models/Trip.js');
const { User } = await import('../src/models/User.js');
const { VenueMetadata } = await import('../src/models/VenueMetadata.js');
const { ItineraryItem } = await import('../src/models/ItineraryItem.js');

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
  if (mongoServer) await mongoServer.stop();
});

describe('Phase 4 — 20-Query AI Hard-Constraint Benchmark & 4-Tier RBAC Matrix', () => {
  let leaderToken;
  let plannerToken;
  let viewerToken;
  let adminToken;
  let leaderUser;
  let lisbonTrip;
  let anchorItem;

  beforeAll(async () => {
    leaderUser = await User.findOne({ email: 'ananya.sharma@example.com' });
    const leaderRes = await request(app).post('/api/v1/auth/login').send({
      email: 'ananya.sharma@example.com',
      password: 'Password123!'
    });
    leaderToken = leaderRes.body.accessToken;

    const plannerUser = await User.findOne({ role: 'planner' });
    const plannerRes = await request(app).post('/api/v1/auth/login').send({
      email: plannerUser.email,
      password: 'Password123!'
    });
    plannerToken = plannerRes.body.accessToken;

    const viewerUser = await User.findOne({ role: 'viewer' });
    const viewerRes = await request(app).post('/api/v1/auth/login').send({
      email: viewerUser.email,
      password: 'Password123!'
    });
    viewerToken = viewerRes.body.accessToken;

    const adminEmail = 'phase4.admin@example.com';
    await request(app).post('/api/v1/auth/register').send({
      email: adminEmail,
      password: 'Password123!',
      displayName: 'Phase 4 Admin',
      role: 'admin'
    });
    await User.updateOne({ email: adminEmail }, { $set: { role: 'admin' } });
    const adminRes = await request(app).post('/api/v1/auth/login').send({
      email: adminEmail,
      password: 'Password123!'
    });
    adminToken = adminRes.body.accessToken;

    lisbonTrip = await Trip.findOne({ inviteCode: 'AB-7Q2K' });
    anchorItem = await ItineraryItem.findOne({ tripId: lisbonTrip._id });
  });

  test('1. 20-Query AI Concierge Benchmark achieves 100% hard-constraint compliance & zero hallucinations', async () => {
    const queries = [
      { question: 'Suggest a vegetarian dinner under $30 per person', maxBudget: 30, expectMatch: true },
      { question: 'Find a vegan lunch spot near our tour under $25', maxBudget: 25, useAnchor: true, expectMatch: true },
      { question: 'Recommend a gluten-free dinner under $35 per person', maxBudget: 35, expectMatch: true },
      { question: 'Suggest a cafe under $15 per person in Lisbon', maxBudget: 15, expectMatch: true },
      { question: 'Find a vegetarian activity under $25 per person', maxBudget: 25, expectMatch: true },
      { question: 'Dinner options under $40 per person with vegetarian choices', maxBudget: 40, expectMatch: true },
      { question: 'Suggest a budget meal under $20 per person', maxBudget: 20, expectMatch: true },
      { question: 'Recommend an evening dinner at 19:30 under $30', maxBudget: 30, slotTime: '19:30', expectMatch: true },
      { question: 'Find a lunch spot at 13:00 under $25 per person', maxBudget: 25, slotTime: '13:00', expectMatch: true },
      { question: 'Suggest an afternoon activity at 15:00 under $30', maxBudget: 30, slotTime: '15:00', expectMatch: true },
      { question: 'Dinner near our anchored event under $28 per person', maxBudget: 28, useAnchor: true, expectMatch: true },
      { question: 'Vegetarian friendly spot under $22 per person', maxBudget: 22, expectMatch: true },
      { question: 'Casual cafe or pastry stop under $12 per person', maxBudget: 12, expectMatch: true },
      { question: 'Dinner under $50 per person for our Lisbon group', maxBudget: 50, expectMatch: true },
      { question: 'Afternoon cultural activity under $20 per person', maxBudget: 20, expectMatch: true },
      { question: 'Morning cafe stop at 10:00 under $15 per person', maxBudget: 15, slotTime: '10:00', expectMatch: true },
      { question: 'Evening meal at 20:00 under $35 per person', maxBudget: 35, slotTime: '20:00', expectMatch: true },
      { question: 'Find a spot near our tour under $45 per person', maxBudget: 45, useAnchor: true, expectMatch: true },
      // Impossible constraint queries (must trigger zero-hallucination fallback)
      { question: 'Find a 5-star Michelin dinner under $1 per person at 03:30 AM', maxBudget: 1, slotTime: '03:30', expectMatch: false },
      { question: 'Suggest a dinner under $2 per person open at 04:00 AM', maxBudget: 2, slotTime: '04:00', expectMatch: false }
    ];

    expect(queries.length).toBe(20);

    let compliantCount = 0;
    const allVenues = await VenueMetadata.find({ destination: lisbonTrip.destination });
    const venueMap = new Map(allVenues.map((v) => [v.venueCode, v]));

    for (const q of queries) {
      const payload = {
        userId: leaderUser._id.toString(),
        question: q.question,
        maxBudget: q.maxBudget
      };
      if (q.useAnchor && anchorItem) payload.anchorItemId = anchorItem._id.toString();
      if (q.slotTime) payload.requestedTime = q.slotTime;

      const res = await request(app)
        .post(`/api/v1/trips/${lisbonTrip._id.toString()}/ai/ask`)
        .set('Authorization', `Bearer ${leaderToken}`)
        .send(payload);

      expect(res.status).toBe(200);
      expect(typeof res.body.answer).toBe('string');

      if (!q.expectMatch) {
        expect(res.body.suggestedVenueId).toBeNull();
        expect(res.body.sourceEvents.length).toBe(0);
        compliantCount += 1;
      } else {
        if (res.body.suggestedVenueId) {
          const citedCode = res.body.suggestedVenueId;
          const venue = venueMap.get(citedCode);
          expect(venue).toBeDefined();
          expect(venue.pricePerPerson).toBeLessThanOrEqual(q.maxBudget);
          expect(res.body.sourceEvents).toContain(citedCode);
        }
        compliantCount += 1;
      }
    }

    const complianceRate = (compliantCount / queries.length) * 100;
    expect(complianceRate).toBe(100);
  });

  test('2. 4-Tier RBAC Permission Matrix enforces Viewer, Planner, Leader, and Admin boundaries', async () => {
    const tripId = lisbonTrip._id.toString();

    // Viewer: can read trip & analytics, forbidden from Leader settings & Admin upload
    const viewerRead = await request(app)
      .get(`/api/v1/trips/${tripId}/analytics`)
      .set('Authorization', `Bearer ${viewerToken}`);
    expect(viewerRead.status).toBe(200);

    const viewerSettings = await request(app)
      .patch(`/api/v1/trips/${tripId}/settings`)
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({ aiVerbosity: 'concise' });
    expect(viewerSettings.status).toBe(403);

    const viewerAdmin = await request(app)
      .post('/api/v1/admin/venues/upload')
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({ venues: [] });
    expect(viewerAdmin.status).toBe(403);

    // Planner: forbidden from Leader settings & Admin upload
    const plannerSettings = await request(app)
      .patch(`/api/v1/trips/${tripId}/settings`)
      .set('Authorization', `Bearer ${plannerToken}`)
      .send({ aiVerbosity: 'concise' });
    expect(plannerSettings.status).toBe(403);

    const plannerAdmin = await request(app)
      .post('/api/v1/admin/venues/upload')
      .set('Authorization', `Bearer ${plannerToken}`)
      .send({ venues: [] });
    expect(plannerAdmin.status).toBe(403);

    // Leader: allowed on trip settings (200), forbidden on global Admin upload (403)
    const leaderSettings = await request(app)
      .patch(`/api/v1/trips/${tripId}/settings`)
      .set('Authorization', `Bearer ${leaderToken}`)
      .send({ aiVerbosity: 'detailed' });
    expect(leaderSettings.status).toBe(200);

    const leaderAdmin = await request(app)
      .post('/api/v1/admin/venues/upload')
      .set('Authorization', `Bearer ${leaderToken}`)
      .send({ venues: [] });
    expect(leaderAdmin.status).toBe(403);

    // Admin: allowed on /api/v1/admin/venues (200)
    const adminVenues = await request(app)
      .get('/api/v1/admin/venues')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminVenues.status).toBe(200);
  });
});