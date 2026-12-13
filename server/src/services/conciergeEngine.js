import { Trip } from '../models/Trip.js';
import { VenueMetadata } from '../models/VenueMetadata.js';
import { ItineraryItem } from '../models/ItineraryItem.js';
import { ChatMessage } from '../models/ChatMessage.js';
import { ALLOWED_DIETARY_TAGS, haversineKm } from '../utils/geo.js';

function timeToMinutes(hhmm) {
  if (!hhmm || typeof hhmm !== 'string') return null;
  const match = hhmm.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

function minutesToTime(totalMins) {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMins)));
  const h = String(Math.floor(clamped / 60)).padStart(2, '0');
  const m = String(clamped % 60).padStart(2, '0');
  return `${h}:${m}`;
}

export function parseQuestionConstraints(question = '') {
  const q = String(question).toLowerCase();

  let explicitMaxBudget = null;
  const budgetMatch = q.match(/(?:under|below|less than|max|budget|<=?)\s*\$?(\d+(?:\.\d+)?)/i);
  if (budgetMatch) {
    explicitMaxBudget = Number(budgetMatch[1]);
  }

  let category = null;
  if (/\b(dinner|supper|evening meal)\b/.test(q)) category = 'dinner';
  else if (/\b(lunch|midday)\b/.test(q)) category = 'lunch';
  else if (/\b(breakfast|brunch)\b/.test(q)) category = 'breakfast';
  else if (/\b(cafe|coffee|pastry|bakery)\b/.test(q)) category = 'cafe';
  else if (/\b(hotel|hostel|stay|lodging|airbnb)\b/.test(q)) category = 'lodging';
  else if (/\b(tour|museum|walk|activity|sightseeing|castle)\b/.test(q)) category = 'activity';

  const extraDietary = ALLOWED_DIETARY_TAGS.filter((tag) => q.includes(tag));

  let mentionedMinutes = null;
  const ampmMatch = q.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i);
  if (ampmMatch) {
    let hour = Number(ampmMatch[1]);
    const mins = Number(ampmMatch[2] || 0);
    const meridiem = ampmMatch[3].toLowerCase();
    if (meridiem === 'pm' && hour < 12) hour += 12;
    if (meridiem === 'am' && hour === 12) hour = 0;
    mentionedMinutes = hour * 60 + mins;
  } else {
    const milMatch = q.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
    if (milMatch) {
      mentionedMinutes = Number(milMatch[1]) * 60 + Number(milMatch[2]);
    }
  }

  let radiusKm = 2.0;
  const radiusMatch = q.match(/(\d+(?:\.\d+)?)\s*km\b/);
  if (radiusMatch) {
    radiusKm = Math.max(0.2, Math.min(25, Number(radiusMatch[1])));
  }

  return {
    explicitMaxBudget,
    category,
    extraDietary,
    mentionedMinutes,
    radiusKm
  };
}

