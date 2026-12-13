import { Trip } from '../models/Trip.js';

/**
 * Global 4-Tier RBAC Middleware (Viewer, Planner, Leader, Admin)
 * Enforced server-side per PRD Section 10.1.
 */
export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !req.user.role) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: `Forbidden: requires role [${allowedRoles.join(', ')}], current role is '${req.user.role}'.`
      });
    }
    return next();
  };
}

/**
 * Room-level RBAC Middleware checking a participant's effective role inside a Trip Room.
 * Platform 'admin' is permitted for inspection/support; room 'leader' owns Leader actions.
 */
export function requireTripRole(...allowedRoomRoles) {
  return async (req, res, next) => {
    try {
      const tripId = req.params.id || req.params.tripId;
      if (!tripId) {
        return res.status(400).json({ error: 'Trip ID parameter missing.' });
      }

      const trip = await Trip.findById(tripId);
      if (!trip) {
        return res.status(404).json({ error: 'Trip room not found.' });
      }

      req.trip = trip;

      if (req.user.role === 'admin') {
        req.tripRole = 'admin';
        return next();
      }

      const isLeader = trip.leaderUserId.toString() === req.user.id;
      const mappedRole = trip.participantRoles?.get(req.user.id);
      const effectiveRole = isLeader ? 'leader' : mappedRole;

      if (!effectiveRole) {
        return res.status(403).json({ error: 'Forbidden: you are not a participant of this Trip Room.' });
      }

      if (!allowedRoomRoles.includes(effectiveRole)) {
        return res.status(403).json({
          error: `Forbidden: requires room role [${allowedRoomRoles.join(', ')}], your room role is '${effectiveRole}'.`
        });
      }

      req.tripRole = effectiveRole;
      return next();
    } catch (err) {
      return next(err);
    }
  };
}
