import { Trip } from '../models/Trip.js';
import { ChatMessage } from '../models/ChatMessage.js';

function timeToMinutes(hhmm) {
  if (!hhmm || typeof hhmm !== 'string') return null;
  const m = hhmm.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

export function detectScheduleOverlaps(items = []) {
  const byDay = new Map();
  for (const item of items) {
    const day = Number(item.dayIndex) || 1;
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(item);
  }

  const overlaps = [];
  for (const [dayIndex, dayItems] of byDay.entries()) {
    const sorted = [...dayItems].sort((a, b) =>
      String(a.startTime).localeCompare(String(b.startTime))
    );
    for (let i = 0; i < sorted.length; i += 1) {
      const a = sorted[i];
      const aStart = timeToMinutes(a.startTime);
      const aEnd = timeToMinutes(a.endTime);
      if (aStart === null || aEnd === null) continue;

      for (let j = i + 1; j < sorted.length; j += 1) {
        const b = sorted[j];
        const bStart = timeToMinutes(b.startTime);
        const bEnd = timeToMinutes(b.endTime);
        if (bStart === null || bEnd === null) continue;

        if (aStart < bEnd && bStart < aEnd) {
          overlaps.push({
            conflictType: 'overlap',
            dayIndex,
            itemIds: [String(a._id), String(b._id)],
            details: `Day ${dayIndex} time overlap: "${a.title}" (${a.startTime}–${a.endTime}) overlaps with "${b.title}" (${b.startTime}–${b.endTime}).`
          });
        }
      }
    }
  }
  return overlaps;
}

export function detectBudgetBreaches({ items = [], participants = [], totalBudget = 0 }) {
  const breaches = [];
  const count = Math.max(1, participants.length);
  const totalPerPersonCents = items.reduce(
    (sum, it) => sum + Math.round((Number(it.pricePerPerson) || 0) * 100),
    0
  );
  const totalGroupCents = totalPerPersonCents * count;
  const tripCapCents = Math.round((Number(totalBudget) || 0) * 100);

  if (tripCapCents > 0 && totalGroupCents > tripCapCents) {
    breaches.push({
      conflictType: 'budgetBreach',
      itemIds: items.map((it) => String(it._id)),
      details: `Group planned spend ($${(totalGroupCents / 100).toFixed(2)}) exceeds Trip Room budget ($${(tripCapCents / 100).toFixed(2)}).`
    });
  }

  // Check per-day traveler daily budget ceilings
  const dayPerPersonCents = new Map();
  const dayItemIds = new Map();
  for (const it of items) {
    const day = Number(it.dayIndex) || 1;
    const cents = Math.round((Number(it.pricePerPerson) || 0) * 100);
    dayPerPersonCents.set(day, (dayPerPersonCents.get(day) || 0) + cents);
    if (!dayItemIds.has(day)) dayItemIds.set(day, []);
    dayItemIds.get(day).push(String(it._id));
  }

  for (const p of participants) {
    const ceiling = p.preferences?.budgetCeiling;
    if (typeof ceiling !== 'number' || ceiling <= 0) continue;
    const ceilingCents = Math.round(ceiling * 100);

    for (const [day, spentCents] of dayPerPersonCents.entries()) {
      if (spentCents > ceilingCents) {
        breaches.push({
          conflictType: 'budgetBreach',
          dayIndex: day,
          participantId: String(p._id),
          itemIds: dayItemIds.get(day) || [],
          details: `Day ${day} spend ($${(spentCents / 100).toFixed(2)}/pp) exceeds ${p.displayName || 'Traveler'}'s $${ceiling}/day ceiling.`
        });
      }
    }
  }

  return breaches;
}

export async function evaluateRoomConflicts({ tripId, items, io = null, persist = true }) {
  const trip = await Trip.findById(tripId).populate('participantIds', 'displayName preferences');
  if (!trip) return [];

  const overlaps = detectScheduleOverlaps(items);
  const budgetBreaches = detectBudgetBreaches({
    items,
    participants: trip.participantIds || [],
    totalBudget: trip.totalBudget
  });

  const allConflicts = [...overlaps, ...budgetBreaches];
  if (allConflicts.length === 0) return [];

  const primary = allConflicts[0];
  const combinedDetails = allConflicts.map((c) => c.details).join(' | ');
  const combinedItemIds = Array.from(new Set(allConflicts.flatMap((c) => c.itemIds)));

  if (persist) {
    await ChatMessage.create({
      tripId: trip._id,
      userId: null,
      senderName: 'AI Logistics Guard',
      type: 'conflict',
      body: combinedDetails,
      metadata: { conflicts: allConflicts },
      ts: Date.now()
    });
  }

  if (io) {
    io.to(`trip:${String(tripId)}`).emit('trip.board.conflict', {
      event: 'trip.board.conflict',
      tripId: String(tripId),
      payload: {
        conflictType: primary.conflictType,
        itemIds: combinedItemIds,
        details: combinedDetails,
        conflicts: allConflicts
      },
      ts: Date.now()
    });
  }

  return allConflicts;
}