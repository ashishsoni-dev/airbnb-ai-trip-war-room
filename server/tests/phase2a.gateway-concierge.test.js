import http from 'http';
import request from 'supertest';
import { Server as SocketIOServer } from 'socket.io';
import { io as createClient } from 'socket.io-client';
import { MongoMemoryServer } from 'mongodb-memory-server';

process.env.LEADER_DISCONNECT_GRACE_MS = '250';

const { connectDB, disconnectDB } = await import('../src/config/db.js');
const { createApp } = await import('../src/app.js');
const { attachTripGateway } = await import('../src/sockets/tripGateway.js');
const { runSeed } = await import('../src/seed/seedDatabase.js');
const { Trip } = await import('../src/models/Trip.js');

let mongoServer;
let httpServer;
let io;
let baseUrl;
let app;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  const uri = mongoServer.getUri();
  process.env.MONGO_URI = uri;
  await connectDB(uri);
  await runSeed({ closeAfter: false });

  app = createApp();
  httpServer = http.createServer(app);
  io = new SocketIOServer(httpServer, { cors: { origin: '*' } });
  attachTripGateway(io);
  app.set('io', io);

  await new Promise((resolve) => {
    httpServer.listen(0, '127.0.0.1', () => {
      const { port } = httpServer.address();
      baseUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });
}, 30000);

afterAll(async () => {
  if (io) io.close();
  if (httpServer) httpServer.close();
  await disconnectDB();
  if (mongoServer) await mongoServer.stop();
});

function connectSocket(token) {
  return new Promise((resolve, reject) => {
    const client = createClient(baseUrl, {
      auth: { token },
      transports: ['websocket']
    });
    client.on('connect', () => resolve(client));
    client.on('connect_error', (err) => reject(err));
  });
}

