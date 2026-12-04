import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middlewares/auth.js';
import { Workspace } from './workspace.model.js';
import { loadWorkspace, requireAdmin, isAdminRole } from './access.js';
import { Channel } from '../channels/channel.model.js';
import { Conversation } from '../conversations/conversation.model.js';
import { Message } from '../messages/message.model.js';
import { User } from '../auth/user.model.js';
import { AuditLog, audit } from '../../utils/audit.js';
import { badRequest, forbidden, notFound } from '../../utils/errors.js';
import { randomToken } from '../../utils/tokens.js';
import { enqueueEmail } from '../../jobs/queues.js';
import { env } from '../../config/env.js';
import { presence } from '../../utils/presence.js';
import { Notification } from '../notifications/notification.model.js';
import { unreadCounts } from '../messages/unread.js';

const router = Router();
router.use(requireAuth);

const summary = (ws, userId) => ({
  id: ws._id,
  name: ws.name,
  description: ws.description,
  memberCount: ws.members.length,
  role: ws.members.find((m) => String(m.user) === String(userId))?.role,
});

/** Puts every live socket of a user into / out of rooms so changes apply instantly. */
const joinRooms = (io, userId, rooms) => io.in(`user:${userId}`).socketsJoin(rooms);
const leaveRooms = (io, userId, rooms) => io.in(`user:${userId}`).socketsLeave(rooms);

async function addMemberToWorkspace(io, ws, userId) {
  ws.members.push({ user: userId, role: 'member' });
  await ws.save();
  const defaults = await Channel.find({ workspace: ws._id, isDefault: true }).select('_id');
  await Channel.updateMany({ workspace: ws._id, isDefault: true, 'members.user': { $ne: userId } }, { $push: { members: { user: userId } } });
  joinRooms(io, userId, [`workspace:${ws._id}`, ...defaults.map((c) => `channel:${c._id}`)]);
  io.to(`workspace:${ws._id}`).emit('workspace:changed', { workspaceId: String(ws._id) });
}

router.post('/workspaces', async (req, res) => {
  const body = z.object({ name: z.string().trim().min(2, 'Name needs at least 2 characters').max(60), description: z.string().trim().max(300).optional() }).parse(req.body);
  const ws = await Workspace.create({ ...body, owner: req.userId, members: [{ user: req.userId, role: 'owner' }] });
  await Channel.insertMany([
    { workspace: ws._id, name: 'general', topic: 'Company-wide announcements and chat', isDefault: true, createdBy: req.userId, members: [{ user: req.userId }] },
    { workspace: ws._id, name: 'random', topic: 'Anything that does not fit elsewhere', isDefault: true, createdBy: req.userId, members: [{ user: req.userId }] },
  ]);
  const channels = await Channel.find({ workspace: ws._id }).select('_id');
  joinRooms(req.app.get('io'), req.userId, [`workspace:${ws._id}`, ...channels.map((c) => `channel:${c._id}`)]);
  audit(ws._id, req.userId, 'workspace.created', ws.name);
  res.status(201).json({ workspace: summary(ws, req.userId) });
});

router.get('/workspaces', async (req, res) => {
  const list = await Workspace.find({ 'members.user': req.userId }).sort('name');
  res.json({ workspaces: list.map((w) => summary(w, req.userId)) });
});

router.post('/workspaces/join', async (req, res) => {
  const { code } = z.object({ code: z.string().trim().min(4) }).parse(req.body);
  const ws = await Workspace.findOne({ inviteCode: code });
  if (!ws) throw notFound('That invite code is not valid');
  if (!ws.members.some((m) => String(m.user) === String(req.userId))) {
    await addMemberToWorkspace(req.app.get('io'), ws, req.userId);
    const u = await User.findById(req.userId).select('name');
    audit(ws._id, req.userId, 'member.joined', u?.name);
  }
  res.json({ workspace: summary(ws, req.userId) });
});

