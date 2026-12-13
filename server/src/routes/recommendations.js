import express from 'express';
import { requireAuth } from '../middleware/jwtAuth.js';
import {
  getGroupRecommendations,
  recordInteraction,
  evaluatePrecisionAtK
} from '../services/recommendationEngine.js';

const router = express.Router();

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const { tripId = null, destination = null, limit = 6 } = req.query;
    const recommendations = await getGroupRecommendations({
      userId: req.user.id,
      tripId,
      destination,
      limit: Number(limit) || 6
    });
    const evaluation = await evaluatePrecisionAtK({ k: 5 });

    return res.status(200).json({
      userId: req.user.id,
      recommendations,
      evaluation
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/interactions', requireAuth, async (req, res, next) => {
  try {
    const { tripId = null, destination, category, liked = true, coTraveledWith = [] } = req.body || {};
    if (!destination || !category) {
      return res.status(400).json({ error: 'destination and category are required.' });
    }

    const interaction = await recordInteraction({
      userId: req.user.id,
      tripId,
      destination,
      category,
      liked,
      coTraveledWith
    });

    const recommendations = await getGroupRecommendations({
      userId: req.user.id,
      tripId,
      limit: 6
    });

    return res.status(201).json({
      interactionId: interaction._id.toString(),
      recommendations
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/eval', requireAuth, async (req, res, next) => {
  try {
    const k = Math.max(1, Math.min(10, Number(req.query.k) || 5));
    const evaluation = await evaluatePrecisionAtK({ k });
    return res.status(200).json(evaluation);
  } catch (err) {
    return next(err);
  }
});

export default router;