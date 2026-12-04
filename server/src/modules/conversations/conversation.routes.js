import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middlewares/auth.js';
import { Conversation } from './conversation.model.js';
import { loadWorkspace } from '../workspaces/access.js';
import { badRequest } from '../../utils/errors.js';

const router = Router();
router.use(requireAuth);

/** Opens a 1:1 chat (re-using the existing one) or creates a group conversation. */
router.post('/workspaces/:wid/conversations', async (req, res) => {
  const io = req.app.get('io');
  const { ws } = await loadWorkspace(req.params.wid, req.userId);
  const body = z.object({ userIds: z.array(z.string()).min(1, 'Pick at least one person').max(8), name: z.string().trim().max(60).optional() }).parse(req.body);
  const wsIds = ws.members.map((m) => String(m.user));
  const others = [...new Set(body.userIds.filter((id) => id !== String(req.userId)))];
  if (!others.length) throw badRequest('Pick at least one other person');
  if (!others.every((id) => wsIds.includes(id))) throw badRequest('Everyone must be in this workspace');
  const ids = [String(req.userId), ...others];

  if (ids.length === 2) {
    const existing = await Conversation.findOne({ workspace: ws._id, isGroup: false, 'participants.user': { $all: ids }, participants: { $size: 2 } });
    if (existing) return res.json({ conversation: { id: existing._id } });
  }
  const convo = await Conversation.create({ workspace: ws._id, isGroup: ids.length > 2, name: body.name || '', participants: ids.map((user) => ({ user })) });
  for (const id of ids) {
    io.in(`user:${id}`).socketsJoin(`conversation:${convo._id}`);
    io.to(`user:${id}`).emit('workspace:changed', { workspaceId: String(ws._id) });
  }
  res.status(201).json({ conversation: { id: convo._id } });
});

export default router;