/** One call that gives the client everything it needs to render the app shell. */
router.get('/workspaces/:id/bootstrap', async (req, res) => {
  const { ws, role } = await loadWorkspace(req.params.id, req.userId);
  await ws.populate('members.user', 'name email avatar avatarColor status statusText lastSeen');
  const online = await presence.online(ws.members.map((m) => String(m.user?._id)).filter(Boolean));

  const members = ws.members
    .filter((m) => m.user)
    .map((m) => ({
      id: m.user._id,
      name: m.user.name,
      email: m.user.email,
      avatar: m.user.avatar || null,
      avatarColor: m.user.avatarColor,
      statusText: m.user.statusText || '',
      role: m.role,
      status: online.has(String(m.user._id)) ? m.user.status : 'offline',
      lastSeen: m.user.lastSeen || null,
    }));

  const [channelDocs, convoDocs] = await Promise.all([
    Channel.find({ workspace: ws._id, $or: [{ isPrivate: false }, { 'members.user': req.userId }] }).sort('name').lean(),
    Conversation.find({ workspace: ws._id, 'participants.user': req.userId }).sort('-lastMessageAt').limit(200).lean(),
  ]);
  const me = String(req.userId);
  const myChannelReads = channelDocs.map((c) => ({ c, mine: c.members.find((m) => String(m.user) === me) })).filter((x) => x.mine);
  const [chUnread, cvUnread] = await Promise.all([
    unreadCounts('channel', me, myChannelReads.map((x) => ({ id: x.c._id, lastRead: x.mine.lastRead }))),
    unreadCounts('conversation', me, convoDocs.map((c) => ({ id: c._id, lastRead: c.participants.find((p) => String(p.user) === me).lastRead }))),
  ]);
  const channels = channelDocs.map((c) => {
    const joined = c.members.some((m) => String(m.user) === me);
    return { id: c._id, name: c.name, topic: c.topic, description: c.description, isPrivate: c.isPrivate, isDefault: c.isDefault, createdBy: c.createdBy, members: c.members.map((m) => m.user), joined, unread: joined ? chUnread[String(c._id)] || 0 : 0 };
  });
  const conversations = convoDocs.map((c) => ({ id: c._id, isGroup: c.isGroup, name: c.name, participants: c.participants.map((p) => ({ user: p.user, lastRead: p.lastRead })), lastMessageAt: c.lastMessageAt, lastPreview: c.lastPreview, unread: cvUnread[String(c._id)] || 0 }));

  res.json({
    workspace: { id: ws._id, name: ws.name, description: ws.description, inviteCode: isAdminRole(role) ? ws.inviteCode : null, role },
    members,
    channels,
    conversations,
  });
});

router.patch('/workspaces/:id', async (req, res) => {
  const { ws } = await requireAdmin(req.params.id, req.userId);
  const body = z.object({ name: z.string().trim().min(2).max(60).optional(), description: z.string().trim().max(300).optional() }).parse(req.body);
  Object.assign(ws, body);
  await ws.save();
  audit(ws._id, req.userId, 'workspace.updated', ws.name);
  req.app.get('io').to(`workspace:${ws._id}`).emit('workspace:changed', { workspaceId: String(ws._id) });
  res.json({ workspace: summary(ws, req.userId) });
});

router.post('/workspaces/:id/invite', async (req, res) => {
  const { ws } = await requireAdmin(req.params.id, req.userId);
  const { email } = z.object({ email: z.string().trim().email('Enter a valid email') }).parse(req.body);
  const inviter = await User.findById(req.userId).select('name');
  const link = `${env.clientUrl}/join/${ws.inviteCode}`;
  await enqueueEmail({ to: email, subject: `${inviter.name} invited you to ${ws.name} on ConnectSphere`, text: `${inviter.name} invited you to join ${ws.name}.\n\nJoin here: ${link}\n` });
  audit(ws._id, req.userId, 'member.invited', email);
  res.json({ link });
});