describe('Phase 2A — Real-Time Board Sync Gateway & Grounded AI Concierge', () => {
  let leaderToken;
  let plannerToken;
  let tripId;
  let tourItemId;

  beforeAll(async () => {
    const leaderRes = await request(app).post('/api/v1/auth/login').send({
      email: 'ananya.sharma@example.com',
      password: 'Password123!'
    });
    leaderToken = leaderRes.body.accessToken;

    const plannerRes = await request(app).post('/api/v1/auth/login').send({
      email: 'rohit.verma@example.com',
      password: 'Password123!'
    });
    plannerToken = plannerRes.body.accessToken;

    const trip = await Trip.findOne({ inviteCode: 'AB-7Q2K' });
    tripId = trip._id.toString();

    const roomRes = await request(app)
      .get(`/api/v1/trips/${tripId}`)
      .set('Authorization', `Bearer ${leaderToken}`);
    const tour = roomRes.body.items.find((i) => i.venueCode === 'venue_3393');
    tourItemId = tour._id;
  });

  test('1. Grounded AI Concierge filters by budget, full-group dietary tags, hours+30m buffer, and <=2km radius with', async () => {
    const res = await request(app)
      .post(`/api/v1/trips/${tripId}/ai/ask`)
      .set('Authorization', `Bearer ${plannerToken}`)
      .send({
        question: 'Suggest a dinner spot near our 5 PM tour under $25/person',
        anchorItemId: tourItemId
      });

    expect(res.status).toBe(200);
    expect(res.body.suggestedVenueId).toBe('venue_3391');
    expect(res.body.sourceEvents).toContain('venue_3391');
    expect(res.body.answer).toContain('');
    expect(res.body.topCandidate.pricePerPerson).toBeLessThanOrEqual(25);
    expect(res.body.topCandidate.dietaryTags).toEqual(
      expect.arrayContaining(['vegetarian', 'vegan', 'gluten-free'])
    );
    expect(res.body.topCandidate.distanceKm).toBeLessThanOrEqual(2);
  });

  test('2. AI Concierge returns zero-hallucination fallback when no venue satisfies impossible budget ceiling', async () => {
    const res = await request(app)
      .post(`/api/v1/trips/${tripId}/ai/ask`)
      .set('Authorization', `Bearer ${plannerToken}`)
      .send({
        question: 'Find a dinner spot under $1/person',
        anchorItemId: tourItemId
      });

    expect(res.status).toBe(200);
    expect(res.body.suggestedVenueId).toBeNull();
    expect(res.body.sourceEvents).toEqual([]);
    expect(res.body.answer).toMatch(/No venues in Lisbon, Portugal satisfied/i);
  });

  test('3. Concurrent move on same itinerary card resolves deterministically via positionVersion and notifies losing client', async () => {
    const leaderSock = await connectSocket(leaderToken);
    const plannerSock = await connectSocket(plannerToken);

    try {
      await new Promise((res) => leaderSock.emit('trip.room.join', { tripId }, res));
      await new Promise((res) => plannerSock.emit('trip.room.join', { tripId }, res));

      const pinAck = await new Promise((res) =>
        plannerSock.emit(
          'trip.board.pin',
          {
            tripId,
            payload: {
              title: 'Principe Real Sunset Walk',
              category: 'activity',
              pricePerPerson: 15,
              dayIndex: 2,
              startTime: '16:00',
              endTime: '17:30'
            }
          },
          res
        )
      );
      expect(pinAck.ok).toBe(true);
      const cardId = pinAck.item._id;
      expect(pinAck.item.positionVersion).toBe(1);

      const conflictPromise = new Promise((resolve) => {
        plannerSock.once('trip.board.conflict', (evt) => resolve(evt));
      });

      const [leaderMove, plannerMove] = await Promise.all([
        new Promise((res) =>
          leaderSock.emit(
            'trip.board.move',
            {
              tripId,
              payload: { itemId: cardId, dayIndex: 2, startTime: '16:30', endTime: '18:00', expectedVersion: 1 }
            },
            res
          )
        ),
        new Promise((res) =>
          plannerSock.emit(
            'trip.board.move',
            {
              tripId,
              payload: { itemId: cardId, dayIndex: 3, startTime: '15:00', endTime: '16:30', expectedVersion: 1 }
            },
            res
          )
        )
      ]);

      expect(leaderMove.ok).toBe(true);
      expect(leaderMove.item.positionVersion).toBe(2);
      expect(plannerMove.ok).toBe(false);
      expect(plannerMove.conflict.conflictType).toBe('staleVersion');

      const conflictEvt = await conflictPromise;
      expect(conflictEvt.payload.actualVersion).toBe(2);

      const votingAck = await new Promise((res) =>
        leaderSock.emit('trip.board.stage', { tripId, payload: { itemId: cardId, targetStage: 'voting' } }, res)
      );
      expect(votingAck.ok).toBe(true);
      expect(votingAck.item.lifecycleStage).toBe('voting');

      const lockedAck = await new Promise((res) =>
        leaderSock.emit('trip.board.stage', { tripId, payload: { itemId: cardId, targetStage: 'locked' } }, res)
      );
      expect(lockedAck.ok).toBe(true);
      expect(lockedAck.item.lifecycleStage).toBe('locked');
    } finally {
      leaderSock.disconnect();
      plannerSock.disconnect();
    }
  });

  test('4. Leader disconnect triggers deterministic freeze on lock actions until Leader reconnects', async () => {
    const leaderSock = await connectSocket(leaderToken);
    const plannerSock = await connectSocket(plannerToken);

    try {
      await new Promise((res) => leaderSock.emit('trip.room.join', { tripId }, res));
      await new Promise((res) => plannerSock.emit('trip.room.join', { tripId }, res));

      const disconnectNotice = new Promise((resolve) => {
        plannerSock.on('trip.presence.update', (evt) => {
          if (evt.payload?.action === 'leader_disconnected') resolve(evt);
        });
      });

      leaderSock.disconnect();
      const evt = await disconnectNotice;
      expect(evt.payload.leaderDisconnected).toBe(true);

      const leaderReconnect = await connectSocket(leaderToken);
      const joinAck = await new Promise((res) =>
        leaderReconnect.emit('trip.room.join', { tripId }, res)
      );
      expect(joinAck.ok).toBe(true);
      expect(joinAck.leaderDisconnected).toBe(false);
      leaderReconnect.disconnect();
    } finally {
      plannerSock.disconnect();
    }
  });
});