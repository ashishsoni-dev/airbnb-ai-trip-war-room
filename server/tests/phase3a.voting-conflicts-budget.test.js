import http from 'http';
import request from 'supertest';
import { Server as SocketIOServer } from 'socket.io';
import { io as createClient } from 'socket.io-client';
import { MongoMemoryServer } from 'mongodb-memory-server';

const { connectDB, disconnectDB } = await import('../src/config/db.js');
const { createApp } = await import('../src/app.js');
const { attachTripGateway } = await import('../src/sockets/tripGateway.js');
const { runSeed } = await import('../src/seed/seedDatabase.js');
const { Trip } = await import('../src/models/Trip.js');
const { boardStateManager } = await import('../src/services/boardStateManager.js');
const { calculateEvenSplit, calculateWeightedSplit } = await import('../src/services/budgetEngine.js');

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
  if (io) await new Promise((resolve) => io.close(() => resolve()));
  if (httpServer && httpServer.listening) await new Promise((resolve) => httpServer.close(() => resolve()));
  for (const id of Array.from(boardStateManager.rooms.keys())) { boardStateManager.invalidateRoom(id); }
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

describe('Phase 3A — Conflict Detector (<1s), Contested-Slot Voting & Integer-Cents Budget Engine', () => {
  let leaderToken;
  let plannerToken;
  let tripId;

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
  });

  test('1. Integer-cents Even & Weighted budget splits reconcile 100% with zero floating-point drift', () => {
    const mockParticipants = [
      { _id: 'u_1', displayName: 'Ananya', preferences: { budgetCeiling: 150 } },
      { _id: 'u_2', displayName: 'Rohit', preferences: { budgetCeiling: 30 } },
      { _id: 'u_3', displayName: 'Meera', preferences: { budgetCeiling: 120 } }
    ];

    // $100.00 split evenly 3 ways -> 3334 + 3333 + 3333 = 10000 cents ($100.00 exact)
    const even = calculateEvenSplit({
      participants: mockParticipants,
      overrideTotalCents: 10000
    });
    expect(even.reconciled).toBe(true);
    expect(even.reconciledSumCents).toBe(10000);
    expect(even.splits.map((s) => s.shareCents)).toEqual([3334, 3333, 3333]);
    expect(even.splits.find((s) => s.userId === 'u_2').ceilingBreached).toBe(true);

    // $100.00 split weighted 1:2:4 -> 1429 + 2857 + 5714 = 10000 cents ($100.00 exact)
    const weighted = calculateWeightedSplit({
      participants: mockParticipants,
      weights: { u_1: 1, u_2: 2, u_3: 4 },
      overrideTotalCents: 10000
    });
    expect(weighted.reconciled).toBe(true);
    expect(weighted.reconciledSumCents).toBe(10000);
    expect(weighted.splits.map((s) => s.shareCents)).toEqual([1429, 2857, 5714]);
  });

  test('2. Pinning an overlapping / over-budget item emits trip.board.conflict to all clients in < 1 second', async () => {
    const leaderSock = await connectSocket(leaderToken);
    const plannerSock = await connectSocket(plannerToken);

    try {
      await new Promise((res) => leaderSock.emit('trip.room.join', { tripId }, res));
      await new Promise((res) => plannerSock.emit('trip.room.join', { tripId }, res));

      const conflictReceived = new Promise((resolve) => {
        const startedAt = Date.now();
        plannerSock.once('trip.board.conflict', (evt) => {
          resolve({ evt, elapsedMs: Date.now() - startedAt });
        });
      });

      const pinAck = await new Promise((res) =>
        leaderSock.emit(
          'trip.board.pin',
          {
            tripId,
            payload: {
              title: 'Overlapping Luxury Yacht Charter',
              category: 'activity',
              pricePerPerson: 180,
              dayIndex: 1,
              startTime: '17:30',
              endTime: '19:30'
            }
          },
          res
        )
      );
      expect(pinAck.ok).toBe(true);

      const { evt, elapsedMs } = await conflictReceived;
      expect(elapsedMs).toBeLessThan(1000);
      expect(['overlap', 'budgetBreach']).toContain(evt.payload.conflictType);
      expect(evt.payload.conflicts.length).toBeGreaterThanOrEqual(2);
    } finally {
      leaderSock.disconnect();
      plannerSock.disconnect();
    }
  });

  test('3. Contested-slot timed vote opens, tallies live votes, and resolves identically on all connected clients', async () => {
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
              venueCode: 'venue_3391',
              title: 'Taberna da Rua Dinner',
              category: 'dinner',
              pricePerPerson: 22,
              dayIndex: 2,
              startTime: '19:30',
              endTime: '21:00'
            }
          },
          res
        )
      );
      const itemId = pinAck.item._id;

      const resolvedPromise = new Promise((resolve) => {
        plannerSock.once('trip.vote.resolved', (evt) => resolve(evt));
      });

      const openAck = await new Promise((res) =>
        leaderSock.emit(
          'trip.vote.open',
          {
            tripId,
            payload: {
              itemId,
              candidates: [
                { venueId: 'venue_3391', name: 'Taberna da Rua', pricePerPerson: 22 },
                { venueId: 'venue_3395', name: 'Bairro Alto Green Bistro', pricePerPerson: 24 }
              ],
              durationMs: 400
            }
          },
          res
        )
      );
      expect(openAck.ok).toBe(true);

      // Both Leader and Planner vote for Bairro Alto Green Bistro
      const cast1 = await new Promise((res) =>
        leaderSock.emit('trip.vote.cast', { tripId, payload: { itemId, choiceVenueId: 'venue_3395' } }, res)
      );
      const cast2 = await new Promise((res) =>
        plannerSock.emit('trip.vote.cast', { tripId, payload: { itemId, choiceVenueId: 'venue_3395' } }, res)
      );
      expect(cast1.ok).toBe(true);
      expect(cast2.tally.venue_3395).toBe(2);

      // Wait for automatic countdown resolution
      const resolvedEvt = await resolvedPromise;
      expect(resolvedEvt.payload.winningVenueId).toBe('venue_3395');
      expect(resolvedEvt.payload.winningCandidate.name).toBe('Bairro Alto Green Bistro');

      // Verify REST /budget endpoint reconciles 100%
      const budgetRes = await request(app)
        .get(`/api/v1/trips/${tripId}/budget?mode=even`)
        .set('Authorization', `Bearer ${leaderToken}`);
      expect(budgetRes.status).toBe(200);
      expect(budgetRes.body.reconciled).toBe(true);
    } finally {
      leaderSock.disconnect();
      plannerSock.disconnect();
    }
  });
});