router.post('/workspaces/:id/invite-code/regenerate', async (req, res) => {
  const { ws } = await requireAdmin(req.params.id, req.userId);
  ws.inviteCode = randomToken(6);
  await ws.save();
  audit(ws._id, req.userId, 'invite.regenerated');
  res.json({ inviteCode: ws.inviteCode });
});

router.patch('/workspaces/:id/members/:userId', async (req, res) => {
  const { ws, role: myRole } = await requireAdmin(req.params.id, req.userId);
  const { role } = z.object({ role: z.enum(['admin', 'member']) }).parse(req.body);
  const target = ws.members.find((m) => String(m.user) === req.params.userId);
  if (!target) throw notFound('Member not found');
  if (target.role === 'owner') throw forbidden('The owner role cannot be changed');
  if (target.role === 'admin' && myRole !== 'owner') throw forbidden('Only the owner can change an admin');
  target.role = role;
  await ws.save();
  audit(ws._id, req.userId, 'member.role', `${req.params.userId} -> ${role}`);
  req.app.get('io').to(`workspace:${ws._id}`).emit('workspace:changed', { workspaceId: String(ws._id) });
  res.json({ ok: true });
});

router.delete('/workspaces/:id/members/:userId', async (req, res) => {
  const io = req.app.get('io');
  const { ws, role: myRole } = await loadWorkspace(req.params.id, req.userId);
  const self = req.params.userId === String(req.userId);
  const target = ws.members.find((m) => String(m.user) === req.params.userId);
  if (!target) throw notFound('Member not found');
  if (target.role === 'owner') throw badRequest('The owner cannot leave. Transfer ownership first.');
  if (!self) {
    if (!isAdminRole(myRole)) throw forbidden();
    if (target.role === 'admin' && myRole !== 'owner') throw forbidden('Only the owner can remove an admin');
  }
  ws.members = ws.members.filter((m) => String(m.user) !== req.params.userId);
  await ws.save();
  const channels = await Channel.find({ workspace: ws._id, 'members.user': req.params.userId }).select('_id');
  await Channel.updateMany({ workspace: ws._id }, { $pull: { members: { user: req.params.userId } } });
  const convos = await Conversation.find({ workspace: ws._id, 'participants.user': req.params.userId }).select('_id');
  leaveRooms(io, req.params.userId, [`workspace:${ws._id}`, ...channels.map((c) => `channel:${c._id}`), ...convos.map((c) => `conversation:${c._id}`)]);
  io.to(`user:${req.params.userId}`).emit('workspace:removed', { workspaceId: String(ws._id) });
  io.to(`workspace:${ws._id}`).emit('workspace:changed', { workspaceId: String(ws._id) });
  audit(ws._id, req.userId, self ? 'member.left' : 'member.removed', req.params.userId);
  res.json({ ok: true });
});

