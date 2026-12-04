import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middlewares/auth.js';
import { Channel } from './channel.model.js';
import { Message } from '../messages/message.model.js';
import { Workspace } from '../workspaces/workspace.model.js';
import { loadWorkspace, isAdminRole } from '../workspaces/access.js';
import { audit } from '../../utils/audit.js';
import { badRequest, conflict, forbidden, notFound } from '../../utils/errors.js';

const router = Router();
router.use(requireAuth);

const slug = (s) => s.toLowerCase().trim().replace(/[^a-z0-9\s_-]/g, '').replace(/\s+/g, '-').slice(0, 40);
const same = (a, b) => String(a) === String(b);
const changed = (io, ws) => io.to(`workspace:${ws}`).emit('workspace:changed', { workspaceId: String(ws) });

async function loadChannel(id, userId) {
  const channel = await Channel.findById(id);
  if (!channel) throw notFound('Channel not found');
  const { role } = await loadWorkspace(channel.workspace, userId);
  const isMember = channel.members.some((m) => same(m.user, userId));
  if (channel.isPrivate && !isMember) throw notFound('Channel not found');
  return { channel, role, isMember };
}

router.post('/workspaces/:wid/channels', async (req, res) => {
  const io = req.app.get('io');
  const { ws } = await loadWorkspace(req.params.wid, req.userId);
  const body = z
    .object({
      name: z.string().trim().min(1, 'Give the channel a name').max(40),
      topic: z.string().trim().max(120).optional(),
      description: z.string().trim().max(500).optional(),
      isPrivate: z.boolean().optional(),
      members: z.array(z.string()).max(200).optional(),
    })
    .parse(req.body);
  const name = slug(body.name);
  if (!name) throw badRequest('Use letters, numbers, dashes or underscores in the channel name');
  if (await Channel.exists({ workspace: ws._id, name })) throw conflict(`#${name} already exists`);
  const wsMemberIds = ws.members.map((m) => String(m.user));
  const ids = new Set([String(req.userId), ...(body.members || []).filter((id) => wsMemberIds.includes(id))]);
  const channel = await Channel.create({
    workspace: ws._id,
    name,
    topic: body.topic,
    description: body.description,
    isPrivate: !!body.isPrivate,
    createdBy: req.userId,
    members: [...ids].map((user) => ({ user })),
  });
  for (const id of ids) io.in(`user:${id}`).socketsJoin(`channel:${channel._id}`);
  audit(ws._id, req.userId, 'channel.created', `#${name}${channel.isPrivate ? ' (private)' : ''}`);
  if (channel.isPrivate) for (const id of ids) io.to(`user:${id}`).emit('workspace:changed', { workspaceId: String(ws._id) });
  else changed(io, ws._id);
  res.status(201).json({ channel: { id: channel._id, name: channel.name } });
});

router.post('/channels/:id/join', async (req, res) => {
  const io = req.app.get('io');
  const { channel, isMember } = await loadChannel(req.params.id, req.userId);
  if (channel.isPrivate) throw forbidden('This channel is private. Ask a member to add you.');
  if (!isMember) {
    channel.members.push({ user: req.userId });
    await channel.save();
    io.in(`user:${req.userId}`).socketsJoin(`channel:${channel._id}`);
    changed(io, channel.workspace);
  }
  res.json({ ok: true });
});

router.post('/channels/:id/leave', async (req, res) => {
  const io = req.app.get('io');
  const { channel, isMember } = await loadChannel(req.params.id, req.userId);
  if (channel.name === 'general' && channel.isDefault) throw badRequest('Everyone stays in #general');
  if (isMember) {
    channel.members = channel.members.filter((m) => !same(m.user, req.userId));
    await channel.save();
    io.in(`user:${req.userId}`).socketsLeave(`channel:${channel._id}`);
    changed(io, channel.workspace);
  }
  res.json({ ok: true });
});

router.patch('/channels/:id', async (req, res) => {
  const { channel, role, isMember } = await loadChannel(req.params.id, req.userId);
  if (!isMember && !isAdminRole(role)) throw forbidden();
  const body = z.object({ topic: z.string().trim().max(120).optional(), description: z.string().trim().max(500).optional() }).parse(req.body);
  Object.assign(channel, body);
  await channel.save();
  changed(req.app.get('io'), channel.workspace);
  res.json({ ok: true });
});

router.post('/channels/:id/members', async (req, res) => {
  const io = req.app.get('io');
  const { channel, isMember } = await loadChannel(req.params.id, req.userId);
  if (!isMember) throw forbidden('Join the channel first');
  const { userIds } = z.object({ userIds: z.array(z.string()).min(1).max(100) }).parse(req.body);
  const ws = await Workspace.findById(channel.workspace).select('members');
  const valid = userIds.filter((id) => ws.members.some((m) => same(m.user, id)) && !channel.members.some((m) => same(m.user, id)));
  for (const id of valid) {
    channel.members.push({ user: id });
    io.in(`user:${id}`).socketsJoin(`channel:${channel._id}`);
    io.to(`user:${id}`).emit('workspace:changed', { workspaceId: String(channel.workspace) });
  }
  await channel.save();
  changed(io, channel.workspace);
  res.json({ added: valid.length });
});

router.delete('/channels/:id/members/:userId', async (req, res) => {
  const io = req.app.get('io');
  const { channel, role } = await loadChannel(req.params.id, req.userId);
  if (!isAdminRole(role) && !same(req.params.userId, req.userId)) throw forbidden('Only admins can remove other people');
  channel.members = channel.members.filter((m) => !same(m.user, req.params.userId));
  await channel.save();
  io.in(`user:${req.params.userId}`).socketsLeave(`channel:${channel._id}`);
  io.to(`user:${req.params.userId}`).emit('workspace:changed', { workspaceId: String(channel.workspace) });
  changed(io, channel.workspace);
  res.json({ ok: true });
});

router.delete('/channels/:id', async (req, res) => {
  const io = req.app.get('io');
  const { channel, role } = await loadChannel(req.params.id, req.userId);
  if (channel.isDefault) throw badRequest('Default channels cannot be deleted');
  if (!isAdminRole(role) && !same(channel.createdBy, req.userId)) throw forbidden('Only admins or the creator can delete a channel');
  await Message.deleteMany({ channel: channel._id });
  await channel.deleteOne();
  audit(channel.workspace, req.userId, 'channel.deleted', `#${channel.name}`);
  io.to(`workspace:${channel.workspace}`).emit('channel:deleted', { channelId: String(channel._id), workspaceId: String(channel.workspace) });
  io.in(`channel:${channel._id}`).socketsLeave(`channel:${channel._id}`);
  res.json({ ok: true });
});

export default router;
