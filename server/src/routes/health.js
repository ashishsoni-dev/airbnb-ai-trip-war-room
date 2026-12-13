import { Router } from 'express';
import { getDbHealth } from '../config/db.js';

const router = Router();

router.get('/', (_req, res) => {
  const db = getDbHealth();
  res.status(200).json({
    status: 'ok',
    service: 'airbnb-ai-trip-war-room',
    track: 'Track A — Full-Stack',
    db,
    uptimeSec: Math.round(process.uptime()),
    timestamp: new Date().toISOString()
  });
});

export default router;
