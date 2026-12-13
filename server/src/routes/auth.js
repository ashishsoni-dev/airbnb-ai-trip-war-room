import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { User } from '../models/User.js';
import { Trip } from '../models/Trip.js';
import { ALLOWED_DIETARY_TAGS, ROLES } from '../utils/geo.js';
import {
  issueTokens,
  requireAuth,
  verifyRefreshToken
} from '../middleware/jwtAuth.js';
import { authLimiter } from '../middleware/rateLimit.js';

const router = Router();

async function attachInviteCodeIfValid(user, rawInviteCode) {
  if (!rawInviteCode || typeof rawInviteCode !== 'string') return null;
  const code = rawInviteCode.trim().toUpperCase();
  if (!code) return null;

  const trip = await Trip.findOne({ inviteCode: code });
  if (!trip) return null;

  const uid = user._id.toString();
  const alreadyMember = trip.participantIds.some((id) => id.toString() === uid);
  if (!alreadyMember && trip.participantIds.length < (trip.settings?.maxParticipants || 12)) {
    trip.participantIds.push(user._id);
    const assignedRole = user.role === 'viewer' ? 'viewer' : 'planner';
    trip.participantRoles.set(uid, assignedRole);
    await trip.save();
  }
  return {
    tripId: trip._id.toString(),
    inviteCode: trip.inviteCode,
    title: trip.title,
    destination: trip.destination
  };
}

/**
 * GET /api/v1/auth/validate-invite/:code
 * Live validation for optional Room Invite Code input on Screen 1 (/auth).
 */
router.get('/validate-invite/:code', async (req, res, next) => {
  try {
    const code = String(req.params.code || '').trim().toUpperCase();
    const trip = await Trip.findOne({ inviteCode: code }).select(
      '_id inviteCode title destination status participantIds settings.maxParticipants'
    );
    if (!trip) {
      return res.status(404).json({ valid: false, error: 'Invite code not found.' });
    }
    return res.status(200).json({
      valid: true,
      tripId: trip._id.toString(),
      inviteCode: trip.inviteCode,
      title: trip.title,
      destination: trip.destination,
      status: trip.status,
      participantCount: trip.participantIds.length,
      maxParticipants: trip.settings?.maxParticipants || 12
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/v1/auth/register
 */
router.post('/register', authLimiter, async (req, res, next) => {
  try {
    const {
      email,
      password,
      displayName,
      role = 'planner',
      dietaryTags = [],
      budgetCeiling = 150,
      inviteCode
    } = req.body || {};

    if (!email || !password || !displayName) {
      return res.status(400).json({ error: 'email, password, and displayName are required.' });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }

    const normalizedRole = ROLES.includes(role) ? role : 'planner';
    const cleanTags = Array.isArray(dietaryTags)
      ? dietaryTags.filter((t) => ALLOWED_DIETARY_TAGS.includes(t))
      : [];
    const numericBudget = Math.min(5000, Math.max(10, Number(budgetCeiling) || 150));

    const existing = await User.findOne({ email: String(email).toLowerCase().trim() });
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const passwordHash = await bcrypt.hash(String(password), 10);
    const user = await User.create({
      email: String(email).toLowerCase().trim(),
      displayName: String(displayName).trim(),
      passwordHash,
      role: normalizedRole,
      preferences: {
        dietaryTags: cleanTags,
        budgetCeiling: numericBudget
      }
    });

    const tokens = issueTokens(user);
    user.refreshTokens = [tokens.refreshToken];
    await user.save();

    const joinedTrip = await attachInviteCodeIfValid(user, inviteCode);

    return res.status(201).json({
      user: user.toSafeJSON(),
      ...tokens,
      joinedTrip
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/v1/auth/login
 */
router.post('/login', authLimiter, async (req, res, next) => {
  try {
    const {
      email,
      password,
      role,
      dietaryTags,
      budgetCeiling,
      inviteCode
    } = req.body || {};

    if (!email || !password) {
      return res.status(400).json({ error: 'email and password are required.' });
    }

    const user = await User.findOne({ email: String(email).toLowerCase().trim() });
    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const validPassword = await bcrypt.compare(String(password), user.passwordHash);
    if (!validPassword) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    // Allow profile constraint updates on login if submitted from Screen 1 setup panel
    if (Array.isArray(dietaryTags)) {
      user.preferences.dietaryTags = dietaryTags.filter((t) => ALLOWED_DIETARY_TAGS.includes(t));
    }
    if (budgetCeiling !== undefined && !Number.isNaN(Number(budgetCeiling))) {
      user.preferences.budgetCeiling = Math.min(5000, Math.max(10, Number(budgetCeiling)));
    }
    if (role && ROLES.includes(role) && user.role !== 'admin') {
      // Non-admin users can switch between viewer/planner/leader demo personas if requested
      if (['viewer', 'planner', 'leader'].includes(role)) {
        user.role = role;
      }
    }

    const tokens = issueTokens(user);
    user.refreshTokens = [...(user.refreshTokens || []).slice(-4), tokens.refreshToken];
    await user.save();

    const joinedTrip = await attachInviteCodeIfValid(user, inviteCode);

    return res.status(200).json({
      user: user.toSafeJSON(),
      ...tokens,
      joinedTrip
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/v1/auth/refresh
 */
router.post('/refresh', async (req, res, next) => {
  try {
    const { refreshToken } = req.body || {};
    if (!refreshToken) {
      return res.status(400).json({ error: 'refreshToken is required.' });
    }

    let decoded;
    try {
      decoded = verifyRefreshToken(refreshToken);
    } catch {
      return res.status(401).json({ error: 'Invalid or expired refreshToken.' });
    }

    const user = await User.findById(decoded.sub);
    if (!user || !user.refreshTokens.includes(refreshToken)) {
      return res.status(401).json({ error: 'Refresh token revoked or user not found.' });
    }

    const tokens = issueTokens(user);
    user.refreshTokens = [
      ...user.refreshTokens.filter((t) => t !== refreshToken).slice(-4),
      tokens.refreshToken
    ];
    await user.save();

    return res.status(200).json({
      user: user.toSafeJSON(),
      ...tokens
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/v1/auth/me
 */
router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({ error: 'User not found.' });
    }
    return res.status(200).json({ user: user.toSafeJSON() });
  } catch (err) {
    return next(err);
  }
});

/**
 * PATCH /api/v1/auth/preferences
 */
router.patch('/preferences', requireAuth, async (req, res, next) => {
  try {
    const { dietaryTags, budgetCeiling, displayName } = req.body || {};
    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({ error: 'User not found.' });
    }

    if (Array.isArray(dietaryTags)) {
      user.preferences.dietaryTags = dietaryTags.filter((t) => ALLOWED_DIETARY_TAGS.includes(t));
    }
    if (budgetCeiling !== undefined && !Number.isNaN(Number(budgetCeiling))) {
      user.preferences.budgetCeiling = Math.min(5000, Math.max(10, Number(budgetCeiling)));
    }
    if (displayName && String(displayName).trim()) {
      user.displayName = String(displayName).trim();
    }

    await user.save();
    return res.status(200).json({ user: user.toSafeJSON() });
  } catch (err) {
    return next(err);
  }
});

export default router;
