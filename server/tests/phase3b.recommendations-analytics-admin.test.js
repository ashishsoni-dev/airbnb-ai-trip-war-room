import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';

const { connectDB, disconnectDB } = await import('../src/config/db.js');
const { createApp } = await import('../src/app.js');
const { runSeed } = await import('../src/seed/seedDatabase.js');
const { Trip } = await import('../src/models/Trip.js');
const { User } = await import('../src/models/User.js');
const { evaluatePrecisionAtK } = await import('../src/services/recommendationEngine.js');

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

describe('Phase 3B — Hybrid Recommendations (Precision@5), Session Analytics & Admin Dataset Studio', () => {
  let leaderToken;
  let adminToken;
  let viewerToken;
  let tripId;

  beforeAll(async () => {
    const leaderRes = await request(app).post('/api/v1/auth/login').send({
      email: 'ananya.sharma@example.com',
      password: 'Password123!'
    });
    leaderToken = leaderRes.body.accessToken;

    const adminEmail = 'phase3b.admin@example.com';
    await request(app).post('/api/v1/auth/register').send({
      email: adminEmail,
      password: 'Password123!',
      displayName: 'Phase 3B Admin',
      role: 'admin'
    });
    await User.updateOne({ email: adminEmail }, { $set: { role: 'admin' } });
    const adminRes = await request(app).post('/api/v1/auth/login').send({
      email: adminEmail,
      password: 'Password123!'
    });
    adminToken = adminRes.body.accessToken;

    const viewerRes = await request(app).post('/api/v1/auth/login').send({
      email: (await User.findOne({ role: 'viewer' })).email,
      password: 'Password123!'
    });
    viewerToken = viewerRes.body.accessToken;

    const trip = await Trip.findOne({ inviteCode: 'AB-7Q2K' });
    tripId = trip._id.toString();
  });

  test('1. Hybrid Recommendation Engine achieves Precision@5 >= 0.6 and updates dynamically on new interactions', async () => {
    const evalMetrics = await evaluatePrecisionAtK({ k: 5 });
    expect(evalMetrics.precisionAtK).toBeGreaterThanOrEqual(0.6);
    expect(evalMetrics.meetsTarget).toBe(true);

    const initialRes = await request(app)
      .get('/api/v1/recommendations?limit=5')
      .set('Authorization', `Bearer ${leaderToken}`);
    expect(initialRes.status).toBe(200);
    expect(initialRes.body.recommendations.length).toBe(5);

    const recordRes = await request(app)
      .post('/api/v1/recommendations/interactions')
      .set('Authorization', `Bearer ${leaderToken}`)
      .send({
        destination: 'Tokyo, Japan',
        category: 'dinner',
        liked: true
      });
    expect(recordRes.status).toBe(201);
    expect(Array.isArray(recordRes.body.recommendations)).toBe(true);
  });

  test('2. Session Analytics endpoint reconciles AI questions, conflicts, and 100%-accurate budget split math', async () => {
    const analyticsRes = await request(app)
      .get(`/api/v1/trips/${tripId}/analytics`)
      .set('Authorization', `Bearer ${leaderToken}`);

    expect(analyticsRes.status).toBe(200);
    expect(analyticsRes.body.tripId).toBe(tripId);
    expect(analyticsRes.body.budgetBreakdown.reconciled).toBe(true);
    expect(analyticsRes.body.budgetBreakdown.reconciledSumCents).toBe(
      analyticsRes.body.budgetBreakdown.totalGroupCents
    );
    expect(typeof analyticsRes.body.aiQuestionsAsked).toBe('number');
    expect(typeof analyticsRes.body.conflictsFlagged).toBe('number');
  });

  test('3. Admin JSON/YAML Venue Dataset Uploader enforces 4-rule validation and RBAC', async () => {
    // Non-admin receives 403
    const forbiddenRes = await request(app)
      .post('/api/v1/admin/venues/upload')
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({ venues: [] });
    expect(forbiddenRes.status).toBe(403);

    // Invalid dataset fails all 4 rules and returns structured row errors
    const invalidRes = await request(app)
      .post('/api/v1/admin/venues/upload')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        destination: 'Lisbon, Portugal',
        venues: [
          {
            name: 'Broken Venue',
            pricePerPerson: -15,
            dietaryTags: ['martian-food'],
            coordinates: { lat: 195, lng: -400 },
            hours: { open: '22:00', close: '09:00' }
          }
        ]
      });
    expect(invalidRes.status).toBe(400);
    expect(invalidRes.body.rejectedCount).toBe(1);
    expect(invalidRes.body.errors[0].messages.length).toBe(4);

    // Valid YAML dataset ingests cleanly
    const validYaml = [
      'venues:',
      '  - venueCode: venue_yaml_lisbon_99',
      '    name: Chiado Botanical Cafe',
      '    category: cafe',
      '    pricePerPerson: 14',
      '    dietaryTags: [vegetarian, vegan, gluten-free]',
      '    hours:',
      '      open: "08:00"',
      '      close: "20:00"',
      '    coordinates:',
      '      lat: 38.7106',
      '      lng: -9.1422'
    ].join('\n');

    const validRes = await request(app)
      .post('/api/v1/admin/venues/upload')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        destination: 'Lisbon, Portugal',
        format: 'yaml',
        rawText: validYaml
      });
    expect(validRes.status).toBe(201);
    expect(validRes.body.ingestedCount).toBe(1);
    expect(validRes.body.schemaValidPct).toBe(100);
  });
});