// ---------- Admin dashboard ----------
router.get('/workspaces/:id/analytics', async (req, res) => {
  const { ws } = await requireAdmin(req.params.id, req.userId);
  const since = new Date(Date.now() - 6 * 86400000);
  since.setHours(0, 0, 0, 0);
  const day = new Date(Date.now() - 86400000);

  const [totalMessages, channelCount, perDay, topChannelsRaw, topUsersRaw, active24h, online] = await Promise.all([
    Message.countDocuments({ workspace: ws._id }),
    Channel.countDocuments({ workspace: ws._id }),
    Message.aggregate([{ $match: { workspace: ws._id, createdAt: { $gte: since } } }, { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }, count: { $sum: 1 } } }]),
    Message.aggregate([{ $match: { workspace: ws._id, channel: { $ne: null } } }, { $group: { _id: '$channel', count: { $sum: 1 } } }, { $sort: { count: -1 } }, { $limit: 5 }]),
    Message.aggregate([{ $match: { workspace: ws._id } }, { $group: { _id: '$sender', count: { $sum: 1 } } }, { $sort: { count: -1 } }, { $limit: 5 }]),
    Message.distinct('sender', { workspace: ws._id, createdAt: { $gte: day } }),
    presence.online(ws.members.map((m) => String(m.user))),
  ]);

  const counts = Object.fromEntries(perDay.map((d) => [d._id, d.count]));
  const messagesPerDay = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000);
    const key = d.toISOString().slice(0, 10);
    messagesPerDay.push({ date: key, count: counts[key] || 0 });
  }
  const channelNames = await Channel.find({ _id: { $in: topChannelsRaw.map((c) => c._id) } }).select('name');
  const userNames = await User.find({ _id: { $in: topUsersRaw.map((u) => u._id) } }).select('name');
  res.json({
    totals: { members: ws.members.length, channels: channelCount, messages: totalMessages, activeToday: active24h.length, onlineNow: online.size },
    messagesPerDay,
    topChannels: topChannelsRaw.map((c) => ({ name: channelNames.find((n) => String(n._id) === String(c._id))?.name || 'deleted', count: c.count })),
    topUsers: topUsersRaw.map((u) => ({ name: userNames.find((n) => String(n._id) === String(u._id))?.name || 'Unknown', count: u.count })),
  });
});

router.get('/workspaces/:id/audit', async (req, res) => {
  await requireAdmin(req.params.id, req.userId);
  const logs = await AuditLog.find({ workspace: req.params.id }).sort('-createdAt').limit(50).populate('actor', 'name').lean();
  res.json({ logs: logs.map((l) => ({ id: l._id, actor: l.actor?.name || 'System', action: l.action, detail: l.detail, createdAt: l.createdAt })) });
});

router.post('/workspaces/:id/transfer', async (req, res) => {
  const { ws, role } = await loadWorkspace(req.params.id, req.userId);
  if (role !== 'owner') throw forbidden('Only the owner can transfer ownership');
  const { userId } = z.object({ userId: z.string() }).parse(req.body);
  const target = ws.members.find((m) => String(m.user) === userId);
  if (!target || userId === String(req.userId)) throw badRequest('Choose another member of this workspace');
  ws.members.find((m) => String(m.user) === String(req.userId)).role = 'admin';
  target.role = 'owner';
  ws.owner = userId;
  await ws.save();
  audit(ws._id, req.userId, 'ownership.transferred', userId);
  req.app.get('io').to(`workspace:${ws._id}`).emit('workspace:changed', { workspaceId: String(ws._id) });
  res.json({ ok: true });
});

router.delete('/workspaces/:id', async (req, res) => {
  const io = req.app.get('io');
  const { ws, role } = await loadWorkspace(req.params.id, req.userId);
  if (role !== 'owner') throw forbidden('Only the owner can delete a workspace');
  const { confirmName } = z.object({ confirmName: z.string() }).parse(req.body);
  if (confirmName.trim() !== ws.name) throw badRequest('Type the workspace name exactly to confirm');
  const [channels, convos] = await Promise.all([Channel.find({ workspace: ws._id }).select('_id'), Conversation.find({ workspace: ws._id }).select('_id')]);
  io.to(`workspace:${ws._id}`).emit('workspace:removed', { workspaceId: String(ws._id) });
  io.in(`workspace:${ws._id}`).socketsLeave([`workspace:${ws._id}`, ...channels.map((c) => `channel:${c._id}`), ...convos.map((c) => `conversation:${c._id}`)]);
  await Promise.all([Message.deleteMany({ workspace: ws._id }), Channel.deleteMany({ workspace: ws._id }), Conversation.deleteMany({ workspace: ws._id }), Notification.deleteMany({ workspace: ws._id }), AuditLog.deleteMany({ workspace: ws._id })]);
  await ws.deleteOne();
  res.json({ ok: true });
});

export default router;
