import { Router } from 'express';
import { VenueMetadata } from '../models/VenueMetadata.js';
import { haversineKm } from '../utils/geo.js';

const router = Router();

/**
 * GET /api/v1/destinations
 * Lists all destinations available in the local offline catalog.
 */
router.get('/', async (_req, res, next) => {
  try {
    const summary = await VenueMetadata.aggregate([
      {
        $group: {
          _id: '$destination',
          venueCount: { $sum: 1 },
          lodgingCount: {
            $sum: { $cond: [{ $eq: ['$category', 'lodging'] }, 1, 0] }
          },
          avgPrice: { $avg: '$pricePerPerson' }
        }
      },
      { $sort: { _id: 1 } }
    ]);

    return res.status(200).json({
      destinations: summary.map((d) => ({
        destination: d._id,
        venueCount: d.venueCount,
        lodgingCount: d.lodgingCount,
        avgPricePerPerson: Number(d.avgPrice.toFixed(2))
      }))
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/v1/destinations/:destination/venues?near=lat,lng&radiusKm=n
 * Returns venue metadata filtered by destination and optional Haversine radius (PRD Section 7.3.2).
 */
router.get('/:destination/venues', async (req, res, next) => {
  try {
    const destination = decodeURIComponent(req.params.destination).trim();
    const { near, radiusKm = '2', category, dietary, maxPrice } = req.query;

    const filter = {
      destination: { $regex: new RegExp(`^${destination.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }
    };

    if (category && category !== 'all') {
      filter.category = String(category).toLowerCase();
    }

    if (dietary) {
      const tags = String(dietary)
        .split(',')
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean);
      if (tags.length > 0) {
        filter.dietaryTags = { $all: tags };
      }
    }

    if (maxPrice !== undefined && !Number.isNaN(Number(maxPrice))) {
      filter.pricePerPerson = { $lte: Number(maxPrice) };
    }

    let anchor = null;
    const maxRadius = Math.max(0.1, Number(radiusKm) || 2);

    if (near) {
      const [latStr, lngStr] = String(near).split(',');
      const lat = Number(latStr);
      const lng = Number(lngStr);
      if (Number.isNaN(lat) || Number.isNaN(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        return res.status(400).json({ error: 'Invalid near parameter. Expected near=lat,lng' });
      }
      anchor = { lat, lng };
      // Bounding box pre-filter leveraging compound index (destination, coordinates.lat, coordinates.lng)
      const latDelta = maxRadius / 110.574;
      const lngDelta = maxRadius / (111.32 * Math.cos((lat * Math.PI) / 180) || 1);
      filter['coordinates.lat'] = { $gte: lat - latDelta, $lte: lat + latDelta };
      filter['coordinates.lng'] = { $gte: lng - lngDelta, $lte: lng + lngDelta };
    }

    const candidates = await VenueMetadata.find(filter).sort({ rating: -1, pricePerPerson: 1 });

    let venues = candidates.map((v) => {
      const distanceKm = anchor
        ? haversineKm(anchor.lat, anchor.lng, v.coordinates.lat, v.coordinates.lng)
        : null;
      return {
        venueId: v.venueCode,
        _id: v._id.toString(),
        destination: v.destination,
        name: v.name,
        category: v.category,
        pricePerPerson: v.pricePerPerson,
        dietaryTags: v.dietaryTags,
        hours: v.hours,
        coordinates: v.coordinates,
        rating: v.rating,
        description: v.description,
        ...(distanceKm !== null ? { distanceKm } : {})
      };
    });

    if (anchor) {
      venues = venues
        .filter((v) => v.distanceKm <= maxRadius)
        .sort((a, b) => a.distanceKm - b.distanceKm);
    }

    return res.status(200).json({
      destination,
      count: venues.length,
      venues
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
