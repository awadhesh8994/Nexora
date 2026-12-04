import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import { env } from '../config/env.js';

export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('hex');

export const signAccess = (userId) => jwt.sign({ sub: String(userId) }, env.accessSecret, { expiresIn: '15m' });
export const verifyAccess = (token) => jwt.verify(token, env.accessSecret);
export const signRefresh = (userId, sid) =>
  jwt.sign({ sub: String(userId), sid: String(sid), jti: randomToken(8) }, env.refreshSecret, { expiresIn: '30d' });
export const verifyRefresh = (token) => jwt.verify(token, env.refreshSecret);
