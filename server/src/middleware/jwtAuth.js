import crypto from 'crypto';
import jwt from 'jsonwebtoken';

const getAccessSecret = () =>
  process.env.JWT_ACCESS_SECRET || 'replace_with_strong_random_access_secret_key_2026';

const getRefreshSecret = () =>
  process.env.JWT_REFRESH_SECRET || 'replace_with_strong_random_refresh_secret_key_2026';

export function issueTokens(user) {
  const payload = {
    sub: user._id ? user._id.toString() : user.id,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    jti: crypto.randomUUID()
  };

  const accessToken = jwt.sign(payload, getAccessSecret(), {
    expiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '1h'
  });

  const refreshToken = jwt.sign(
    { sub: payload.sub, type: 'refresh', jti: crypto.randomUUID() },
    getRefreshSecret(),
    { expiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d' }
  );

  return { accessToken, refreshToken, expiresInSeconds: 3600 };
}

export function verifyAccessToken(token) {
  return jwt.verify(token, getAccessSecret());
}

export function verifyRefreshToken(token) {
  return jwt.verify(token, getRefreshSecret());
}

export function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing or malformed Bearer token.' });
  }

  const token = authHeader.slice(7).trim();
  try {
    const decoded = verifyAccessToken(token);
    req.user = {
      id: decoded.sub,
      email: decoded.email,
      displayName: decoded.displayName,
      role: decoded.role
    };
    return next();
  } catch (err) {
    return res.status(401).json({
      error: err.name === 'TokenExpiredError' ? 'Access token expired.' : 'Invalid access token.'
    });
  }
}