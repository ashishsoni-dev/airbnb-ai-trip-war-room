import recommendationsRoutes from './routes/recommendations.js';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { sanitizeRequest } from './middleware/sanitize.js';
import { apiLimiter } from './middleware/rateLimit.js';
import healthRouter from './routes/health.js';
import authRouter from './routes/auth.js';
import tripsRouter from './routes/trips.js';
import destinationsRouter from './routes/destinations.js';
import adminRouter from './routes/admin.js';
import aiRouter from './routes/ai.js';

export function createApp() {
  const app = express();

  app.use(helmet({ crossOriginResourcePolicy: false }));
  app.use(
    cors({
      origin: process.env.CLIENT_URL || '*',
      credentials: true
    })
  );
  app.use(express.json({ limit: '5mb' }));
  app.use(sanitizeRequest);
  app.use('/api/v1', apiLimiter);

  app.use((req, res, next) => {
    req.correlationId =
      req.headers['x-correlation-id'] ||
      `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    res.setHeader('X-Correlation-Id', req.correlationId);
    next();
  });

  app.use('/api/v1/health', healthRouter);
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/trips', tripsRouter);
  app.use('/api/v1/trips/:id/ai', aiRouter);
  app.use('/api/v1/destinations', destinationsRouter);
  app.use('/api/v1/admin', adminRouter);
  app.use('/api/v1/recommendations', recommendationsRoutes);

  app.use((_req, res) => {
    res.status(404).json({ error: 'Endpoint not found.' });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, _next) => {
    if (err.name === 'CastError') {
      return res.status(400).json({ error: 'Invalid resource identifier format.' });
    }
    if (err.name === 'ValidationError') {
      return res.status(400).json({ error: err.message });
    }
    console.error(`[${req.correlationId || 'err'}]`, err);
    return res.status(err.status || 500).json({
      error: err.message || 'Internal server error.'
    });
  });

  return app;
}