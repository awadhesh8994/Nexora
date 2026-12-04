// Load test: many concurrent sockets chatting in channels.
//   node scripts/loadtest.mjs http://localhost:5000 [users=500] [channels=10] [seconds=20] [msgEverySec=5]
// Creates users straight in MongoDB (fast) and signs tokens locally, so it measures chat throughput, not bcrypt.
import mongoose from 'mongoose';
import { io } from 'socket.io-client';
import { connectDb } from '../src/config/db.js';
import { User } from '../src/modules/auth/user.model.js';
import { Workspace } from '../src/modules/workspaces/workspace.model.js';
import { Channel } from '../src/modules/channels/channel.model.js';
import { signAccess } from '../src/utils/tokens.js';

const [base = 'http://localhost:5000', U = '500', C = '10', S = '20', EVERY = '5'] = process.argv.slice(2);
const users = +U, chans = +C, seconds = +S, every = +EVERY;
await connectDb();
const tag = `lt${Date.now()}`;
const docs = await User.insertMany(Array.from({ length: users }, (_, i) => ({ name: `Load ${i}`, email: `${tag}-${i}@load.test`, password: 'x', emailVerified: true })));
const ws = await Workspace.create({ name: `Load ${tag}`, owner: docs[0]._id, members: docs.map((u, i) => ({ user: u._id, role: i ? 'member' : 'owner' })) });
const per = Math.ceil(users / chans);
const channels = await Channel.insertMany(Array.from({ length: chans }, (_, c) => ({ workspace: ws._id, name: `load-${c}`, createdBy: docs[0]._id, members: docs.filter((_, i) => i % chans === c || (i + 1) % chans === c).map((u) => ({ user: u._id })) })));
const memberOf = new Map(docs.map((u) => [String(u._id), []]));
channels.forEach((c) => c.members.forEach((m) => memberOf.get(String(m.user)).push(String(c._id))));

const lat = []; let sent = 0, acked = 0, failed = 0, delivered = 0, connectFail = 0;
const sockets = [];
const t0 = Date.now();
// connect in batches so we don't open thousands of handshakes at once
for (let i = 0; i < docs.length; i += 100) {
  await Promise.all(docs.slice(i, i + 100).map((u) => new Promise((res) => {
    const s = io(base, { auth: { token: signAccess(u._id) }, transports: ['websocket'], reconnection: false });
    s.data = { uid: String(u._id) };
    s.on('connect', () => { sockets.push(s); res(); });
    s.on('connect_error', () => { connectFail++; res(); });
    s.on('message:new', () => { delivered++; });
  })));
}
console.log(`connected ${sockets.length}/${users} sockets in ${((Date.now() - t0) / 1000).toFixed(1)}s (failures: ${connectFail})`);

const end = Date.now() + seconds * 1000;
await Promise.all(sockets.map(async (s, i) => {
  const rooms = memberOf.get(s.data.uid);
  await new Promise((r) => setTimeout(r, Math.random() * every * 1000));
  while (Date.now() < end) {
    const t = performance.now(); sent++;
    await new Promise((res) => s.timeout(10000).emit('message:send', { roomType: 'channel', roomId: rooms[Math.floor(Math.random() * rooms.length)], content: `load message ${sent}` }, (err, r) => {
      if (err || !r?.ok) failed++; else { acked++; lat.push(performance.now() - t); }
      res();
    }));
    await new Promise((r) => setTimeout(r, every * 1000 * (0.6 + Math.random() * 0.8)));
  }
}));
await new Promise((r) => setTimeout(r, 1500));
lat.sort((a, b) => a - b);
const p = (q) => lat.length ? lat[Math.min(lat.length - 1, Math.floor(lat.length * q))].toFixed(0) : 'n/a';
console.log(JSON.stringify({ users, connected: sockets.length, seconds, messagesSent: sent, acked, failed, msgPerSec: +(acked / seconds).toFixed(1), deliveriesPerSec: +(delivered / seconds).toFixed(0), ackMs: { p50: p(0.5), p95: p(0.95), p99: p(0.99), max: lat.at(-1)?.toFixed(0) } }, null, 1));
sockets.forEach((s) => s.close());
await Promise.all([User.deleteMany({ email: new RegExp(`^${tag}`) }), Workspace.deleteOne({ _id: ws._id }), Channel.deleteMany({ workspace: ws._id })]);
const { Message } = await import('../src/modules/messages/message.model.js'); await Message.deleteMany({ workspace: ws._id });
await mongoose.disconnect(); process.exit(0);
