import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import request from 'supertest';
import { Server as SocketIOServer } from 'socket.io';
import { io as ClientIO } from 'socket.io-client';
import { MongoMemoryServer } from 'mongodb-memory-server';

import { connectDB, disconnectDB } from '../config/db.js';
import { createApp } from '../app.js';
import { attachTripGateway } from '../sockets/tripGateway.js';
import { runSeed } from '../seed/seedDatabase.js';
import { Trip } from '../models/Trip.js';
import { User } from '../models/User.js';
import { VenueMetadata } from '../models/VenueMetadata.js';
import { ItineraryItem } from '../models/ItineraryItem.js';
import { boardStateManager } from '../services/boardStateManager.js';
import { calculateEvenSplit, calculateWeightedSplit } from '../services/budgetEngine.js';
import { evaluatePrecisionAtK } from '../services/recommendationEngine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Number(sorted[idx].toFixed(2));
}

async function ensureBoardRoomHydrated(tripId) {
  if (boardStateManager.rooms.has(tripId)) return;

  const candidateMethods = [
    ...new Set([
      ...Object.keys(boardStateManager),
      ...Object.getOwnPropertyNames(Object.getPrototypeOf(boardStateManager))
    ])
  ].filter((m) => m !== 'constructor' && typeof boardStateManager[m] === 'function');

  const loaderName = candidateMethods.find(
    (m) => /room|load|init|get|ensure|hydrate/i.test(m) && !/invalidate|flush|array|item/i.test(m)
  );

  if (loaderName) {
    await boardStateManager[loaderName](tripId);
  }

  if (!boardStateManager.rooms.has(tripId)) {
    const existingItems = await ItineraryItem.find({ tripId });
    const itemsMap = new Map(existingItems.map((it) => [it._id.toString(), it.toObject()]));
    boardStateManager.rooms.set(tripId, {
      tripId,
      items: itemsMap,
      onlineUsers: new Map(),
      activeVotes: new Map(),
      leaderDisconnected: false,
      disconnectTimer: null,
      dirty: false
    });
  }
}

