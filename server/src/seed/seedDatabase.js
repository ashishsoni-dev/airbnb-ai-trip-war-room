import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import { connectDB, disconnectDB } from '../config/db.js';
import { User } from '../models/User.js';
import { Trip } from '../models/Trip.js';
import { VenueMetadata } from '../models/VenueMetadata.js';
import { ItineraryItem } from '../models/ItineraryItem.js';
import { ChatMessage } from '../models/ChatMessage.js';
import { Interaction } from '../models/Interaction.js';
import { buildSeedVenues } from './venuesData.js';

dotenv.config();

export async function runSeed({ closeAfter = false } = {}) {
  await connectDB(process.env.MONGO_URI);

  await Promise.all([
    User.deleteMany({}),
    Trip.deleteMany({}),
    VenueMetadata.deleteMany({}),
    ItineraryItem.deleteMany({}),
    ChatMessage.deleteMany({}),
    Interaction.deleteMany({})
  ]);

  const defaultPassHash = await bcrypt.hash('Password123!', 10);
  const adminPassHash = await bcrypt.hash('AdminPass123!', 10);

  // 1. Seed 5 deterministic users covering all 4 RBAC roles
  const [ananya, rohit, meera, tanvi, admin] = await User.create([
    {
      email: 'ananya.sharma@example.com',
      displayName: 'Ananya Sharma',
      passwordHash: defaultPassHash,
      role: 'leader',
      preferences: { dietaryTags: ['vegetarian', 'vegan'], budgetCeiling: 150 }
    },
    {
      email: 'rohit.verma@example.com',
      displayName: 'Rohit Verma',
      passwordHash: defaultPassHash,
      role: 'planner',
      preferences: { dietaryTags: ['vegetarian'], budgetCeiling: 150 }
    },
    {
      email: 'meera.patel@example.com',
      displayName: 'Meera Patel',
      passwordHash: defaultPassHash,
      role: 'planner',
      preferences: { dietaryTags: ['vegan', 'gluten-free'], budgetCeiling: 180 }
    },
    {
      email: 'viewer.guest@example.com',
      displayName: 'Tanvi Rao',
      passwordHash: defaultPassHash,
      role: 'viewer',
      preferences: { dietaryTags: ['vegetarian'], budgetCeiling: 120 }
    },
    {
      email: 'admin@airbnb-warroom.local',
      displayName: 'Platform Admin',
      passwordHash: adminPassHash,
      role: 'admin',
      preferences: { dietaryTags: [], budgetCeiling: 300 }
    }
  ]);

  // 2. Seed 144 venues across Lisbon, Tokyo, and Paris
  const rawVenues = buildSeedVenues();
  const insertedVenues = await VenueMetadata.insertMany(rawVenues);
  const venueByCode = Object.fromEntries(insertedVenues.map((v) => [v.venueCode, v]));

  // 3. Seed 3 Trips matching Screen 2 (/dashboard) & Screen 3 (/trips/:tripId)
  const [lisbonTrip, tokyoTrip, parisTrip] = await Trip.create([
    {
      tripCode: 'tr_44210',
      inviteCode: 'AB-7Q2K',
      title: 'Lisbon Coast & Alfama Escape',
      leaderUserId: ananya._id,
      destination: 'Lisbon, Portugal',
      startDate: '2026-11-10',
      endDate: '2026-11-14',
      totalBudget: 1200,
      totalBudgetCents: 120000,
      participantIds: [ananya._id, rohit._id, meera._id, tanvi._id],
      participantRoles: {
        [ananya._id.toString()]: 'leader',
        [rohit._id.toString()]: 'planner',
        [meera._id.toString()]: 'planner',
        [tanvi._id.toString()]: 'viewer'
      },
      status: 'live',
      settings: { maxParticipants: 10, aiVerbosity: 'concise', lockRoom: false }
    },
    {
      tripCode: 'tr_44211',
      inviteCode: 'TY-9M4P',
      title: 'Tokyo Culinary & Neon Tour',
      leaderUserId: ananya._id,
      destination: 'Tokyo, Japan',
      startDate: '2026-12-03',
      endDate: '2026-12-09',
      totalBudget: 2100,
      totalBudgetCents: 210000,
      participantIds: [ananya._id, rohit._id, meera._id],
      participantRoles: {
        [ananya._id.toString()]: 'leader',
        [rohit._id.toString()]: 'planner',
        [meera._id.toString()]: 'planner'
      },
      status: 'finalized',
      settings: { maxParticipants: 8, aiVerbosity: 'concise', lockRoom: false }
    },
    {
      tripCode: 'tr_44212',
      inviteCode: 'PR-3K8L',
      title: 'Spring Art & Bistros',
      leaderUserId: rohit._id,
      destination: 'Paris, France',
      startDate: '2026-05-12',
      endDate: '2026-05-18',
      totalBudget: 1450,
      totalBudgetCents: 145000,
      participantIds: [rohit._id, ananya._id, tanvi._id],
      participantRoles: {
        [rohit._id.toString()]: 'leader',
        [ananya._id.toString()]: 'planner',
        [tanvi._id.toString()]: 'viewer'
      },
      status: 'completed',
      settings: { maxParticipants: 8, aiVerbosity: 'detailed', lockRoom: true }
    }
  ]);

  // 4. Seed initial Itinerary Items for Lisbon War Room (AB-7Q2K)
  const taberna = venueByCode['venue_3391'];
  const alfamaTour = venueByCode['venue_3393'];
  const hostel = venueByCode['venue_3394'];
  const timeOut = venueByCode['venue_3395'];
  const castelo = venueByCode['venue_3397'];
  const pasteis = venueByCode['venue_3392'];

  await ItineraryItem.create([
    {
      tripId: lisbonTrip._id,
      venueId: hostel._id,
      venueCode: hostel.venueCode,
      title: 'Alfama Boutique Hostel Check-In',
      category: 'lodging',
      pricePerPerson: 45,
      dietaryTags: hostel.dietaryTags,
      dayIndex: 1,
      startTime: '10:30',
      endTime: '12:00',
      lifecycleStage: 'locked',
      pinnedByUserId: ananya._id,
      pinnedByName: ananya.displayName,
      positionVersion: 2
    },
    {
      tripId: lisbonTrip._id,
      venueId: timeOut._id,
      venueCode: timeOut.venueCode,
      title: 'Lunch: Time Out Market Lisboa',
      category: 'food_hall',
      pricePerPerson: 19,
      dietaryTags: timeOut.dietaryTags,
      dayIndex: 1,
      startTime: '13:00',
      endTime: '14:30',
      lifecycleStage: 'drafting',
      pinnedByUserId: rohit._id,
      pinnedByName: rohit.displayName,
      positionVersion: 3
    },
    {
      tripId: lisbonTrip._id,
      venueId: alfamaTour._id,
      venueCode: alfamaTour.venueCode,
      title: 'Alfama Historic Walking Tour',
      category: 'activity',
      pricePerPerson: 15,
      dietaryTags: alfamaTour.dietaryTags,
      dayIndex: 1,
      startTime: '17:00',
      endTime: '19:00',
      lifecycleStage: 'locked',
      pinnedByUserId: ananya._id,
      pinnedByName: ananya.displayName,
      positionVersion: 2
    },
    {
      tripId: lisbonTrip._id,
      venueId: taberna._id,
      venueCode: taberna.venueCode,
      title: 'Taberna da Rua Dinner',
      category: 'dinner',
      pricePerPerson: 22,
      dietaryTags: taberna.dietaryTags,
      dayIndex: 1,
      startTime: '19:30',
      endTime: '21:30',
      lifecycleStage: 'locked',
      pinnedByUserId: ananya._id,
      pinnedByName: ananya.displayName,
      positionVersion: 4
    },
    {
      tripId: lisbonTrip._id,
      venueId: castelo._id,
      venueCode: castelo.venueCode,
      title: 'Castelo de S. Jorge Morning Panorama',
      category: 'activity',
      pricePerPerson: 14,
      dietaryTags: castelo.dietaryTags,
      dayIndex: 2,
      startTime: '10:00',
      endTime: '12:00',
      lifecycleStage: 'locked',
      pinnedByUserId: ananya._id,
      pinnedByName: ananya.displayName,
      positionVersion: 1
    },
    {
      tripId: lisbonTrip._id,
      venueId: pasteis._id,
      venueCode: pasteis.venueCode,
      title: 'Belém Tower & Pastéis de Belém',
      category: 'bakery',
      pricePerPerson: 8,
      dietaryTags: pasteis.dietaryTags,
      dayIndex: 3,
      startTime: '10:30',
      endTime: '12:30',
      lifecycleStage: 'drafting',
      pinnedByUserId: meera._id,
      pinnedByName: meera.displayName,
      positionVersion: 1
    }
  ]);

  // 5. Seed initial War Room chat & system messages
  await ChatMessage.create([
    {
      tripId: lisbonTrip._id,
      userId: null,
      senderName: 'AI Concierge',
      type: 'system',
      body: 'War Room initialized for Lisbon, Portugal. Active group constraints: Vegetarian, Vegan, Gluten-Free | Strictest Daily Cap: $120/day.',
      ts: Date.now() - 3600000
    },
    {
      tripId: lisbonTrip._id,
      userId: ananya._id,
      senderName: 'Ananya Sharma',
      type: 'chat',
      body: 'Locked our Alfama Walking Tour at 5:00 PM and Taberna da Rua dinner right after!',
      ts: Date.now() - 1800000
    },
    {
      tripId: lisbonTrip._id,
      userId: rohit._id,
      senderName: 'Rohit Verma',
      type: 'chat',
      body: 'Pinned Time Out Market for Day 1 lunch — everyone has vegan and gluten-free choices there.',
      ts: Date.now() - 900000
    }
  ]);

  // 6. Seed historical interactions for Phase 3 Hybrid Recommendation Engine
  const interactionDocs = [
    { userId: ananya._id, tripId: parisTrip._id, venueId: taberna._id, destination: 'Lisbon, Portugal', category: 'dinner', liked: true, coTraveledWith: [rohit._id, meera._id] },
    { userId: ananya._id, tripId: parisTrip._id, venueId: alfamaTour._id, destination: 'Lisbon, Portugal', category: 'activity', liked: true, coTraveledWith: [rohit._id] },
    { userId: rohit._id, tripId: parisTrip._id, venueId: timeOut._id, destination: 'Lisbon, Portugal', category: 'food_hall', liked: true, coTraveledWith: [ananya._id, tanvi._id] },
    { userId: meera._id, tripId: tokyoTrip._id, venueId: taberna._id, destination: 'Lisbon, Portugal', category: 'dinner', liked: true, coTraveledWith: [ananya._id] },
    { userId: tanvi._id, tripId: parisTrip._id, venueId: pasteis._id, destination: 'Lisbon, Portugal', category: 'bakery', liked: true, coTraveledWith: [ananya._id, rohit._id] }
  ];
  await Interaction.insertMany(interactionDocs);

  if (closeAfter) {
    await disconnectDB();
  }

  return {
    users: 5,
    venues: insertedVenues.length,
    trips: 3,
    items: 6
  };
}

// Run when invoked directly via CLI: node src/seed/seedDatabase.js
const isDirectExecution =
  process.argv[1] && process.argv[1].endsWith('seedDatabase.js');

if (isDirectExecution) {
  runSeed({ closeAfter: true })
    .then((summary) => {
      console.log('[Seed Complete]', JSON.stringify(summary));
      process.exit(0);
    })
    .catch((err) => {
      console.error('[Seed Error]', err);
      process.exit(1);
    });
}
