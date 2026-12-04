import rateLimit from 'express-rate-limit';
import { RedisStore } from 'rate-limit-redis';
import { redis } from '../config/redis.js';

let n = 0;
/** Rate limiter whose counters are shared by all server instances when Redis is configured. */
export function limiter({ windowMs, limit, message, keyGenerator }) {
  const prefix = `cs:rl:${n++}:`;
  return rateLimit({
    windowMs, limit, keyGenerator, standardHeaders: true, legacyHeaders: false, message: { message },
    ...(redis ? { store: new RedisStore({ sendCommand: (...args) => redis.call(...args), prefix }) } : {}),
  });
}
