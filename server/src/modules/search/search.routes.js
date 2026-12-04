import { Router } from 'express';
import { requireAuth } from '../../middlewares/auth.js';
import { loadWorkspace } from '../workspaces/access.js';
import { Channel } from '../channels/channel.model.js';
import { Conversation } from '../conversations/conversation.model.js';
import { Message } from '../messages/message.model.js';
import { User } from '../auth/user.model.js';
import { toDto } from '../messages/message.service.js';
import { escapeRe } from '../../utils/mentions.js';

const router = Router();
router.use(requireAuth);

/** Searches only rooms the user can see: channels they joined plus their own conversations. */
router.get('/workspaces/:wid/search', async (req, res) => {
  const { ws } = await loadWorkspace(req.params.wid, req.userId);
  const q = String(req.query.q || '').trim().slice(0, 100);
  const type = String(req.query.type || 'all');
  const out = { messages: [], users: [], channels: [] };
  const re = q ? new RegExp(escapeRe(q), 'i') : null;

  if ((type === 'all' || type === 'users') && re) {
    const users = await User.find({ _id: { $in: ws.members.map((m) => m.user) }, $or: [{ name: re }, { email: re }] }).limit(10).select('name email avatar avatarColor');
    out.users = users.map((u) => ({ id: u._id, name: u.name, email: u.email, avatar: u.avatar || null, avatarColor: u.avatarColor }));
  }

  if ((type === 'all' || type === 'channels') && re) {
    const chans = await Channel.find({ workspace: ws._id, name: re, $or: [{ isPrivate: false }, { 'members.user': req.userId }] }).limit(10).select('name topic isPrivate');
    out.channels = chans.map((c) => ({ id: c._id, name: c.name, topic: c.topic, isPrivate: c.isPrivate }));
  }

  if (type === 'all' || type === 'messages') {
    const [chans, convos] = await Promise.all([
      Channel.find({ workspace: ws._id, 'members.user': req.userId }).select('name'),
      Conversation.find({ workspace: ws._id, 'participants.user': req.userId }).select('_id'),
    ]);
    const filter = { workspace: ws._id, deletedAt: null, $and: [] };
    const channelId = req.query.channel ? String(req.query.channel) : null;
    if (channelId) filter.$and.push({ channel: { $in: chans.filter((c) => String(c._id) === channelId).map((c) => c._id) } });
    else filter.$and.push({ $or: [{ channel: { $in: chans.map((c) => c._id) } }, { conversation: { $in: convos.map((c) => c._id) } }] });
    if (req.query.sender) filter.sender = String(req.query.sender);
    if (req.query.hasFile === 'true') filter['attachments.0'] = { $exists: true };
    const range = {};
    if (req.query.from) range.$gte = new Date(String(req.query.from));
    if (req.query.to) range.$lte = new Date(new Date(String(req.query.to)).getTime() + 86400000 - 1);
    if (Object.keys(range).length) filter.createdAt = range;

    const textOnly = !q;
    const hasOther = req.query.sender || req.query.hasFile === 'true' || req.query.from || req.query.to || channelId;
    if (q || hasOther) {
      const run = (f, sort, extra = {}) => Message.find(f, extra.projection).sort(sort).limit(30).maxTimeMS(3000).populate('sender', 'name avatar avatarColor');
      let rows = [];
      if (q) {
        // 1) fast path: indexed word search
        rows = await run({ ...filter, $text: { $search: q } }, { score: { $meta: 'textScore' } }, { projection: { score: { $meta: 'textScore' } } }).catch(() => []);
        // 2) fallback for partial words / file names, limited to recent history so it stays cheap
        if (rows.length < 5) {
          const recent = { ...filter, createdAt: { ...(filter.createdAt || {}), $gte: filter.createdAt?.$gte || new Date(Date.now() - 180 * 86400000) } };
          const more = await run({ ...recent, $and: [...filter.$and, { $or: [{ content: re }, { 'attachments.name': re }] }] }, { _id: -1 }).catch(() => []);
          const seen = new Set(rows.map((r) => String(r._id)));
          rows = [...rows, ...more.filter((r) => !seen.has(String(r._id)))].slice(0, 30);
        }
      } else {
        rows = await run(filter, { _id: -1 });
      }
      const names = Object.fromEntries(chans.map((c) => [String(c._id), c.name]));
      out.messages = rows.map((m) => ({ ...toDto(m), roomLabel: m.channel ? `#${names[String(m.channel)] || 'channel'}` : 'Direct message' }));
    }
  }
  res.json(out);
});

export default router;
