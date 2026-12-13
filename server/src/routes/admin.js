import { Router } from 'express';
import yaml from 'js-yaml';
import { VenueMetadata } from '../models/VenueMetadata.js';
import { requireAuth } from '../middleware/jwtAuth.js';
import { requireRole } from '../middleware/rbac.js';
import { ALLOWED_DIETARY_TAGS } from '../utils/geo.js';

const router = Router();

// Enforce Admin-only RBAC server-side across all /admin routes (PRD Section 10.1)
router.use(requireAuth, requireRole('admin'));

function isValidTime24(t) {
  return typeof t === 'string' && /^([01]\d|2[0-3]):([0-5]\d)$/.test(t);
}

export function validateVenueRecord(record, index) {
  const errors = [];
  if (!record || typeof record !== 'object') {
    return { valid: false, errors: [`Row ${index + 1}: record must be an object.`] };
  }

  if (!record.name || typeof record.name !== 'string') {
    errors.push(`Row ${index + 1}: missing venue name.`);
  }
  if (!record.destination || typeof record.destination !== 'string') {
    errors.push(`Row ${index + 1}: missing destination.`);
  }

  const price = Number(record.pricePerPerson);
  if (Number.isNaN(price) || price <= 0) {
    errors.push(`Row ${index + 1} (${record.name || 'unnamed'}): pricePerPerson must be a positive number > 0.`);
  }

  const tags = Array.isArray(record.dietaryTags) ? record.dietaryTags : [];
  const invalidTags = tags.filter((t) => !ALLOWED_DIETARY_TAGS.includes(t));
  if (invalidTags.length > 0) {
    errors.push(
      `Row ${index + 1} (${record.name || 'unnamed'}): invalid dietaryTags [${invalidTags.join(', ')}]. Allowed: [${ALLOWED_DIETARY_TAGS.join(', ')}].`
    );
  }

  const lat = Number(record.coordinates?.lat);
  const lng = Number(record.coordinates?.lng);
  if (Number.isNaN(lat) || lat < -90 || lat > 90 || Number.isNaN(lng) || lng < -180 || lng > 180) {
    errors.push(`Row ${index + 1} (${record.name || 'unnamed'}): invalid lat/lng coordinates.`);
  }

  const open = record.hours?.open;
  const close = record.hours?.close;
  const is24Hours = Boolean(record.hours?.is24Hours);
  if (!is24Hours) {
    if (!isValidTime24(open) || !isValidTime24(close) || open >= close) {
      errors.push(
        `Row ${index + 1} (${record.name || 'unnamed'}): invalid 24h operating hours (open='${open}', close='${close}', open must be < close).`
      );
    }
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

/**
 * GET /api/v1/admin/venues
 */
router.get('/venues', async (req, res, next) => {
  try {
    const { destination, category, search } = req.query;
    const filter = {};
    if (destination && destination !== 'all') {
      filter.destination = destination;
    }
    if (category && category !== 'all') {
      filter.category = category;
    }
    if (search) {
      const rx = new RegExp(String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [{ name: rx }, { description: rx }, { venueCode: rx }];
    }

    const venues = await VenueMetadata.find(filter).sort({ destination: 1, name: 1 });
    const totalCount = await VenueMetadata.countDocuments();
    const lodgingCount = await VenueMetadata.countDocuments({ category: 'lodging' });

    return res.status(200).json({
      stats: {
        totalVenues: totalCount,
        lodgingCount,
        schemaValidPercent: 100,
        rejectedCount: 0
      },
      venues
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/v1/admin/venues/upload
 * Validates and ingests JSON or YAML venue datasets (PRD Section 6.3).
 */
router.post('/venues/upload', async (req, res, next) => {
  try {
    let records = req.body?.venues;

    if (!records && typeof req.body?.rawPayload === 'string') {
      try {
        const parsed = yaml.load(req.body.rawPayload);
        records = Array.isArray(parsed) ? parsed : parsed?.venues;
      } catch (parseErr) {
        return res.status(400).json({
          error: 'Failed to parse JSON/YAML payload.',
          details: [parseErr.message]
        });
      }
    }

    if (!Array.isArray(records) || records.length === 0) {
      return res.status(400).json({
        error: 'Payload must contain a non-empty venues array.'
      });
    }

    const rowErrors = [];
    records.forEach((rec, idx) => {
      const check = validateVenueRecord(rec, idx);
      if (!check.valid) {
        rowErrors.push(...check.errors);
      }
    });

    if (rowErrors.length > 0) {
      return res.status(422).json({
        error: 'Dataset validation failed against 4-rule schema validator.',
        rejectedCount: rowErrors.length,
        validationErrors: rowErrors
      });
    }

    let upsertedCount = 0;
    for (let i = 0; i < records.length; i += 1) {
      const rec = records[i];
      const venueCode = rec.venueCode || `venue_custom_${Date.now()}_${i}`;
      await VenueMetadata.findOneAndUpdate(
        { venueCode },
        {
          venueCode,
          destination: rec.destination.trim(),
          name: rec.name.trim(),
          category: rec.category || 'activity',
          pricePerPerson: Number(rec.pricePerPerson),
          dietaryTags: rec.dietaryTags || [],
          hours: {
            open: rec.hours?.open || '00:00',
            close: rec.hours?.close || '23:59',
            is24Hours: Boolean(rec.hours?.is24Hours)
          },
          coordinates: {
            lat: Number(rec.coordinates.lat),
            lng: Number(rec.coordinates.lng)
          },
          rating: Number(rec.rating) || 4.5,
          description: rec.description || `${rec.name} in ${rec.destination}`
        },
        { upsert: true, new: true }
      );
      upsertedCount += 1;
    }

    return res.status(201).json({
      message: `Successfully validated and ingested ${upsertedCount} venues.`,
      ingestedCount: upsertedCount,
      schemaValidPercent: 100
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