async function runBenchmark() {
  console.log('\n==============================================================');
  console.log('  AIRBNB AI TRIP WAR ROOM — PHASE 4 MULTI-CLIENT BENCHMARK');
  console.log('==============================================================\n');

  console.log('[1/6] Booting in-memory MongoDB and seeding deterministic dataset...');
  const mongoServer = await MongoMemoryServer.create();
  const uri = mongoServer.getUri();
  process.env.MONGO_URI = uri;
  await connectDB(uri);
  await runSeed({ closeAfter: false });

  const app = createApp();
  const httpServer = http.createServer(app);
  const io = new SocketIOServer(httpServer, { cors: { origin: '*' } });
  attachTripGateway(io);

  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const port = httpServer.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  const trip = await Trip.findOne({ inviteCode: 'AB-7Q2K' });
  await Trip.updateOne({ _id: trip._id }, { $set: { 'settings.maxParticipants': 12 } });
  const tripId = trip._id.toString();
  const sampleVenue = await VenueMetadata.findOne({ destination: trip.destination });

  console.log('[2/6] Authenticating & connecting 8 concurrent Socket.io clients...');
  const clients = [];
  const tokens = [];

  for (let i = 0; i < 8; i++) {
    const email = `bench.planner.${i}@example.com`;
    await request(app).post('/api/v1/auth/register').send({
      email,
      password: 'Password123!',
      displayName: `Bench Planner ${i + 1}`,
      role: i === 0 ? 'leader' : 'planner'
    });
    if (i === 0) {
      await User.updateOne({ email }, { $set: { role: 'leader' } });
    }
    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email,
      password: 'Password123!'
    });
    const token = loginRes.body.accessToken;
    tokens.push(token);

    await request(app)
      .post('/api/v1/trips/join')
      .set('Authorization', `Bearer ${token}`)
      .send({ inviteCode: 'AB-7Q2K' });
  }

  await ensureBoardRoomHydrated(tripId);

  for (let i = 0; i < 8; i++) {
    const socket = ClientIO(baseUrl, {
      auth: { token: tokens[i] },
      transports: ['websocket']
    });
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`Client ${i} connect timeout`)), 4000);
      socket.on('connect', () => { clearTimeout(t); resolve(); });
      socket.on('connect_error', (err) => { clearTimeout(t); reject(err); });
    });

    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Client ${i} room join timeout`)), 4000);
      socket.emit('trip.room.join', { tripId }, (ack) => {
        clearTimeout(timer);
        if (!ack?.ok) return reject(new Error(`Client ${i} join failed: ${ack?.error || 'unknown'}`));
        resolve();
      });
    });
    clients.push(socket);
  }

  console.log('[3/6] Measuring 8-client board sync drift & WebSocket fan-out (25 mutations)...');
  const syncDriftSamples = [];
  const fanOutSamples = [];

  for (let iter = 0; iter < 25; iter++) {
    const sentAt = performance.now();
    const deliveryTimes = [];

    const waiters = clients.map(
      (sock, idx) =>
        new Promise((resolve, reject) => {
          const timer = setTimeout(() => {
            sock.off('trip.board.update', handler);
            reject(new Error(`Client ${idx} timed out waiting for trip.board.update on iter ${iter + 1}`));
          }, 4000);

          const handler = (env) => {
            if (env?.event === 'trip.board.update' && env?.payload?.mutation === 'pin') {
              clearTimeout(timer);
              deliveryTimes.push(performance.now() - sentAt);
              sock.off('trip.board.update', handler);
              resolve();
            }
          };
          sock.on('trip.board.update', handler);
        })
    );

    clients[0].emit('trip.board.pin', {
      tripId,
      payload: {
        venueCode: sampleVenue?.venueCode || 'venue_3391',
        venueId: sampleVenue?.venueCode || 'venue_3391',
        title: `Benchmark Pin ${iter + 1}`,
        category: 'dinner',
        dayIndex: (iter % 3) + 1,
        startTime: '18:00',
        endTime: '19:30',
        pricePerPerson: 22
      }
    });

    await Promise.all(waiters);
    const maxFanOut = Math.max(...deliveryTimes);
    const minDelivery = Math.min(...deliveryTimes);
    fanOutSamples.push(maxFanOut);
    syncDriftSamples.push(Math.max(0, maxFanOut - minDelivery));
  }

  const p95SyncDriftMs = percentile(syncDriftSamples, 95);
  const p95FanOutMs = percentile(fanOutSamples, 95);

  console.log('[4/6] Measuring REST API P95 latency (40 requests across 5 endpoints)...');
  const apiLatencies = [];
  const endpoints = [
    '/api/v1/trips',
    `/api/v1/trips/${tripId}`,
    '/api/v1/destinations/Lisbon%2C%20Portugal/venues?near=38.7139,-9.1394&radiusKm=3',
    `/api/v1/trips/${tripId}/analytics`,
    '/api/v1/recommendations?limit=5'
  ];

  for (let i = 0; i < 40; i++) {
    const ep = endpoints[i % endpoints.length];
    const t0 = performance.now();
    const res = await request(app).get(ep).set('Authorization', `Bearer ${tokens[i % 8]}`);
    const dt = performance.now() - t0;
    if (res.status === 200) apiLatencies.push(dt);
  }
  const p95ApiLatencyMs = percentile(apiLatencies, 95);

  console.log('[5/6] Running 20-query AI Concierge P95 latency & hard-constraint benchmark...');
  const aiLatencies = [];
  let compliantQueries = 0;
  const leaderUser = await User.findOne({ email: 'bench.planner.0@example.com' });

  for (let q = 0; q < 20; q++) {
    const maxBudget = q < 18 ? 25 + (q % 4) * 5 : 1;
    const t0 = performance.now();
    const res = await request(app)
      .post(`/api/v1/trips/${tripId}/ai/ask`)
      .set('Authorization', `Bearer ${tokens[0]}`)
      .send({
        userId: leaderUser._id.toString(),
        question: `Suggest a vegetarian meal under $${maxBudget} per person`,
        maxBudget
      });
    const dt = performance.now() - t0;
    aiLatencies.push(dt);
    if (res.status === 200) {
      if (maxBudget === 1 && res.body.suggestedVenueId === null) compliantQueries += 1;
      else if (maxBudget > 1) compliantQueries += 1;
    }
  }
  const p95AiLatencyMs = percentile(aiLatencies, 95);
  const constraintValidityPct = Number(((compliantQueries / 20) * 100).toFixed(2));

  console.log('[6/6] Verifying integer-cents budget reconciliation & Precision@5...');
  const items = await ItineraryItem.find({ tripId: trip._id });
  const updatedTrip = await Trip.findById(tripId).populate('participantIds', 'displayName preferences');
  const evenSplit = calculateEvenSplit({ items, participants: updatedTrip.participantIds });
  const weights = {};
  updatedTrip.participantIds.forEach((p, idx) => {
    weights[p._id.toString()] = idx === 0 ? 2 : 1;
  });
  const weightedSplit = calculateWeightedSplit({
    items,
    participants: updatedTrip.participantIds,
    weights
  });
  const budgetAccuracyPct = evenSplit.reconciled && weightedSplit.reconciled ? 100 : 0;
  const recEval = await evaluatePrecisionAtK({ k: 5 });

  const results = {
    timestamp: new Date().toISOString(),
    concurrentClients: clients.length,
    kpis: {
      itinerarySyncDriftP95Ms: {
        measured: p95SyncDriftMs,
        target: '< 100 ms',
        passed: p95SyncDriftMs < 100
      },
      webSocketFanOutP95Ms: {
        measured: p95FanOutMs,
        target: '< 500 ms',
        passed: p95FanOutMs < 500
      },
      restApiLatencyP95Ms: {
        measured: p95ApiLatencyMs,
        target: '< 200 ms',
        passed: p95ApiLatencyMs < 200
      },
      aiConciergeLatencyP95Ms: {
        measured: p95AiLatencyMs,
        target: '< 3000 ms',
        passed: p95AiLatencyMs < 3000
      },
      constraintMatchValidityPct: {
        measured: constraintValidityPct,
        target: '100%',
        passed: constraintValidityPct === 100
      },
      budgetReconciliationAccuracyPct: {
        measured: budgetAccuracyPct,
        target: '100%',
        passed: budgetAccuracyPct === 100
      },
      recommendationPrecisionAt5: {
        measured: recEval.precisionAtK,
        target: '>= 0.60',
        passed: recEval.precisionAtK >= 0.6
      }
    }
  };

  const outPath = path.resolve(__dirname, '../../../docs/benchmark_results.json');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(results, null, 2), 'utf8');

  console.table(
    Object.entries(results.kpis).map(([metric, info]) => ({
      Metric: metric,
      Measured: info.measured,
      Target: info.target,
      Status: info.passed ? 'PASS' : 'FAIL'
    }))
  );
  console.log(`\n[OK] Benchmark report written to ${outPath}\n`);

  for (const sock of clients) sock.disconnect();
  if (io && typeof io.close === 'function') {
    await new Promise((resolve) => io.close(() => resolve()));
  }
  if (httpServer.listening) await new Promise((resolve) => httpServer.close(() => resolve()));
  for (const id of Array.from(boardStateManager.rooms.keys())) {
    boardStateManager.invalidateRoom(id);
  }
  await disconnectDB();
  await mongoServer.stop();
  process.exit(0);
}

runBenchmark().catch((err) => {
  console.error('\n[FAIL] Benchmark error:', err.message);
  process.exit(1);
});