import Redis from 'ioredis';
import { env } from './env.js';

/** Shared Redis client (null when REDIS_URL is not set: the app then runs single-instance). */
export const redis = env.redisUrl
  ? new Redis(env.redisUrl, { maxRetriesPerRequest: 3, enableAutoPipelining: true })
  : null;

if (redis) redis.on('error', (e) => console.error('[redis]', e.message));
