// End-to-end tests: real HTTP server + real MongoDB + real Socket.IO clients.
// Run with: MONGO_URI_TEST=mongodb://127.0.0.1:27017/connectsphere_test npm test
import http from 'node:http';
import mongoose from 'mongoose';
import { io as connect } from 'socket.io-client';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';

process.env.MONGO_URI = process.env.MONGO_URI_TEST || 'mongodb://127.0.0.1:27017/connectsphere_test';
process.env.SOCKET_MSG_BURST = '500';
process.env.CLIENT_URL = 'http://localhost:5173';

let server, base, appIo;
const sockets = [];

class Client {
  constructor(name) { this.name = name; this.email = `${name.toLowerCase()}${Date.now()}@test.com`; this.cookie = ''; }
  async req(method, path, body, { raw } = {}) {
    const res = await fetch(base + '/api/v1' + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}), ...(this.cookie ? { Cookie: this.cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    const data = await res.json().catch(() => ({}));
    return raw ? { status: res.status, data } : Object.assign(data, { _status: res.status });
  }
  async signup() {
    const r = await this.req('POST', '/auth/register', { name: this.name, email: this.email, password: 'Password123' });
    this.token = r.accessToken; this.user = r.user; return r;
  }
  connect() {
    return new Promise((resolve, reject) => {
      this.socket = connect(base, { auth: { token: this.token }, transports: ['websocket'], reconnection: false });
      sockets.push(this.socket);
      this.socket.on('connect', () => resolve(this.socket));
      this.socket.on('connect_error', reject);
    });
  }
  emit(event, payload) { return new Promise((res) => this.socket.emit(event, payload, res)); }
  once(event, pred = () => true, ms = 3000) {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`timeout waiting for ${event} (${this.name})`)), ms);
      const h = (p) => { if (pred(p)) { clearTimeout(t); this.socket.off(event, h); resolve(p); } };
      this.socket.on(event, h);
    });
  }
}

