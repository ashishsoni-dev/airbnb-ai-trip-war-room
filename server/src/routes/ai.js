import { Router } from 'express';
import { requireAuth } from '../middleware/jwtAuth.js';
import { requireTripRole } from '../middleware/rbac.js';
import { askAiConcierge } from '../services/conciergeEngine.js';

const router = Router({ mergeParams: true });

router.post(
  '/ask',
  requireAuth,
  requireTripRole('viewer', 'planner', 'leader', 'admin'),
  async (req, res, next) => {
    try {
      const { question, anchorItemId = null, travelBufferMinutes = 30 } = req.body || {};
      if (!question || !String(question).trim()) {
        return res.status(400).json({ error: 'question is required.' });
      }

      const io = req.app.get('io') || null;
      const result = await askAiConcierge({
        tripId: req.params.id,
        userId: req.user.id,
        senderName: req.user.displayName,
        question: String(question).trim(),
        anchorItemId,
        travelBufferMinutes: Math.max(0, Math.min(120, Number(travelBufferMinutes) || 30)),
        persistChat: true,
        io
      });

      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }
);

export default router;