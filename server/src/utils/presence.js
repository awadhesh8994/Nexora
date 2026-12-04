import { redis } from '../config/redis.js';

const TTL_MS = 90_000; // a connection that stops heart-beating disappears after this

/**
 * Tracks which devices (sockets) each user has connected.
 * Redis-backed when REDIS_URL is set (works across many server instances), in-memory otherwise.
 */
function memoryPresence() {
  const map = new Map();
  return {
    async add(uid, sid) { const s = map.get(uid) || new Set(); s.add(sid); map.set(uid, s); return s.size; },
    async remove(uid, sid) { const s = map.get(uid); if (!s) return 0; s.delete(sid); if (!s.size) map.delete(uid); return s.size; },
    async heartbeat() {},
    async online(uids) { return new Set(uids.map(String).filter((u) => map.has(u))); },
  };
}

function redisPresence() {
  const key = (u) => `cs:presence:${u}`;
  return {
    async add(uid, sid) {
      const now = Date.now();
      const res = await redis.multi().zremrangebyscore(key(uid), '-inf', now).zadd(key(uid), now + TTL_MS, sid).pexpire(key(uid), TTL_MS * 2).zcard(key(uid)).exec();
      return res[3][1];
    },
    async remove(uid, sid) {
      const res = await redis.multi().zrem(key(uid), sid).zremrangebyscore(key(uid), '-inf', Date.now()).zcard(key(uid)).exec();
      return res[2][1];
    },
    async heartbeat(uid, sid) { await redis.multi().zadd(key(uid), Date.now() + TTL_MS, sid).pexpire(key(uid), TTL_MS * 2).exec(); },
    async online(uids) {
      const now = Date.now();
      const pipe = redis.pipeline();
      uids.forEach((u) => pipe.zcount(key(u), now, '+inf'));
      const res = await pipe.exec();
      return new Set(uids.map(String).filter((_, i) => res[i][1] > 0));
    },
  };
}

export const presence = redis ? redisPresence() : memoryPresence();
