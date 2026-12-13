export const ALLOWED_DIETARY_TAGS = [
  'vegetarian',
  'vegan',
  'halal',
  'gluten-free',
  'nut-free',
  'kosher',
  'seafood',
  'dairy-free'
];

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&quot;/g, '"')
    .replace(/&#34;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function stripQuotes(str) {
  return decodeHtmlEntities(str).trim().replace(/^["']+|["']+$/g, '').trim();
}

function parseTimeMinutes(hhmm) {
  const cleaned = stripQuotes(hhmm);
  const m = cleaned.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function normalizeTimeStr(hhmm) {
  const cleaned = stripQuotes(hhmm);
  const m = cleaned.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (!m) return cleaned;
  return `${m[1].padStart(2, '0')}:${m[2]}`;
}

function parseSimpleYamlVenues(rawText) {
  const decoded = decodeHtmlEntities(rawText);
  const lines = decoded.replace(/\r\n/g, '\n').split('\n');
  const items = [];
  let current = null;
  let subSection = null;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed === 'venues:') continue;

    if (trimmed.startsWith('- ')) {
      if (current) items.push(current);
      current = {};
      subSection = null;
      const rest = trimmed.slice(2).trim();
      if (rest.includes(':')) {
        const idx = rest.indexOf(':');
        const k = rest.slice(0, idx).trim();
        const v = stripQuotes(rest.slice(idx + 1));
        current[k] = v;
      }
      continue;
    }

    if (!current) continue;

    if (trimmed === 'hours:' || trimmed === 'coordinates:') {
      subSection = trimmed.slice(0, -1);
      current[subSection] = {};
      continue;
    }

    if (trimmed.includes(':')) {
      const idx = trimmed.indexOf(':');
      const key = trimmed.slice(0, idx).trim();
      const rawVal = trimmed.slice(idx + 1).trim();

      if (rawVal.startsWith('[') && rawVal.endsWith(']')) {
        const arr = rawVal
          .slice(1, -1)
          .split(',')
          .map((s) => stripQuotes(s))
          .filter(Boolean);
        current[key] = arr;
        subSection = null;
      } else {
        const val = stripQuotes(rawVal);
        const numVal = Number(val);
        const parsedVal = val !== '' && !Number.isNaN(numVal) && !val.includes(':') ? numVal : val;
        if (subSection && (key === 'open' || key === 'close' || key === 'lat' || key === 'lng')) {
          current[subSection][key] = parsedVal;
        } else {
          subSection = null;
          current[key] = parsedVal;
        }
      }
    }
  }

  if (current) items.push(current);
  return items;
}

export function parseVenueDatasetPayload(body = {}) {
  if (Array.isArray(body.venues)) return body.venues;
  if (Array.isArray(body)) return body;

  const raw = body.rawText || body.content || body.dataset;
  const format = String(body.format || '').toLowerCase();

  if (typeof raw === 'object' && raw !== null) {
    if (Array.isArray(raw.venues)) return raw.venues;
    if (Array.isArray(raw)) return raw;
  }

  if (typeof raw === 'string') {
    const decoded = decodeHtmlEntities(raw).trim();
    if (!decoded) return [];
    if (format === 'yaml' || format === 'yml' || (!decoded.startsWith('{') && !decoded.startsWith('['))) {
      return parseSimpleYamlVenues(decoded);
    }
    const parsed = JSON.parse(decoded);
    if (Array.isArray(parsed)) return parsed;
    if (Array.isArray(parsed.venues)) return parsed.venues;
  }

  return [];
}

export function validateVenueRecords(records = [], defaultDestination = 'Lisbon, Portugal') {
  const validRecords = [];
  const errors = [];

  records.forEach((raw, idx) => {
    const rowNumber = idx + 1;
    const rowErrors = [];
    const name = stripQuotes(raw?.name || '');
    if (!name) {
      rowErrors.push('Missing venue name.');
    }

    // Rule 1: Positive price-per-person bounds (> $0)
    const price = Number(raw?.pricePerPerson);
    if (!Number.isFinite(price) || price <= 0) {
      rowErrors.push(`Invalid pricePerPerson (${raw?.pricePerPerson}): must be a positive number > 0.`);
    }

    // Rule 2: Standardized dietary tag vocabulary
    const rawTags = Array.isArray(raw?.dietaryTags) ? raw.dietaryTags : [];
    const normalizedTags = rawTags.map((t) => stripQuotes(t).toLowerCase()).filter(Boolean);
    const invalidTags = normalizedTags.filter((t) => !ALLOWED_DIETARY_TAGS.includes(t));
    if (invalidTags.length > 0) {
      rowErrors.push(
        `Invalid dietaryTags [${invalidTags.join(', ')}]: allowed vocabulary is [${ALLOWED_DIETARY_TAGS.join(', ')}].`
      );
    }

    // Rule 3: Valid latitude/longitude coordinate bounds
    const lat = Number(raw?.coordinates?.lat ?? raw?.lat);
    const lng = Number(raw?.coordinates?.lng ?? raw?.lng);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
      rowErrors.push(`Invalid coordinates (lat=${raw?.coordinates?.lat ?? raw?.lat}, lng=${raw?.coordinates?.lng ?? raw?.lng}): lat must be [-90,90] and lng [-180,180].`);
    }

    // Rule 4: Valid 24h operating hours (open < close)
    const openStr = normalizeTimeStr(raw?.hours?.open ?? raw?.open ?? '');
    const closeStr = normalizeTimeStr(raw?.hours?.close ?? raw?.close ?? '');
    const openMins = parseTimeMinutes(openStr);
    const closeMins = parseTimeMinutes(closeStr);
    if (openMins === null || closeMins === null || openMins >= closeMins) {
      rowErrors.push(`Invalid operating hours (open="${openStr}", close="${closeStr}"): must be 24h HH:MM with open < close.`);
    }

    if (rowErrors.length > 0) {
      errors.push({
        row: rowNumber,
        venueCode: raw?.venueCode || raw?.venueId || `row_${rowNumber}`,
        name: name || `Row ${rowNumber}`,
        messages: rowErrors
      });
    } else {
      const code = stripQuotes(raw?.venueId || raw?.venueCode || `venue_custom_${Date.now()}_${rowNumber}`);
      validRecords.push({
        venueCode: code,
        destination: stripQuotes(raw?.destination || defaultDestination),
        name,
        category: stripQuotes(raw?.category || 'activity').toLowerCase(),
        pricePerPerson: price,
        dietaryTags: Array.from(new Set(normalizedTags)),
        hours: { open: openStr, close: closeStr },
        coordinates: { lat, lng },
        rating: Number.isFinite(Number(raw?.rating)) ? Math.min(5, Math.max(1, Number(raw.rating))) : 4.6,
        description: stripQuotes(raw?.description || `${name} curated venue entry.`)
      });
    }
  });

  const total = records.length;
  const schemaValidPct = total === 0 ? 100 : Math.round((validRecords.length / total) * 100);

  return {
    totalRows: total,
    validCount: validRecords.length,
    rejectedCount: errors.length,
    schemaValidPct,
    validRecords,
    errors
  };
}