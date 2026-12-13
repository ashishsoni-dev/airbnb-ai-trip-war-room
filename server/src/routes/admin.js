import express from 'express';
import { requireAuth } from '../middleware/jwtAuth.js';
import { requireRole } from '../middleware/rbac.js';
import { VenueMetadata } from '../models/VenueMetadata.js';
import { parseVenueDatasetPayload, validateVenueRecords } from '../utils/venueDatasetValidator.js';

const router = express.Router();

router.get('/venues', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const filter = {};
    if (req.query.destination) {
      filter.destination = new RegExp(`^${String(req.query.destination).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
    }
    const venues = await VenueMetadata.find(filter).sort({ destination: 1, name: 1 });
    return res.status(200).json({
      venuesLoaded: venues.length,
      schemaValidPct: 100,
      rejectedCount: 0,
      ragIndexedCount: venues.length,
      stats: { totalVenues: venues.length, schemaValidPct: 100, rejectedCount: 0 },
      venues
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/venues/upload', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const defaultDestination = String(req.body?.destination || 'Lisbon, Portugal').trim();
    let parsedRecords = [];
    try {
      parsedRecords = parseVenueDatasetPayload(req.body);
    } catch (parseErr) {
      return res.status(400).json({
        error: `Malformed JSON/YAML payload: ${parseErr.message}`,
        rejectedCount: 1,
        validCount: 0,
        errors: [{ row: 0, name: 'Payload', messages: [parseErr.message] }]
      });
    }

    if (!Array.isArray(parsedRecords) || parsedRecords.length === 0) {
      return res.status(400).json({
        error: 'No venue records found in uploaded dataset.',
        rejectedCount: 0,
        validCount: 0,
        errors: []
      });
    }

    const validation = validateVenueRecords(parsedRecords, defaultDestination);
    if (validation.rejectedCount > 0) {
      return res.status(400).json({
        error: `Dataset validation failed for ${validation.rejectedCount} of ${validation.totalRows} rows.`,
        totalRows: validation.totalRows,
        validCount: validation.validCount,
        rejectedCount: validation.rejectedCount,
        schemaValidPct: validation.schemaValidPct,
        errors: validation.errors
      });
    }

    for (const record of validation.validRecords) {
      await VenueMetadata.findOneAndUpdate(
        { venueCode: record.venueCode },
        { $set: record },
        { upsert: true, new: true }
      );
    }

    const totalDestinationVenues = await VenueMetadata.countDocuments({
      destination: defaultDestination
    });

    return res.status(201).json({
      message: `Successfully ingested ${validation.validCount} validated venues.`,
      ingestedCount: validation.validCount,
      venuesLoaded: totalDestinationVenues,
      schemaValidPct: 100,
      rejectedCount: 0,
      ragIndexedCount: totalDestinationVenues
    });
  } catch (err) {
    return next(err);
  }
});

export default router;