import { Server } from 'socket.io';
import { z } from 'zod';
import { env } from '../config/env.js';
import { redis } from '../config/redis.js';
import { presence } from '../utils/presence.js';
import { isOurFileUrl } from '../utils/files.js';
import { verifyAccess } from '../utils/tokens.js';
import { User } from '../modules/auth/user.model.js';
import { Workspace } from '../modules/workspaces/workspace.model.js';
import { Channel } from '../modules/channels/channel.model.js';
import { Conversation } from '../modules/conversations/conversation.model.js';
import * as svc from '../modules/messages/message.service.js';

const roomRef = z.object({ roomType: z.enum(['channel', 'conversation']), roomId: z.string().min(12) });
const attachment = z.object({
  url: z.string().refine(isOurFileUrl, 'Invalid attachment'),
  name: z.string().max(120),
  size: z.number().max(10 * 1024 * 1024),
  mime: z.string().max(120),
});
const sendSchema = roomRef.extend({
  content: z.string().max(4000).optional(),
  attachments: z.array(attachment).max(5).optional(),
  parent: z.string().nullable().optional(),
  clientId: z.string().max(64).optional(),
});

/** Wraps a socket handler: validates, runs, and always answers the ack callback. */
const handle = (fn) => async (payload, ack) => {
  try {
    const data = await fn(payload ?? {});
    if (typeof ack === 'function') ack({ ok: true, data });
  } catch (e) {
    const known = e.status || e.name === 'ZodError';
    if (!known) console.error('[socket]', e);
    if (typeof ack === 'function') ack({ ok: false, error: known ? (e.name === 'ZodError' ? 'Invalid request' : e.message) : 'Something went wrong' });
  }
};

export async function initSockets(httpServer, app) {
  const io = new Server(httpServer, {
    cors: { origin: env.corsOrigins, credentials: true },
    pingInterval: 25000,
    pingTimeout: 20000,
    maxHttpBufferSize: 1e6,
  });

  // Redis adapter lets several server instances share rooms and events.
  if (redis) {
    const { createAdapter } = await import('@socket.io/redis-adapter');
    io.adapter(createAdapter(redis.duplicate(), redis.duplicate()));
    console.log('[socket] Redis adapter enabled');
  }

  // 1) Authenticate, then 2) join only the rooms the user is allowed in.
  io.use(async (socket, next) => {
    try {
      const { sub } = verifyAccess(socket.handshake.auth?.token || '');
      const user = await User.findById(sub).select('name');
      if (!user) throw new Error('no user');
      const [wss, chs, cvs] = await Promise.all([
        Workspace.find({ 'members.user': sub }).select('_id').lean(),
        Channel.find({ 'members.user': sub }).select('_id').lean(),
        Conversation.find({ 'participants.user': sub }).select('_id').lean(),
      ]);
      socket.data.userId = sub;
      socket.data.name = user.name;
      socket.join([`user:${sub}`, ...wss.map((w) => `workspace:${w._id}`), ...chs.map((c) => `channel:${c._id}`), ...cvs.map((c) => `conversation:${c._id}`)]);
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });

  const announce = async (userId, status, lastSeen) => {
    const wss = await Workspace.find({ 'members.user': userId }).select('_id').lean();
    if (wss.length) io.to(wss.map((w) => `workspace:${w._id}`)).emit('presence:update', { userId: String(userId), status, lastSeen });
  };

  io.on('connection', (socket) => {
    const uid = socket.data.userId;
    let burst = [];
    const allowed = () => {
      const now = Date.now();
      burst = burst.filter((t) => now - t < 10000);
      if (burst.length >= env.socketMsgBurst) return false;
      burst.push(now);
      return true;
    };

    // Presence: count this device; announce only when it is the user's first one.
    (async () => {
      const devices = await presence.add(uid, socket.id);
      if (devices === 1) {
        const u = await User.findById(uid).select('status');
        await announce(uid, u?.status || 'online', null);
      }
    })().catch((e) => console.error('[presence]', e.message));
    const beat = setInterval(() => presence.heartbeat(uid, socket.id).catch(() => {}), 30_000);

    socket.on('message:send', handle(async (p) => {
      if (!allowed()) throw Object.assign(new Error('You are sending messages too quickly'), { status: 429 });
      const d = sendSchema.parse(p);
      return svc.sendMessage(io, uid, d);
    }));
    socket.on('message:edit', handle((p) => svc.editMessage(io, uid, z.string().parse(p.id), p.content)));
    socket.on('message:delete', handle((p) => svc.deleteMessage(io, uid, z.string().parse(p.id))));
    socket.on('reaction:add', handle((p) => svc.toggleReaction(io, uid, z.string().parse(p.id), p.emoji)));
    socket.on('message:pin', handle((p) => svc.togglePin(io, uid, z.string().parse(p.id))));
    socket.on('message:read', handle(async (p) => {
      const d = roomRef.parse(p);
      await svc.roomAccess(uid, d.roomType, d.roomId);
      await svc.markRead(io, uid, d.roomType, d.roomId);
    }));

    const typing = (on) => (p) => {
      const parsed = roomRef.safeParse(p);
      if (!parsed.success) return;
      const room = svc.roomName(parsed.data.roomType, parsed.data.roomId);
      if (!socket.rooms.has(room)) return; // only members can announce typing
      socket.to(room).emit('typing', { ...parsed.data, userId: uid, name: socket.data.name, typing: on });
    };
    socket.on('typing:start', typing(true));
    socket.on('typing:stop', typing(false));

    socket.on('presence:set', handle(async (p) => {
      const { status } = z.object({ status: z.enum(['online', 'away', 'busy']) }).parse(p);
      await User.updateOne({ _id: uid }, { status });
      await announce(uid, status, null);
    }));

    socket.on('disconnect', async () => {
      clearInterval(beat);
      try {
        const left = await presence.remove(uid, socket.id);
        if (left === 0) {
          const lastSeen = new Date();
          await User.updateOne({ _id: uid }, { lastSeen });
          await announce(uid, 'offline', lastSeen); // only when every device is gone
        }
      } catch {}
    });
  });

  app.set('io', io);
  return io;
}
