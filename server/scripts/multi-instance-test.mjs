// Verifies horizontal scaling: two API instances + Redis behave like one system.
//   MONGO_URI=... REDIS_URL=... node scripts/multi-instance-test.mjs http://localhost:5001 http://localhost:5002
import { io } from 'socket.io-client';
const [A, B] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (name, ok) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`); if (!ok) failed++; };

async function api(base, method, path, body, token) {
  const r = await fetch(`${base}/api/v1${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return r.json();
}
const stamp = Date.now();
const mkUser = async (base, name) => { const r = await api(base, 'POST', '/auth/register', { name, email: `${name}${stamp}@mi.test`, password: 'Password123' }); return { ...r, name }; };
const sock = (base, token) => new Promise((res, rej) => { const s = io(base, { auth: { token }, transports: ['websocket'], reconnection: false }); s.on('connect', () => res(s)); s.on('connect_error', rej); });
const emit = (s, e, p) => new Promise((r) => s.emit(e, p, r));
const waitFor = (s, ev, pred = () => true, ms = 4000) => new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('timeout ' + ev)), ms); const h = (p) => { if (pred(p)) { clearTimeout(t); s.off(ev, h); res(p); } }; s.on(ev, h); });

const alice = await mkUser(A, 'Alice'); const bob = await mkUser(B, 'Bob');
const ws = (await api(A, 'POST', '/workspaces', { name: 'Scale' }, alice.accessToken)).workspace;
const boot = await api(A, 'GET', `/workspaces/${ws.id}/bootstrap`, null, alice.accessToken);
await api(B, 'POST', '/workspaces/join', { code: boot.workspace.inviteCode }, bob.accessToken);
const general = boot.channels.find((c) => c.name === 'general');

const sa = await sock(A, alice.accessToken); // Alice -> instance A
const sb = await sock(B, bob.accessToken);   // Bob   -> instance B

const got = waitFor(sb, 'message:new', (p) => p.message.content === 'across instances');
const ack = await emit(sa, 'message:send', { roomType: 'channel', roomId: general.id, content: 'across instances' });
check('message sent on instance A is delivered to a user on instance B', ack.ok && (await got).message.sender.name === 'Alice');

const typing = waitFor(sb, 'typing', (p) => p.typing);
sa.emit('typing:start', { roomType: 'channel', roomId: general.id });
check('typing indicator crosses instances', !!(await typing.catch(() => null)));

// Bob joins a new channel created on A after he connected to B: rooms must update on his live socket
const created = await api(A, 'POST', `/workspaces/${ws.id}/channels`, { name: 'late-channel' }, alice.accessToken);
await api(B, 'POST', `/channels/${created.channel.id}/join`, null, bob.accessToken);
const got2 = waitFor(sb, 'message:new', (p) => p.message.content === 'hello late');
await api(A, 'POST', `/channels/${created.channel.id}/join`, null, alice.accessToken);
const ack2 = await emit(sa, 'message:send', { roomType: 'channel', roomId: created.channel.id, content: 'hello late' });
check('room membership changes apply across instances', ack2.ok && !!(await got2.catch(() => null)));

// Presence is shared through Redis
const bootB = await api(B, 'GET', `/workspaces/${ws.id}/bootstrap`, null, bob.accessToken);
check('presence visible across instances (Alice online as seen from B)', bootB.members.find((m) => m.name === 'Alice')?.status === 'online');
const off = waitFor(sb, 'presence:update', (p) => p.status === 'offline');
sa.close();
check('offline event propagates across instances', !!(await off.catch(() => null)));
await sleep(200);
const bootB2 = await api(B, 'GET', `/workspaces/${ws.id}/bootstrap`, null, bob.accessToken);
check('presence cleared in Redis after disconnect', bootB2.members.find((m) => m.name === 'Alice')?.status === 'offline');

// Shared rate limiting: hits on instance A count against instance B
let blocked = 0;
for (let i = 0; i < 14; i++) { const r = await fetch(`${i % 2 ? A : B}/api/v1/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `nobody${stamp}@mi.test`, password: 'wrongpass1' }) }); if (r.status === 429) blocked++; }
check('login rate limit is shared by both instances', blocked >= 3);

sb.close();
console.log(failed ? `\n${failed} check(s) failed` : '\nAll multi-instance checks passed');
process.exit(failed ? 1 : 0);
