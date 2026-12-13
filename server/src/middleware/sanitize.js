/**
 * Deeply sanitizes incoming req.body, req.query, and req.params to prevent:
 * 1. MongoDB operator injection ($gt, $ne, $where, dot-notation keys)
 * 2. Stored XSS in chat messages, AI prompts, and venue descriptions
 */
function sanitizeValue(val, skipHtmlEscape = false) {
  if (typeof val === 'string') {
    const trimmed = val.replace(/\0/g, '');
    if (skipHtmlEscape) return trimmed;
    return trimmed
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  if (Array.isArray(val)) {
    return val.map((item) => sanitizeValue(item, skipHtmlEscape));
  }

  if (val && typeof val === 'object') {
    const cleanObj = {};
    for (const [rawKey, rawVal] of Object.entries(val)) {
      if (rawKey.startsWith('$') || rawKey.includes('.')) {
        continue; // Strip MongoDB operator keys
      }
      const skipEscapeForKey =
        rawKey === 'password' ||
        rawKey === 'refreshToken' ||
        rawKey === 'accessToken' ||
        rawKey === 'email';
      cleanObj[rawKey] = sanitizeValue(rawVal, skipEscapeForKey);
    }
    return cleanObj;
  }

  return val;
}

export function sanitizeRequest(req, _res, next) {
  if (req.body && typeof req.body === 'object') {
    req.body = sanitizeValue(req.body);
  }
  if (req.query && typeof req.query === 'object') {
    req.query = sanitizeValue(req.query);
  }
  if (req.params && typeof req.params === 'object') {
    req.params = sanitizeValue(req.params);
  }
  next();
}