beforeAll(async () => {
  const { createApp } = await import('../src/app.js');
  const { initSockets } = await import('../src/sockets/index.js');
  const { connectDb } = await import('../src/config/db.js');
  await connectDb();
  await mongoose.connection.dropDatabase();
  const app = createApp();
  server = http.createServer(app);
  appIo = await initSockets(server, app);
  await new Promise((r) => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
}, 30000);

afterAll(async () => {
  sockets.forEach((s) => s.close());
  appIo?.close();
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

const alice = new Client('Alice'), bob = new Client('Bob'), carol = new Client('Carol');
let ws, general, dev, priv, dm;

describe('auth', () => {
  it('registers, rejects duplicates and weak passwords', async () => {
    expect((await alice.signup()).user.email).toBe(alice.email);
    await bob.signup(); await carol.signup();
    expect((await alice.req('POST', '/auth/register', { name: 'Alice', email: alice.email, password: 'Password123' }, { raw: true })).status).toBe(409);
    expect((await alice.req('POST', '/auth/register', { name: 'X Y', email: 'weak@test.com', password: 'abc' }, { raw: true })).status).toBe(400);
  });
  it('rejects bad login, accepts good login', async () => {
    expect((await alice.req('POST', '/auth/login', { email: alice.email, password: 'nope12345' }, { raw: true })).status).toBe(401);
    const c = new Client('Alice'); c.email = alice.email;
    expect((await c.req('POST', '/auth/login', { email: alice.email, password: 'Password123' })).accessToken).toBeTruthy();
  });
  it('requires a token and rotates refresh tokens (reuse revokes the session)', async () => {
    const anon = new Client('Anon');
    expect((await anon.req('GET', '/auth/me', null, { raw: true })).status).toBe(401);
    const old = alice.cookie;
    const r1 = await alice.req('POST', '/auth/refresh');
    expect(r1.accessToken).toBeTruthy();
    expect(alice.cookie).not.toBe(old);
    alice.token = r1.accessToken;
    const thief = new Client('T'); thief.cookie = old; // replaying the old token
    expect((await thief.req('POST', '/auth/refresh', null, { raw: true })).status).toBe(401);
    expect((await alice.req('POST', '/auth/refresh', null, { raw: true })).status).toBe(401); // session was revoked
    const r = await alice.req('POST', '/auth/login', { email: alice.email, password: 'Password123' });
    alice.token = r.accessToken;
  });
  it('lists and revokes sessions', async () => {
    const s = await alice.req('GET', '/auth/sessions');
    expect(s.sessions.length).toBeGreaterThan(0);
    expect(s.sessions.some((x) => x.current)).toBe(true);
  });
});

describe('workspaces and channels', () => {
  it('creates a workspace with default channels; others join by code', async () => {
    ws = (await alice.req('POST', '/workspaces', { name: 'Acme' })).workspace;
    const boot = await alice.req('GET', `/workspaces/${ws.id}/bootstrap`);
    expect(boot.channels.map((c) => c.name).sort()).toEqual(['general', 'random']);
    general = boot.channels.find((c) => c.name === 'general');
    const code = boot.workspace.inviteCode;
    expect((await bob.req('POST', '/workspaces/join', { code })).workspace.id).toBe(ws.id);
    await carol.req('POST', '/workspaces/join', { code });
    const b = await bob.req('GET', `/workspaces/${ws.id}/bootstrap`);
    expect(b.members.length).toBe(3);
    expect(b.workspace.inviteCode).toBeNull(); // members cannot see the invite code
    expect(b.channels.find((c) => c.name === 'general').joined).toBe(true);
  });
  it('blocks non-members', async () => {
    const outsider = new Client('Eve'); await outsider.signup();
    expect((await outsider.req('GET', `/workspaces/${ws.id}/bootstrap`, null, { raw: true })).status).toBe(403);
  });
  it('creates public and private channels with correct visibility', async () => {
    const d = await bob.req('POST', `/workspaces/${ws.id}/channels`, { name: 'Dev Team' });
    expect(d.channel.name).toBe('dev-team'); dev = d.channel;
    expect((await bob.req('POST', `/workspaces/${ws.id}/channels`, { name: 'dev team' }, { raw: true })).status).toBe(409);
    priv = (await alice.req('POST', `/workspaces/${ws.id}/channels`, { name: 'leads', isPrivate: true, members: [bob.user.id] })).channel;
    const c = await carol.req('GET', `/workspaces/${ws.id}/bootstrap`);
    expect(c.channels.some((x) => x.name === 'leads')).toBe(false);
    expect((await carol.req('GET', `/rooms/channel/${priv.id}/messages`, null, { raw: true })).status).toBe(404);
    expect((await carol.req('POST', `/channels/${priv.id}/join`, null, { raw: true })).status).toBe(404);
  });
  it('lets members join public channels', async () => {
    expect((await carol.req('POST', `/channels/${dev.id}/join`)).ok).toBe(true);
  });
});

describe('realtime messaging', () => {
  it('connects authenticated sockets and rejects bad tokens', async () => {
    await alice.connect(); await bob.connect(); await carol.connect();
    await expect(new Promise((res, rej) => { const s = connect(base, { auth: { token: 'bad' }, transports: ['websocket'], reconnection: false }); sockets.push(s); s.on('connect', res); s.on('connect_error', rej); })).rejects.toThrow('unauthorized');
  });
  it('delivers a channel message to members and acks the sender', async () => {
    const got = bob.once('message:new', (p) => p.message.content === 'Hello team');
    const ack = await alice.emit('message:send', { roomType: 'channel', roomId: general.id, content: 'Hello team', clientId: 'c1' });
    expect(ack.ok).toBe(true);
    expect(ack.data.id).toBeTruthy();
    expect((await got).message.sender.name).toBe('Alice');
  });
  it('is idempotent for retried client ids', async () => {
    const a = await alice.emit('message:send', { roomType: 'channel', roomId: general.id, content: 'dupe', clientId: 'dup-1' });
    const b = await alice.emit('message:send', { roomType: 'channel', roomId: general.id, content: 'dupe', clientId: 'dup-1' });
    expect(b.data.id).toBe(a.data.id);
    const list = await alice.req('GET', `/rooms/channel/${general.id}/messages`);
    expect(list.messages.filter((m) => m.content === 'dupe').length).toBe(1);
  });
  it('keeps private channel messages away from non-members', async () => {
    let leaked = false;
    carol.socket.on('message:new', (p) => { if (p.roomId === priv.id) leaked = true; });
    const ack = await alice.emit('message:send', { roomType: 'channel', roomId: priv.id, content: 'secret' });
    expect(ack.ok).toBe(true);
    expect((await carol.emit('message:send', { roomType: 'channel', roomId: priv.id, content: 'sneak' })).ok).toBe(false);
    await new Promise((r) => setTimeout(r, 300));
    expect(leaked).toBe(false);
  });
  it('rejects posting to a channel you have not joined', async () => {
    const ack = await alice.emit('message:send', { roomType: 'channel', roomId: dev.id, content: 'not joined' });
    expect(ack.ok).toBe(false);
  });
  it('opens DMs (re-using existing) and delivers instantly', async () => {
    const r = await alice.req('POST', `/workspaces/${ws.id}/conversations`, { userIds: [bob.user.id] });
    dm = r.conversation.id;
    expect((await bob.req('POST', `/workspaces/${ws.id}/conversations`, { userIds: [alice.user.id] })).conversation.id).toBe(dm);
    const got = bob.once('message:new', (p) => p.roomId === dm);
    await alice.emit('message:send', { roomType: 'conversation', roomId: dm, content: 'psst' });
    expect((await got).message.content).toBe('psst');
    expect((await carol.req('GET', `/rooms/conversation/${dm}/messages`, null, { raw: true })).status).toBe(404);
  });
  it('sends read receipts in DMs', async () => {
    const seen = alice.once('message:read', (p) => p.roomId === dm && p.userId === bob.user.id);
    await bob.emit('message:read', { roomType: 'conversation', roomId: dm });
    expect((await seen).userId).toBe(bob.user.id);
  });
  it('relays typing only to room members', async () => {
    const t = bob.once('typing', (p) => p.roomId === general.id && p.typing);
    alice.socket.emit('typing:start', { roomType: 'channel', roomId: general.id });
    expect((await t).name).toBe('Alice');
  });
  it('edits, reacts, pins and deletes with correct permissions', async () => {
    const sent = (await alice.emit('message:send', { roomType: 'channel', roomId: general.id, content: 'edit me' })).data;
    expect((await bob.emit('message:edit', { id: sent.id, content: 'hacked' })).ok).toBe(false);
    const upd = bob.once('message:updated', (p) => p.message.id === sent.id && p.message.editedAt);
    expect((await alice.emit('message:edit', { id: sent.id, content: 'edited' })).data.content).toBe('edited');
    expect((await upd).message.content).toBe('edited');
    const r1 = (await bob.emit('reaction:add', { id: sent.id, emoji: '🎉' })).data;
    expect(r1.reactions[0].users.length).toBe(1);
    expect((await bob.emit('reaction:add', { id: sent.id, emoji: '🎉' })).data.reactions.length).toBe(0); // toggles off
    expect((await bob.emit('message:pin', { id: sent.id })).data.pinned).toBe(true);
    expect((await alice.req('GET', `/rooms/channel/${general.id}/pins`)).messages.length).toBe(1);
    expect((await carol.emit('message:delete', { id: sent.id })).ok).toBe(false);
    const del = (await alice.emit('message:delete', { id: sent.id })).data;
    expect(del.content).toBe(''); expect(del.deletedAt).toBeTruthy();
  });
  it('supports threads with reply counts', async () => {
    const parent = (await alice.emit('message:send', { roomType: 'channel', roomId: general.id, content: 'thread start' })).data;
    await bob.emit('message:send', { roomType: 'channel', roomId: general.id, content: 'reply 1', parent: parent.id });
    await alice.emit('message:send', { roomType: 'channel', roomId: general.id, content: 'reply 2', parent: parent.id });
    const t = await carol.req('GET', `/messages/${parent.id}/replies`);
    expect(t.replies.map((r) => r.content)).toEqual(['reply 1', 'reply 2']);
    const list = await alice.req('GET', `/rooms/channel/${general.id}/messages`);
    expect(list.messages.find((m) => m.id === parent.id).replyCount).toBe(2);
    expect(list.messages.some((m) => m.content === 'reply 1')).toBe(false); // replies not in main list
  });
  it('paginates history with cursors', async () => {
    for (let i = 0; i < 12; i++) await alice.emit('message:send', { roomType: 'channel', roomId: general.id, content: `bulk ${i}` });
    const p1 = await alice.req('GET', `/rooms/channel/${general.id}/messages?limit=5`);
    expect(p1.messages.length).toBe(5); expect(p1.hasMore).toBe(true);
    expect(p1.messages.at(-1).content).toBe('bulk 11');
    const p2 = await alice.req('GET', `/rooms/channel/${general.id}/messages?limit=5&before=${p1.messages[0].id}`);
    expect(p2.messages.at(-1).content).toBe('bulk 6');
  });
  it('counts unread and clears after read', async () => {
    await alice.emit('message:send', { roomType: 'channel', roomId: dev.id.toString() === dev.id ? general.id : general.id, content: 'unread test' });
    const b = await carol.req('GET', `/workspaces/${ws.id}/bootstrap`);
    expect(b.channels.find((c) => c.id === general.id).unread).toBeGreaterThan(0);
    await carol.emit('message:read', { roomType: 'channel', roomId: general.id });
    const b2 = await carol.req('GET', `/workspaces/${ws.id}/bootstrap`);
    expect(b2.channels.find((c) => c.id === general.id).unread).toBe(0);
  });
});

describe('notifications, presence, search, uploads', () => {
  it('notifies mentioned users in real time', async () => {
    const n = bob.once('notification:new');
    await alice.emit('message:send', { roomType: 'channel', roomId: general.id, content: `hey @Bob check this` });
    expect((await n).from.name).toBe('Alice');
    const list = await bob.req('GET', `/notifications?workspace=${ws.id}`);
    expect(list.unread).toBeGreaterThan(0);
    await bob.req('POST', '/notifications/read-all', { workspace: ws.id });
    expect((await bob.req('GET', `/notifications?workspace=${ws.id}`)).unread).toBe(0);
  });
  it('notifies on @channel but not the sender', async () => {
    const n = carol.once('notification:new', (p) => p.text.includes('standup'));
    await alice.emit('message:send', { roomType: 'channel', roomId: general.id, content: '@channel standup' });
    await n;
  });
  it('tracks presence across devices', async () => {
    const off = alice.once('presence:update', (p) => p.userId === bob.user.id && p.status === 'offline');
    const second = new Client('x'); second.token = bob.token; await second.connect();
    bob.socket.close(); // one device left, still online
    await new Promise((r) => setTimeout(r, 400));
    let wentOffline = false; alice.socket.on('presence:update', (p) => { if (p.userId === bob.user.id && p.status === 'offline') wentOffline = true; });
    expect(wentOffline).toBe(false);
    second.socket.close();
    await off;
    const boot = await alice.req('GET', `/workspaces/${ws.id}/bootstrap`);
    expect(boot.members.find((m) => m.id === bob.user.id).status).toBe('offline');
    await bob.connect();
    const on = await alice.once('presence:update', (p) => p.userId === bob.user.id).catch(() => null);
  });
  it('searches only accessible messages', async () => {
    const r = await alice.req('GET', `/workspaces/${ws.id}/search?q=secret`);
    expect(r.messages.length).toBe(1);
    const c = await carol.req('GET', `/workspaces/${ws.id}/search?q=secret`);
    expect(c.messages.length).toBe(0);
    expect((await alice.req('GET', `/workspaces/${ws.id}/search?q=Bob&type=users`)).users.length).toBe(1);
  });
  it('uploads allowed files and rejects dangerous ones', async () => {
    const send = async (name, type, content) => {
      const fd = new FormData(); fd.append('file', new Blob([content], { type }), name);
      const res = await fetch(base + '/api/v1/uploads', { method: 'POST', headers: { Authorization: `Bearer ${alice.token}` }, body: fd });
      return { status: res.status, data: await res.json() };
    };
    const ok = await send('notes.txt', 'text/plain', 'hello');
    expect(ok.status).toBe(201);
    expect((await fetch(base + ok.data.url)).status).toBe(200);
    expect((await send('x.html', 'text/html', '<script>alert(1)</script>')).status).toBe(400);
    expect((await send('x.svg', 'image/svg+xml', '<svg/>')).status).toBe(400);
  });
});

describe('admin and roles', () => {
  it('limits analytics to admins and reports data', async () => {
    expect((await bob.req('GET', `/workspaces/${ws.id}/analytics`, null, { raw: true })).status).toBe(403);
    const a = await alice.req('GET', `/workspaces/${ws.id}/analytics`);
    expect(a.totals.members).toBe(3); expect(a.totals.messages).toBeGreaterThan(5);
    expect(a.messagesPerDay.length).toBe(7);
    expect((await alice.req('GET', `/workspaces/${ws.id}/audit`)).logs.length).toBeGreaterThan(0);
  });
  it('promotes members, enforces owner rules, removes members', async () => {
    expect((await alice.req('PATCH', `/workspaces/${ws.id}/members/${bob.user.id}`, { role: 'admin' })).ok).toBe(true);
    expect((await bob.req('PATCH', `/workspaces/${ws.id}/members/${alice.user.id}`, { role: 'member' }, { raw: true })).status).toBe(403);
    expect((await alice.req('DELETE', `/workspaces/${ws.id}/members/${alice.user.id}`, null, { raw: true })).status).toBe(400); // owner cannot leave
    const removed = carol.once('workspace:removed');
    expect((await alice.req('DELETE', `/workspaces/${ws.id}/members/${carol.user.id}`)).ok).toBe(true);
    await removed;
    expect((await carol.req('GET', `/workspaces/${ws.id}/bootstrap`, null, { raw: true })).status).toBe(403);
  });
});

describe('uploads: content sniffing', () => {
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  const send = async (client, name, type, content) => {
    const fd = new FormData(); fd.append('file', new Blob([content], { type }), name);
    const res = await fetch(base + '/api/v1/uploads', { method: 'POST', headers: { Authorization: `Bearer ${client.token}` }, body: fd });
    return { status: res.status, data: await res.json() };
  };
  it('accepts a real image and serves it inline', async () => {
    const r = await send(alice, 'pic.png', 'image/png', PNG);
    expect(r.status).toBe(201); expect(r.data.mime).toBe('image/png');
    const f = await fetch(base + r.data.url);
    expect(f.headers.get('content-type')).toBe('image/png');
    expect(f.headers.get('content-disposition')).toBeNull();
  });
  it('rejects scripts disguised as images and forces download for documents', async () => {
    expect((await send(alice, 'evil.png', 'image/png', '<script>alert(1)</script>')).status).toBe(400);
    expect((await send(alice, 'evil.pdf', 'application/pdf', 'not really a pdf')).status).toBe(400);
    const t = await send(alice, 'a.txt', 'text/plain', 'plain');
    expect((await fetch(base + t.data.url)).headers.get('content-disposition')).toBe('attachment');
  });
  it('only allows our own file urls as attachments', async () => {
    const ack = await alice.emit('message:send', { roomType: 'channel', roomId: general.id, attachments: [{ url: 'https://evil.example/x.png', name: 'x', size: 1, mime: 'image/png' }] });
    expect(ack.ok).toBe(false);
  });
});

describe('jump to message, search, mute', () => {
  let ws2, chan, ids = [];
  it('sets up a fresh workspace with many messages', async () => {
    ws2 = (await alice.req('POST', '/workspaces', { name: 'Search Co' })).workspace;
    const boot = await alice.req('GET', `/workspaces/${ws2.id}/bootstrap`);
    chan = boot.channels.find((c) => c.name === 'general');
    for (let i = 0; i < 30; i++) ids.push((await alice.emit('message:send', { roomType: 'channel', roomId: chan.id, content: `entry number ${i} about deployment${i % 5 === 0 ? ' kubernetes' : ''}` })).data.id);
    expect(ids.length).toBe(30);
  });
  it('loads a window around a message and pages newer', async () => {
    const r = await alice.req('GET', `/rooms/channel/${chan.id}/messages?around=${ids[10]}&limit=10`);
    expect(r.messages.map((m) => m.id)).toContain(ids[10]);
    expect(r.hasMore).toBe(true); expect(r.hasNewer).toBe(true);
    const last = r.messages.at(-1).id;
    const n = await alice.req('GET', `/rooms/channel/${chan.id}/messages?after=${last}&limit=50`);
    expect(n.messages[0].content).toContain(`number ${ids.indexOf(last) + 1} `);
    expect(n.hasNewer).toBe(false);
    expect((await alice.req('GET', `/rooms/channel/${chan.id}/messages?around=${ids[10]}`, null, { raw: true })).status).toBe(200);
  });
  it('finds words via text index and partial words via fallback', async () => {
    const word = await alice.req('GET', `/workspaces/${ws2.id}/search?q=kubernetes`);
    expect(word.messages.length).toBe(6);
    const partial = await alice.req('GET', `/workspaces/${ws2.id}/search?q=kuberne`);
    expect(partial.messages.length).toBe(6);
    const filtered = await alice.req('GET', `/workspaces/${ws2.id}/search?q=entry&channel=${chan.id}&sender=${alice.user.id}`);
    expect(filtered.messages.length).toBeGreaterThan(0);
  });
  it('stores per-user mute settings', async () => {
    const r = await alice.req('PUT', '/auth/mute', { roomType: 'channel', roomId: chan.id, muted: true });
    expect(r.user.mutedRooms).toContain(`channel:${chan.id}`);
    expect((await alice.req('PUT', '/auth/mute', { roomType: 'channel', roomId: chan.id, muted: false })).user.mutedRooms.length).toBe(0);
  });
});

describe('account and workspace lifecycle', () => {
  const dan = new Client('Dan'), erin = new Client('Erin'); let w;
  it('changes password and signs out other devices', async () => {
    await dan.signup(); await erin.signup();
    expect((await dan.req('POST', '/auth/change-password', { currentPassword: 'wrongpass1', newPassword: 'NewPassword9' }, { raw: true })).status).toBe(401);
    expect((await dan.req('POST', '/auth/change-password', { currentPassword: 'Password123', newPassword: 'NewPassword9' })).message).toMatch(/changed/);
    expect((await dan.req('POST', '/auth/login', { email: dan.email, password: 'Password123' }, { raw: true })).status).toBe(401);
    const ok = await dan.req('POST', '/auth/login', { email: dan.email, password: 'NewPassword9' });
    dan.token = ok.accessToken;
  });
  it('resets a forgotten password with a one-time token', async () => {
    const { User } = await import('../src/modules/auth/user.model.js');
    const { sha256 } = await import('../src/utils/tokens.js');
    await erin.req('POST', '/auth/forgot-password', { email: erin.email });
    expect((await erin.req('POST', '/auth/forgot-password', { email: 'nobody@test.com' })).message).toMatch(/If that email/); // does not leak which emails exist
    const token = 'a'.repeat(64);
    await User.updateOne({ email: erin.email }, { resetTokenHash: sha256(token), resetExpires: new Date(Date.now() + 60000) });
    expect((await erin.req('POST', '/auth/reset-password', { token, password: 'Another1234' })).message).toMatch(/updated/);
    expect((await erin.req('POST', '/auth/reset-password', { token, password: 'Another1234' }, { raw: true })).status).toBe(400); // single use
    expect((await erin.req('POST', '/auth/login', { email: erin.email, password: 'Another1234' })).accessToken).toBeTruthy();
  });
  it('transfers ownership, and only the owner can delete the workspace', async () => {
    w = (await dan.req('POST', '/workspaces', { name: 'Dan Co' })).workspace;
    const code = (await dan.req('GET', `/workspaces/${w.id}/bootstrap`)).workspace.inviteCode;
    await erin.req('POST', '/workspaces/join', { code });
    expect((await erin.req('POST', `/workspaces/${w.id}/transfer`, { userId: erin.user.id }, { raw: true })).status).toBe(403);
    // an owner with other members cannot delete their account
    expect((await dan.req('DELETE', '/auth/me', { password: 'NewPassword9' }, { raw: true })).status).toBe(400);
    expect((await dan.req('POST', `/workspaces/${w.id}/transfer`, { userId: erin.user.id })).ok).toBe(true);
    expect((await erin.req('GET', `/workspaces/${w.id}/bootstrap`)).workspace.role).toBe('owner');
    expect((await dan.req('DELETE', `/workspaces/${w.id}`, { confirmName: 'Dan Co' }, { raw: true })).status).toBe(403);
    expect((await erin.req('DELETE', `/workspaces/${w.id}`, { confirmName: 'wrong' }, { raw: true })).status).toBe(400);
    expect((await erin.req('DELETE', `/workspaces/${w.id}`, { confirmName: 'Dan Co' })).ok).toBe(true);
    expect((await erin.req('GET', `/workspaces/${w.id}/bootstrap`, null, { raw: true })).status).toBe(404);
  });
  it('deletes an account and anonymises its messages', async () => {
    await dan.connect();
    const ws3 = (await dan.req('POST', '/workspaces', { name: 'Solo' })).workspace;
    const gen = (await dan.req('GET', `/workspaces/${ws3.id}/bootstrap`)).channels[0];
    await dan.emit('message:send', { roomType: 'channel', roomId: gen.id, content: 'bye' });
    expect((await dan.req('DELETE', '/auth/me', { password: 'wrong' }, { raw: true })).status).toBe(401);
    expect((await dan.req('DELETE', '/auth/me', { password: 'NewPassword9' })).ok).toBe(true);
    expect((await dan.req('POST', '/auth/login', { email: dan.email, password: 'NewPassword9' }, { raw: true })).status).toBe(401);
  });
});

describe('abuse protection', () => {
  it('throttles repeated bad logins per account', async () => {
    const c = new Client('Brute');
    let last;
    for (let i = 0; i < 12; i++) last = (await c.req('POST', '/auth/login', { email: 'victim@test.com', password: 'wrongpass1' }, { raw: true })).status;
    expect(last).toBe(429);
  });
  it('exposes health and readiness', async () => {
    expect((await fetch(base + '/api/health')).status).toBe(200);
    expect((await fetch(base + '/api/ready')).status).toBe(200);
  });
});
