function toCents(amount) {
  return Math.round((Number(amount) || 0) * 100);
}

function formatDollars(cents) {
  return Number((cents / 100).toFixed(2));
}

export function calculateEvenSplit({ items = [], participants = [], overrideTotalCents = null }) {
  const sortedParticipants = [...participants].sort((a, b) =>
    String(a._id || a.id).localeCompare(String(b._id || b.id))
  );
  const n = Math.max(1, sortedParticipants.length);

  const itemTotalPerPersonCents = items.reduce(
    (sum, it) => sum + toCents(it.pricePerPerson),
    0
  );
  const totalGroupCents =
    overrideTotalCents !== null ? Math.round(overrideTotalCents) : itemTotalPerPersonCents * n;

  const baseShareCents = Math.floor(totalGroupCents / n);
  const remainderCents = totalGroupCents % n;

  const splits = sortedParticipants.map((p, idx) => {
    const shareCents = baseShareCents + (idx < remainderCents ? 1 : 0);
    const ceiling = p.preferences?.budgetCeiling;
    const ceilingCents = typeof ceiling === 'number' && ceiling > 0 ? toCents(ceiling) : null;
    const ceilingBreached = ceilingCents !== null && shareCents > ceilingCents;

    return {
      userId: String(p._id || p.id),
      displayName: p.displayName || 'Traveler',
      weight: 1,
      shareCents,
      shareDollars: formatDollars(shareCents),
      ceilingDollars: ceilingCents !== null ? formatDollars(ceilingCents) : null,
      ceilingBreached,
      overageCents: ceilingBreached ? shareCents - ceilingCents : 0
    };
  });

  const reconciledSumCents = splits.reduce((s, row) => s + row.shareCents, 0);

  return {
    mode: 'even',
    participantCount: sortedParticipants.length,
    totalGroupCents,
    totalGroupDollars: formatDollars(totalGroupCents),
    reconciledSumCents,
    reconciled: reconciledSumCents === totalGroupCents || sortedParticipants.length === 0,
    splits
  };
}

export function calculateWeightedSplit({
  items = [],
  participants = [],
  weights = {},
  overrideTotalCents = null
}) {
  const sortedParticipants = [...participants].sort((a, b) =>
    String(a._id || a.id).localeCompare(String(b._id || b.id))
  );
  const n = Math.max(1, sortedParticipants.length);

  const itemTotalPerPersonCents = items.reduce(
    (sum, it) => sum + toCents(it.pricePerPerson),
    0
  );
  const totalGroupCents =
    overrideTotalCents !== null ? Math.round(overrideTotalCents) : itemTotalPerPersonCents * n;

  const normalizedWeights = sortedParticipants.map((p) => {
    const uid = String(p._id || p.id);
    const raw = Number(weights[uid]);
    return Number.isFinite(raw) && raw > 0 ? raw : 1;
  });

  const weightSum = normalizedWeights.reduce((a, b) => a + b, 0) || 1;

  // Hamilton's largest-remainder method in integer cents
  const provisional = sortedParticipants.map((p, idx) => {
    const exact = (totalGroupCents * normalizedWeights[idx]) / weightSum;
    const floored = Math.floor(exact);
    return {
      participant: p,
      weight: normalizedWeights[idx],
      floored,
      remainder: exact - floored
    };
  });

  const allocatedCents = provisional.reduce((s, r) => s + r.floored, 0);
  let remainingCents = totalGroupCents - allocatedCents;

  const remainderOrder = provisional
    .map((row, idx) => ({ idx, remainder: row.remainder }))
    .sort((a, b) => b.remainder - a.remainder || a.idx - b.idx);

  for (let i = 0; i < remainingCents; i += 1) {
    provisional[remainderOrder[i % provisional.length].idx].floored += 1;
  }

  const splits = provisional.map(({ participant: p, weight, floored }) => {
    const ceiling = p.preferences?.budgetCeiling;
    const ceilingCents = typeof ceiling === 'number' && ceiling > 0 ? toCents(ceiling) : null;
    const ceilingBreached = ceilingCents !== null && floored > ceilingCents;

    return {
      userId: String(p._id || p.id),
      displayName: p.displayName || 'Traveler',
      weight,
      shareCents: floored,
      shareDollars: formatDollars(floored),
      ceilingDollars: ceilingCents !== null ? formatDollars(ceilingCents) : null,
      ceilingBreached,
      overageCents: ceilingBreached ? floored - ceilingCents : 0
    };
  });

  const reconciledSumCents = splits.reduce((s, row) => s + row.shareCents, 0);

  return {
    mode: 'weighted',
    participantCount: sortedParticipants.length,
    totalGroupCents,
    totalGroupDollars: formatDollars(totalGroupCents),
    reconciledSumCents,
    reconciled: reconciledSumCents === totalGroupCents || sortedParticipants.length === 0,
    splits
  };
}