export function evaluateVenuesAgainstConstraints({
  venues,
  budgetCeiling,
  requiredDietaryTags,
  targetStartMinutes,
  slotDurationMinutes = 60,
  anchorCoords = null,
  radiusKm = 2.0,
  category = null
}) {
  const rejectionCounts = {
    categoryMismatch: 0,
    budgetExceeded: 0,
    dietaryMismatch: 0,
    hoursClosed: 0,
    outsideRadius: 0
  };

  const validCandidates = [];

  for (const venue of venues) {
    if (category) {
      const compatibleCategories =
        category === 'lunch'
          ? ['lunch', 'food_hall', 'cafe']
          : category === 'dinner'
          ? ['dinner', 'food_hall']
          : category === 'cafe'
          ? ['cafe', 'bakery']
          : [category];
      if (!compatibleCategories.includes(venue.category)) {
        rejectionCounts.categoryMismatch += 1;
        continue;
      }
    }

    if (venue.pricePerPerson > budgetCeiling) {
      rejectionCounts.budgetExceeded += 1;
      continue;
    }

    const venueTags = venue.dietaryTags || [];
    const hasAllDietary = requiredDietaryTags.every((tag) => venueTags.includes(tag));
    if (!hasAllDietary) {
      rejectionCounts.dietaryMismatch += 1;
      continue;
    }

    if (targetStartMinutes !== null && !venue.hours?.is24Hours) {
      const openMins = timeToMinutes(venue.hours?.open);
      const closeMins = timeToMinutes(venue.hours?.close);
      const slotEndMinutes = targetStartMinutes + slotDurationMinutes;
      if (
        openMins === null ||
        closeMins === null ||
        targetStartMinutes < openMins ||
        slotEndMinutes > closeMins
      ) {
        rejectionCounts.hoursClosed += 1;
        continue;
      }
    }

    let distanceKm = null;
    if (anchorCoords) {
      distanceKm = haversineKm(
        anchorCoords.lat,
        anchorCoords.lng,
        venue.coordinates.lat,
        venue.coordinates.lng
      );
      if (distanceKm > radiusKm) {
        rejectionCounts.outsideRadius += 1;
        continue;
      }
    }

    const proximityScore =
      anchorCoords && distanceKm !== null
        ? Math.max(0, 1 - distanceKm / radiusKm)
        : 0.85;
    const ratingScore = Math.max(0, Math.min(1, ((venue.rating || 4.5) - 1) / 4));
    const headroomScore =
      budgetCeiling > 0
        ? Math.max(0, Math.min(1, (budgetCeiling - venue.pricePerPerson) / budgetCeiling))
        : 0.5;

    const weightedScore = Number(
      (0.4 * proximityScore + 0.3 * ratingScore + 0.3 * headroomScore).toFixed(4)
    );

    validCandidates.push({
      venueId: venue.venueCode,
      _id: venue._id.toString(),
      name: venue.name,
      category: venue.category,
      pricePerPerson: venue.pricePerPerson,
      dietaryTags: venue.dietaryTags,
      hours: venue.hours,
      coordinates: venue.coordinates,
      rating: venue.rating,
      description: venue.description,
      distanceKm,
      walkMinutes: distanceKm !== null ? Math.max(1, Math.round(distanceKm * 12)) : null,
      weightedScore,
      scoreBreakdown: {
        proximity: Number((0.4 * proximityScore).toFixed(3)),
        rating: Number((0.3 * ratingScore).toFixed(3)),
        budgetHeadroom: Number((0.3 * headroomScore).toFixed(3))
      }
    });
  }

  validCandidates.sort((a, b) => b.weightedScore - a.weightedScore);

  return {
    validCandidates,
    rejectionCounts
  };
}

