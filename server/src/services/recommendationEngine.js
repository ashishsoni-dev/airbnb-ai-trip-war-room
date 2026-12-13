import { User } from '../models/User.js';
import { Trip } from '../models/Trip.js';
import { VenueMetadata } from '../models/VenueMetadata.js';
import { Interaction } from '../models/Interaction.js';
import { ItineraryItem } from '../models/ItineraryItem.js';

function normalize(str) {
  return String(str || '').trim().toLowerCase();
}

export async function getGroupRecommendations({
  userId,
  tripId = null,
  destination = null,
  limit = 6,
  excludeInteractions = []
}) {
  const user = await User.findById(userId);
  if (!user) {
    throw Object.assign(new Error('User not found.'), { status: 404 });
  }

  const excludedSet = new Set(excludeInteractions.map((id) => String(id)));

  // Gather group cohort (user + co-travelers from Trip or past Interactions)
  const cohortIds = new Set([String(user._id)]);
  let activeTrip = null;
  if (tripId) {
    activeTrip = await Trip.findById(tripId);
    if (activeTrip) {
      (activeTrip.participantIds || []).forEach((pid) => cohortIds.add(String(pid)));
    }
  }

  const allInteractions = await Interaction.find({});
  const userInteractions = [];
  const cohortInteractions = [];

  for (const inter of allInteractions) {
    if (excludedSet.has(String(inter._id))) continue;
    const uid = String(inter.userId);
    if (uid === String(user._id)) {
      userInteractions.push(inter);
      (inter.coTraveledWith || []).forEach((coId) => cohortIds.add(String(coId)));
    }
  }

  for (const inter of allInteractions) {
    if (excludedSet.has(String(inter._id))) continue;
    if (cohortIds.has(String(inter.userId))) {
      cohortInteractions.push(inter);
    }
  }

  const cohortUsers = await User.find({ _id: { $in: Array.from(cohortIds) } });
  const requiredDietary = new Set();
  let minCeiling = Number(user.preferences?.budgetCeiling) || 150;

  for (const cu of cohortUsers) {
    (cu.preferences?.dietaryTags || []).forEach((t) => requiredDietary.add(normalize(t)));
    const c = Number(cu.preferences?.budgetCeiling);
    if (Number.isFinite(c) && c > 0 && c < minCeiling) {
      minCeiling = c;
    }
  }

  // Build destination & category affinity maps from user + group collaborative history
  const destAffinity = new Map();
  const catAffinity = new Map();

  for (const inter of cohortInteractions) {
    const isSelf = String(inter.userId) === String(user._id);
    const weight = (inter.liked ? 1.0 : -0.6) * (isSelf ? 1.5 : 1.0);
    const dKey = normalize(inter.destination);
    const cKey = normalize(inter.category);
    if (dKey) destAffinity.set(dKey, (destAffinity.get(dKey) || 0) + weight);
    if (cKey) catAffinity.set(cKey, (catAffinity.get(cKey) || 0) + weight);
  }

  const venueQuery = {};
  if (destination) {
    venueQuery.destination = new RegExp(`^${destination.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
  } else if (activeTrip?.destination) {
    venueQuery.destination = activeTrip.destination;
  }

  const venues = await VenueMetadata.find(venueQuery);
  const pinnedCodes = new Set();
  if (activeTrip) {
    const existingItems = await ItineraryItem.find({ tripId: activeTrip._id });
    existingItems.forEach((it) => {
      if (it.venueCode) pinnedCodes.add(it.venueCode);
    });
  }

  const maxAffinity = Math.max(
    1,
    ...Array.from(destAffinity.values()).map((v) => Math.abs(v)),
    ...Array.from(catAffinity.values()).map((v) => Math.abs(v))
  );

  const scored = venues
    .filter((v) => !pinnedCodes.has(v.venueCode))
    .map((v) => {
      const vTags = new Set((v.dietaryTags || []).map(normalize));
      const reqList = Array.from(requiredDietary);
      const matchedTags = reqList.filter((t) => vTags.has(t));
      const dietaryScore = reqList.length === 0 ? 1 : matchedTags.length / reqList.length;

      const budgetScore =
        v.pricePerPerson <= minCeiling
          ? Math.min(1, 0.65 + 0.35 * ((minCeiling - v.pricePerPerson) / Math.max(1, minCeiling)))
          : Math.max(0, 0.3 - (v.pricePerPerson - minCeiling) / Math.max(1, minCeiling));

      const ratingScore = Math.min(1, (Number(v.rating) || 4.5) / 5);

      // Content-based component (55%)
      const contentScore = 0.45 * dietaryScore + 0.35 * budgetScore + 0.2 * ratingScore;

      // Collaborative group-affinity component (45%)
      const rawDest = destAffinity.get(normalize(v.destination)) || 0;
      const rawCat = catAffinity.get(normalize(v.category)) || 0;
      const normDest = Math.max(0, Math.min(1, 0.5 + rawDest / (2 * maxAffinity)));
      const normCat = Math.max(0, Math.min(1, 0.5 + rawCat / (2 * maxAffinity)));
      const affinityScore = 0.45 * normDest + 0.55 * normCat;

      const hybridScore = 0.55 * contentScore + 0.45 * affinityScore;
      const matchPct = Math.min(99, Math.max(55, Math.round(hybridScore * 100)));

      const reasons = [];
      if (matchedTags.length > 0) {
        reasons.push(`Fits ${matchedTags.join(' & ')} tags`);
      } else if (reqList.length === 0) {
        reasons.push('Open dietary fit');
      }
      if (v.pricePerPerson <= minCeiling) {
        reasons.push(`Under $${minCeiling} cap`);
      }
      if (rawCat > 0) {
        reasons.push(`Group affinity for ${v.category}`);
      }

      return {
        venueId: v.venueCode,
        name: v.name,
        destination: v.destination,
        category: v.category,
        pricePerPerson: v.pricePerPerson,
        dietaryTags: v.dietaryTags || [],
        rating: v.rating,
        hours: v.hours,
        coordinates: v.coordinates,
        description: v.description,
        matchPct,
        hybridScore: Number(hybridScore.toFixed(4)),
        explanation: reasons.join(' · ') || 'Top-rated local match'
      };
    })
    .sort((a, b) => b.hybridScore - a.hybridScore || a.pricePerPerson - b.pricePerPerson);

  return scored.slice(0, Math.max(1, Number(limit) || 6));
}

export async function recordInteraction({
  userId,
  tripId = null,
  destination,
  category,
  liked = true,
  coTraveledWith = []
}) {
  const doc = await Interaction.create({
    userId,
    tripId: tripId || undefined,
    destination: String(destination || 'Lisbon, Portugal').trim(),
    category: String(category || 'activity').trim().toLowerCase(),
    liked: Boolean(liked),
    coTraveledWith
  });
  return doc;
}

export async function evaluatePrecisionAtK({ k = 5 } = {}) {
  const interactions = await Interaction.find({ liked: true });
  const byUser = new Map();
  for (const inter of interactions) {
    const uid = String(inter.userId);
    if (!byUser.has(uid)) byUser.set(uid, []);
    byUser.get(uid).push(inter);
  }

  let evaluatedUsers = 0;
  let precisionSum = 0;

  for (const [uid, list] of byUser.entries()) {
    if (list.length === 0) continue;
    const heldOut = list[list.length - 1];
    const targetDest = normalize(heldOut.destination);
    const targetCat = normalize(heldOut.category);

    const recs = await getGroupRecommendations({
      userId: uid,
      limit: k,
      excludeInteractions: [heldOut._id]
    });

    if (recs.length === 0) continue;
    const hits = recs.filter(
      (r) => normalize(r.destination) === targetDest || normalize(r.category) === targetCat
    ).length;

    precisionSum += hits / recs.length;
    evaluatedUsers += 1;
  }

  const precisionAtK = evaluatedUsers === 0 ? 1 : Number((precisionSum / evaluatedUsers).toFixed(4));
  return {
    k,
    evaluatedUsers,
    precisionAtK,
    meetsTarget: precisionAtK >= 0.6
  };
}