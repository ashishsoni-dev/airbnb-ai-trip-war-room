import { calculateEvenSplit, calculateWeightedSplit } from '../services/budgetEngine.js';
import { evaluateRoomConflicts } from '../services/conflictDetector.js';
import { Router } from 'express';
import { Trip } from '../models/Trip.js';
import { ItineraryItem } from '../models/ItineraryItem.js';
import { ChatMessage } from '../models/ChatMessage.js';
import { requireAuth } from '../middleware/jwtAuth.js';
import { requireRole, requireTripRole } from '../middleware/rbac.js';
import { generateInviteCode } from '../utils/geo.js';

const router = Router();

/**
 * POST /api/v1/trips
 * Creates a new Trip Room (PRD Section 7.3.1). Requires Leader or Admin role.
 */
router.post('/', requireAuth, requireRole('leader', 'admin'), async (req, res, next) => {
  try {
    const {
      title,
      destination,
      startDate,
      endDate,
      totalBudget = 1200,
      maxParticipants = 8,
      aiVerbosity = 'concise'
    } = req.body || {};

    if (!destination || !startDate || !endDate) {
      return res.status(400).json({ error: 'destination, startDate, and endDate are required.' });
    }

    const numericBudget = Math.max(0, Number(totalBudget) || 0);
    const totalBudgetCents = Math.round(numericBudget * 100);

    let inviteCode = generateInviteCode();
    // Guarantee uniqueness
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const collision = await Trip.findOne({ inviteCode });
      if (!collision) break;
      inviteCode = generateInviteCode();
    }

    const roomTitle = title?.trim() || `${destination} Group Escape`;

    const trip = await Trip.create({
      inviteCode,
      title: roomTitle,
      leaderUserId: req.user.id,
      destination: String(destination).trim(),
      startDate: String(startDate).trim(),
      endDate: String(endDate).trim(),
      totalBudget: numericBudget,
      totalBudgetCents,
      participantIds: [req.user.id],
      participantRoles: { [req.user.id]: 'leader' },
      status: 'drafting',
      settings: {
        maxParticipants: Math.min(50, Math.max(2, Number(maxParticipants) || 8)),
        aiVerbosity: ['concise', 'detailed'].includes(aiVerbosity) ? aiVerbosity : 'concise',
        lockRoom: false
      }
    });

    await ChatMessage.create({
      tripId: trip._id,
      userId: null,
      senderName: 'AI Concierge',
      type: 'system',
      body: `Trip Room "${roomTitle}" created for ${trip.destination}. Share invite code ${trip.inviteCode} to collaborate.`
    });

    return res.status(201).json({
      tripId: trip._id.toString(),
      inviteCode: trip.inviteCode,
      title: trip.title,
      destination: trip.destination,
      startDate: trip.startDate,
      endDate: trip.endDate,
      totalBudget: trip.totalBudget,
      status: trip.status,
      leaderUserId: trip.leaderUserId.toString(),
      createdAt: trip.createdAt
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/v1/trips
 * Lists active & past Trip Rooms for the authenticated user (or all rooms for Admin).
 */
router.get('/', requireAuth, async (req, res, next) => {
  try {
    const query = req.user.role === 'admin' ? {} : { participantIds: req.user.id };
    const trips = await Trip.find(query)
      .populate('leaderUserId', 'displayName email role')
      .populate('participantIds', 'displayName email role preferences')
      .sort({ createdAt: -1 });

    const enriched = await Promise.all(
      trips.map(async (trip) => {
        const items = await ItineraryItem.find({ tripId: trip._id }).select(
          'lifecycleStage pricePerPerson'
        );
        const activeVotes = items.filter((i) => i.lifecycleStage === 'voting').length;
        const lockedCount = items.filter((i) => i.lifecycleStage === 'locked').length;
        return {
          tripId: trip._id.toString(),
          tripCode: trip.tripCode,
          inviteCode: trip.inviteCode,
          title: trip.title,
          destination: trip.destination,
          startDate: trip.startDate,
          endDate: trip.endDate,
          totalBudget: trip.totalBudget,
          status: trip.status,
          leader: trip.leaderUserId,
          participants: trip.participantIds,
          participantCount: trip.participantIds.length,
          itemCount: items.length,
          lockedCount,
          activeVotes,
          settings: trip.settings,
          createdAt: trip.createdAt
        };
      })
    );

    return res.status(200).json({ trips: enriched });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/v1/trips/join
 * Joins an existing Trip Room via inviteCode.
 */
router.post('/join', requireAuth, async (req, res, next) => {
  try {
    const { inviteCode, role } = req.body || {};
    if (!inviteCode) {
      return res.status(400).json({ error: 'inviteCode is required.' });
    }

    const trip = await Trip.findOne({ inviteCode: String(inviteCode).trim().toUpperCase() });
    if (!trip) {
      return res.status(404).json({ error: 'Trip Room not found for that invite code.' });
    }

    if (trip.settings?.lockRoom) {
      return res.status(403).json({ error: 'This Trip Room is currently locked by the Leader.' });
    }

    const uid = req.user.id;
    const isMember = trip.participantIds.some((id) => id.toString() === uid);

    if (!isMember) {
      if (trip.participantIds.length >= (trip.settings?.maxParticipants || 12)) {
        return res.status(409).json({ error: 'Trip Room has reached maximum participant capacity.' });
      }
      trip.participantIds.push(uid);
      const roomRole =
        role === 'viewer' || req.user.role === 'viewer' ? 'viewer' : 'planner';
      trip.participantRoles.set(uid, roomRole);
      await trip.save();

      await ChatMessage.create({
        tripId: trip._id,
        userId: uid,
        senderName: 'System',
        type: 'system',
        body: `${req.user.displayName} joined the War Room as ${roomRole}.`
      });
    }

    return res.status(200).json({
      tripId: trip._id.toString(),
      inviteCode: trip.inviteCode,
      title: trip.title,
      destination: trip.destination,
      role: trip.participantRoles.get(uid) || 'planner'
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/v1/trips/:id
 * Returns full authoritative Trip Room state (trip metadata, items, chat history, participants).
 */
router.get('/:id', requireAuth, requireTripRole('viewer', 'planner', 'leader', 'admin'), async (req, res, next) => {
  try {
    const trip = await Trip.findById(req.params.id)
      .populate('leaderUserId', 'displayName email role preferences')
      .populate('participantIds', 'displayName email role preferences');

    const items = await ItineraryItem.find({ tripId: trip._id }).sort({
      dayIndex: 1,
      startTime: 1
    });

    const messages = await ChatMessage.find({ tripId: trip._id })
      .sort({ ts: 1 })
      .limit(100);

    // Compute group intersection of dietary tags & minimum individual daily ceiling
    const participants = trip.participantIds || [];
    const allDietarySets = participants.map((p) => p.preferences?.dietaryTags || []);
    const groupDietaryConstraints = Array.from(new Set(allDietarySets.flat()));
    const ceilings = participants
      .map((p) => p.preferences?.budgetCeiling)
      .filter((c) => typeof c === 'number' && c > 0);
    const strictestDailyCeiling = ceilings.length > 0 ? Math.min(...ceilings) : 150;

    return res.status(200).json({
      trip: {
        tripId: trip._id.toString(),
        tripCode: trip.tripCode,
        inviteCode: trip.inviteCode,
        title: trip.title,
        destination: trip.destination,
        startDate: trip.startDate,
        endDate: trip.endDate,
        totalBudget: trip.totalBudget,
        totalBudgetCents: trip.totalBudgetCents,
        status: trip.status,
        leader: trip.leaderUserId,
        participants,
        participantRoles: Object.fromEntries(trip.participantRoles || []),
        settings: trip.settings,
        currentUserRoomRole: req.tripRole,
        groupConstraints: {
          requiredDietaryTags: groupDietaryConstraints,
          strictestDailyCeiling
        }
      },
      items,
      messages
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * PATCH /api/v1/trips/:id/settings
 * Leader-only room settings mutation (PRD Section 10.1).
 */
router.patch(
  '/:id/settings',
  requireAuth,
  requireTripRole('leader', 'admin'),
  async (req, res, next) => {
    try {
      const { maxParticipants, aiVerbosity, lockRoom, status } = req.body || {};
      const trip = req.trip;

      if (maxParticipants !== undefined) {
        trip.settings.maxParticipants = Math.min(50, Math.max(2, Number(maxParticipants) || 12));
      }
      if (aiVerbosity && ['concise', 'detailed'].includes(aiVerbosity)) {
        trip.settings.aiVerbosity = aiVerbosity;
      }
      if (typeof lockRoom === 'boolean') {
        trip.settings.lockRoom = lockRoom;
      }
      if (status && ['drafting', 'live', 'finalized', 'completed'].includes(status)) {
        trip.status = status;
      }

      await trip.save();
      return res.status(200).json({
        tripId: trip._id.toString(),
        status: trip.status,
        settings: trip.settings
      });
    } catch (err) {
      return next(err);
    }
  }
);


router.get(
  '/:id/budget',
  requireAuth,
  requireTripRole('viewer', 'planner', 'leader', 'admin'),
  async (req, res, next) => {
    try {
      const trip = await Trip.findById(req.params.id).populate(
        'participantIds',
        'displayName email role preferences'
      );
      if (!trip) return res.status(404).json({ error: 'Trip Room not found.' });

      const items = await ItineraryItem.find({ tripId: trip._id });
      const mode = String(req.query.mode || 'even').toLowerCase();
      const weights = {};
      if (req.query.weights) {
        String(req.query.weights)
          .split(',')
          .forEach((pair) => {
            const [uid, w] = pair.split(':');
            if (uid && Number(w) > 0) weights[uid.trim()] = Number(w);
          });
      }

      const result =
        mode === 'weighted'
          ? calculateWeightedSplit({ items, participants: trip.participantIds || [], weights })
          : calculateEvenSplit({ items, participants: trip.participantIds || [] });

      return res.status(200).json({
        tripId: trip._id.toString(),
        tripBudgetDollars: trip.totalBudget,
        ...result
      });
    } catch (err) {
      return next(err);
    }
  }
);

router.get(
  '/:id/conflicts',
  requireAuth,
  requireTripRole('viewer', 'planner', 'leader', 'admin'),
  async (req, res, next) => {
    try {
      const items = await ItineraryItem.find({ tripId: req.params.id });
      const conflicts = await evaluateRoomConflicts({
        tripId: req.params.id,
        items,
        io: null,
        persist: false
      });
      return res.status(200).json({ tripId: req.params.id, conflicts });
    } catch (err) {
      return next(err);
    }
  }
);


router.get(
  '/:id/analytics',
  requireAuth,
  requireTripRole('viewer', 'planner', 'leader', 'admin'),
  async (req, res, next) => {
    try {
      const trip = await Trip.findById(req.params.id).populate(
        'participantIds',
        'displayName email role preferences'
      );
      if (!trip) return res.status(404).json({ error: 'Trip Room not found.' });

      const items = await ItineraryItem.find({ tripId: trip._id });
      const messages = await ChatMessage.find({ tripId: trip._id }).sort({ ts: 1 });

      const aiQuestionsAsked = messages.filter((m) => m.type === 'ai_answer').length;
      const conflictEvents = messages.filter((m) => m.type === 'conflict');
      const conflictsFlagged = conflictEvents.length;

      // Current live conflicts check to compute resolved count
      const liveConflicts = await evaluateRoomConflicts({
        tripId: trip._id,
        items,
        io: null,
        persist: false
      });
      const conflictsResolved = Math.max(0, conflictsFlagged - liveConflicts.length);

      const firstTs = messages.length > 0 ? messages[0].ts : new Date(trip.createdAt).getTime();
      const lastTs = messages.length > 0 ? messages[messages.length - 1].ts : Date.now();
      const elapsedHours = Math.max(0.5, Number(((lastTs - firstTs) / 3600000).toFixed(1)));

      const stageBreakdown = {
        drafting: items.filter((i) => i.lifecycleStage === 'drafting').length,
        voting: items.filter((i) => i.lifecycleStage === 'voting').length,
        locked: items.filter((i) => i.lifecycleStage === 'locked').length
      };

      const budgetBreakdown = calculateEvenSplit({
        items,
        participants: trip.participantIds || []
      });

      return res.status(200).json({
        tripId: trip._id.toString(),
        destination: trip.destination,
        status: trip.status,
        planningDurationHours: elapsedHours,
        peakConcurrentPlanners: Math.max(1, (trip.participantIds || []).length),
        totalMessages: messages.length,
        aiQuestionsAsked,
        conflictsFlagged,
        conflictsResolved,
        activeConflictsCount: liveConflicts.length,
        totalPinnedItems: items.length,
        stageBreakdown,
        budgetBreakdown
      });
    } catch (err) {
      return next(err);
    }
  }
);

export default router;