export async function askAiConcierge({
  tripId,
  userId,
  senderName = 'Traveler',
  question,
  anchorItemId = null,
  travelBufferMinutes = 30,
  persistChat = true,
  io = null
}) {
  const trip = await Trip.findById(tripId).populate('participantIds', 'preferences displayName');
  if (!trip) {
    throw Object.assign(new Error('Trip Room not found.'), { status: 404 });
  }

  const parsed = parseQuestionConstraints(question);

  const participants = trip.participantIds || [];
  const groupDietary = new Set(parsed.extraDietary);
  let strictestCeiling = Infinity;

  for (const p of participants) {
    (p.preferences?.dietaryTags || []).forEach((t) => groupDietary.add(t));
    if (typeof p.preferences?.budgetCeiling === 'number' && p.preferences.budgetCeiling > 0) {
      strictestCeiling = Math.min(strictestCeiling, p.preferences.budgetCeiling);
    }
  }

  if (!Number.isFinite(strictestCeiling)) {
    strictestCeiling = 150;
  }

  const effectiveBudgetCeiling =
    parsed.explicitMaxBudget !== null
      ? Math.min(strictestCeiling, parsed.explicitMaxBudget)
      : strictestCeiling;

  const requiredDietaryTags = Array.from(groupDietary);

  let anchorItem = null;
  let anchorVenue = null;

  if (anchorItemId) {
    anchorItem = await ItineraryItem.findById(anchorItemId);
  } else if (parsed.mentionedMinutes !== null) {
    const tripItems = await ItineraryItem.find({ tripId: trip._id });
    anchorItem =
      tripItems.find((it) => {
        const s = timeToMinutes(it.startTime);
        const e = timeToMinutes(it.endTime);
        return (
          s !== null &&
          e !== null &&
          parsed.mentionedMinutes >= s - 30 &&
          parsed.mentionedMinutes <= e
        );
      }) || null;
  }

  if (anchorItem?.venueId) {
    anchorVenue = await VenueMetadata.findById(anchorItem.venueId);
  }

  const anchorCoords = anchorVenue?.coordinates || null;

  let targetStartMinutes = null;
  if (anchorItem) {
    const anchorEnd = timeToMinutes(anchorItem.endTime);
    if (anchorEnd !== null) {
      targetStartMinutes = anchorEnd + travelBufferMinutes;
    }
  } else if (parsed.mentionedMinutes !== null) {
    targetStartMinutes = parsed.mentionedMinutes + travelBufferMinutes;
  }

  const destinationVenues = await VenueMetadata.find({ destination: trip.destination });

  const { validCandidates, rejectionCounts } = evaluateVenuesAgainstConstraints({
    venues: destinationVenues,
    budgetCeiling: effectiveBudgetCeiling,
    requiredDietaryTags,
    targetStartMinutes,
    slotDurationMinutes: 60,
    anchorCoords,
    radiusKm: parsed.radiusKm,
    category: parsed.category
  });

  const top = validCandidates[0] || null;
  const generatedAt = new Date().toISOString();

  let answer;
  let suggestedVenueId = null;
  let sourceEvents = [];

  if (top) {
    suggestedVenueId = top.venueId;
    sourceEvents = validCandidates.slice(0, 3).map((c) => c.venueId);

    const walkClause =
      top.walkMinutes !== null
        ? `is a ${top.walkMinutes}-minute walk (${top.distanceKm} km) from ${anchorItem?.title || 'your anchor event'}, `
        : '';
    const dietaryClause =
      requiredDietaryTags.length > 0
        ? `supports ${requiredDietaryTags.join(', ')} dietary requirements, `
        : '';
    const hoursClause = top.hours?.is24Hours
      ? 'is open 24 hours'
      : `is open ${top.hours.open}–${top.hours.close}`;

    answer = `${top.name} ${walkClause}${dietaryClause}costs $${top.pricePerPerson} per person (within your $${effectiveBudgetCeiling} ceiling), and ${hoursClause}. [Source: ${top.venueId}]`;
  } else {
    answer =
      `No venues in ${trip.destination} satisfied all active hard constraints simultaneously ` +
      `(budget <= $${effectiveBudgetCeiling}/person` +
      `${requiredDietaryTags.length ? `, dietary: ${requiredDietaryTags.join(' + ')}` : ''}` +
      `${targetStartMinutes !== null ? `, open at ${minutesToTime(targetStartMinutes)} after ${travelBufferMinutes}m buffer` : ''}` +
      `${anchorCoords ? `, within ${parsed.radiusKm} km of ${anchorItem?.title}` : ''}). ` +
      `Try relaxing the budget ceiling or widening the search radius.`;
  }

  const responsePayload = {
    questionId: `q_${Date.now().toString(36)}`,
    userId: userId ? String(userId) : null,
    question,
    answer,
    suggestedVenueId,
    topCandidate: top,
    candidates: validCandidates.slice(0, 5),
    sourceEvents,
    appliedConstraints: {
      destination: trip.destination,
      budgetCeiling: effectiveBudgetCeiling,
      requiredDietaryTags,
      targetArrivalTime: targetStartMinutes !== null ? minutesToTime(targetStartMinutes) : null,
      travelBufferMinutes,
      anchorTitle: anchorItem?.title || null,
      radiusKm: anchorCoords ? parsed.radiusKm : null,
      rejectionCounts
    },
    generatedAt
  };

  if (persistChat) {
    await ChatMessage.create({
      tripId: trip._id,
      userId: userId || null,
      senderName,
      type: 'chat',
      body: question,
      ts: Date.now()
    });

    const aiMsg = await ChatMessage.create({
      tripId: trip._id,
      userId: null,
      senderName: 'AI Concierge',
      type: 'ai_answer',
      body: answer,
      metadata: {
        suggestedVenueId,
        topCandidate: top,
        sourceEvents,
        appliedConstraints: responsePayload.appliedConstraints
      },
      ts: Date.now() + 1
    });

    if (io) {
      io.to(`trip:${trip._id.toString()}`).emit('trip.ai.suggestion', {
        event: 'trip.ai.suggestion',
        tripId: trip._id.toString(),
        payload: {
          ...responsePayload,
          messageId: aiMsg._id.toString()
        },
        ts: Date.now()
      });
    }
  }

  return responsePayload;
}