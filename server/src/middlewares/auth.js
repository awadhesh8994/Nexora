import { verifyAccess } from '../utils/tokens.js';
import { unauthorized } from '../utils/errors.js';

export function requireAuth(req, _res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return next(unauthorized());
  try {
    req.userId = verifyAccess(token).sub;
    next();
  } catch {
    next(unauthorized('Session expired'));
  }
}
