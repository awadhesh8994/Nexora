import { Message } from './message.model.js';
import { Channel } from '../channels/channel.model.js';
import { Conversation } from '../conversations/conversation.model.js';
import { Workspace } from '../workspaces/workspace.model.js';
import { User } from '../auth/user.model.js';
import { Notification, notificationDto } from '../notifications/notification.model.js';
import { extractMentions } from '../../utils/mentions.js';
import { badRequest, forbidden, notFound } from '../../utils/errors.js';
import { isAdminRole } from '../workspaces/access.js';

const SENDER_FIELDS = 'name avatar avatarColor';
export const roomName = (type, id) => `${type}:${id}`;
const same = (a, b) => String(a) === String(b);

/** Shape a message document for clients. Deleted messages are blanked out. */
export function toDto(doc) {
  const m = doc.toObject ? doc.toObject() : doc;
  const deleted = !!m.deletedAt;
  const s = m.sender || {};
  return {
    id: m._id,
    roomType: m.channel ? 'channel' : 'conversation',
    roomId: m.channel || m.conversation,
    workspace: m.workspace,
    sender: { id: String(s._id || s || ''), name: s.name || 'Deleted user', avatar: s.avatar || null, avatarColor: s.avatarColor },
    content: deleted ? '' : m.content,
    attachments: deleted ? [] : m.attachments || [],
    parent: m.parent || null,
    replyCount: m.replyCount || 0,
    reactions: deleted ? [] : (m.reactions || []).map((r) => ({ emoji: r.emoji, users: r.users })),
    pinned: !!m.pinned && !deleted,
    editedAt: m.editedAt || null,
    deletedAt: m.deletedAt || null,
    createdAt: m.createdAt,
    clientId: m.clientId || null,
  };
}

/**
 * Checks the user may see a room and returns what we need to know about it.
 * Private channels and conversations are hidden (404) from non-members.
 */
export async function roomAccess(userId, type, id) {
  // Membership checks use projections so we never load big member arrays on the hot path.
  if (type === 'channel') {
    const channel = await Channel.findById(id).select({ workspace: 1, isPrivate: 1, name: 1, members: { $elemMatch: { user: userId } } });
    if (!channel) throw notFound('Channel not found');
    const ws = await Workspace.findOne({ _id: channel.workspace, 'members.user': userId }, { 'members.$': 1 }).lean();
    if (!ws) throw forbidden('You are not a member of this workspace');
    const isMember = channel.members.length > 0;
    if (channel.isPrivate && !isMember) throw notFound('Channel not found');
    return {
      room: channel, workspaceId: channel.workspace, isMember, role: ws.members[0].role,
      memberIds: async () => (await Channel.findById(id).select('members.user').lean()).members.map((m) => String(m.user)),
    };
  }
  if (type === 'conversation') {
    const convo = await Conversation.findOne({ _id: id, 'participants.user': userId }).select('workspace participants.user').lean();
    if (!convo) throw notFound('Conversation not found');
    return { room: convo, workspaceId: convo.workspace, isMember: true, role: 'member', memberIds: async () => convo.participants.map((p) => String(p.user)) };
  }
  throw badRequest('Invalid room type');
}

// Tiny cache of sender display info (name/avatar change rarely; 60s staleness is fine)
const senderCache = new Map();
async function senderInfo(userId) {
  const hit = senderCache.get(String(userId));
  if (hit && hit.exp > Date.now()) return hit.u;
  const u = await User.findById(userId).select('name avatar avatarColor').lean();
  senderCache.set(String(userId), { u, exp: Date.now() + 60_000 });
  if (senderCache.size > 5000) senderCache.clear();
  return u;
}

async function loadMessage(id, userId) {
  const msg = await Message.findById(id);
  if (!msg) throw notFound('Message not found');
  const type = msg.channel ? 'channel' : 'conversation';
  const access = await roomAccess(userId, type, msg.channel || msg.conversation);
  return { msg, type, access };
}

const populateSender = (q) => q.populate('sender', SENDER_FIELDS);

async function broadcastUpdate(io, msg, type) {
  await msg.populate('sender', SENDER_FIELDS);
  const dto = toDto(msg);
  io.to(roomName(type, dto.roomId)).emit('message:updated', { roomType: type, roomId: dto.roomId, message: dto });
  return dto;
}

export async function sendMessage(io, userId, input) {
  const { roomType, roomId, clientId } = input;
  const content = String(input.content || '').trim().slice(0, 4000);
  const attachments = (input.attachments || []).slice(0, 5);
  if (!content && !attachments.length) throw badRequest('Write something or attach a file');

  const access = await roomAccess(userId, roomType, roomId);
  if (!access.isMember) throw forbidden('Join this channel to post');

  if (clientId) {
    const dup = await populateSender(Message.findOne({ sender: userId, clientId }));
    if (dup) return toDto(dup); // retry of a message we already saved
  }

  let parent = null;
  if (input.parent) {
    const p = await Message.findById(input.parent);
    if (!p || !same(p[roomType], roomId) || p.deletedAt) throw badRequest('That thread is no longer available');
    parent = p.parent || p._id; // threads stay one level deep
  }

  // Mentions: only people who are in the room can be notified. Skip all lookups when there is no '@'.
  let ids = [];
  const notifyIds = new Set();
  if (content.includes('@')) {
    const memberIds = await access.memberIds();
    const people = await User.find({ _id: { $in: memberIds } }).select('name').lean();
    const found = extractMentions(content, people);
    ids = found.ids;
    (found.everyone ? memberIds : ids).forEach((m) => notifyIds.add(m));
    notifyIds.delete(String(userId));
  }

  const msg = await Message.create({
    workspace: access.workspaceId,
    [roomType]: roomId,
    sender: userId,
    content,
    attachments,
    parent,
    mentions: ids,
    clientId: clientId || undefined,
  });
  const dto = toDto({ ...msg.toObject(), sender: await senderInfo(userId) });

  const now = new Date();
  if (parent) await Message.updateOne({ _id: parent }, { $inc: { replyCount: 1 }, $set: { lastReplyAt: now } });
  if (roomType === 'conversation') {
    await Conversation.updateOne({ _id: roomId }, { lastMessageAt: now, lastPreview: (content || attachments[0]?.name || 'Attachment').slice(0, 80) });
  }
  // Sending implies you have seen the conversation. Skipped for channels: it would write to one hot document per message.
  if (roomType === 'conversation') await markRead(io, userId, roomType, roomId);

  io.to(roomName(roomType, roomId)).emit('message:new', { roomType, roomId, message: dto });

  if (notifyIds.size) {
    const preview = (content || 'Sent an attachment').slice(0, 140);
    const docs = await Notification.insertMany(
      [...notifyIds].map((uid) => ({
        user: uid,
        workspace: access.workspaceId,
        type: 'mention',
        from: userId,
        roomType,
        roomId,
        message: msg._id,
        text: preview,
      }))
    );
    const from = await senderInfo(userId);
    for (const n of docs) {
      io.to(`user:${n.user}`).emit('notification:new', notificationDto({ ...n.toObject(), from }));
    }
  }
  return dto;
}

export async function editMessage(io, userId, id, content) {
  content = String(content || '').trim().slice(0, 4000);
  const { msg, type } = await loadMessage(id, userId);
  if (!same(msg.sender, userId)) throw forbidden('You can only edit your own messages');
  if (msg.deletedAt) throw badRequest('This message was deleted');
  if (!content && !msg.attachments.length) throw badRequest('Message cannot be empty');
  msg.content = content;
  msg.editedAt = new Date();
  await msg.save();
  return broadcastUpdate(io, msg, type);
}

export async function deleteMessage(io, userId, id) {
  const { msg, type, access } = await loadMessage(id, userId);
  if (!same(msg.sender, userId) && !isAdminRole(access.role)) throw forbidden('You can only delete your own messages');
  msg.deletedAt = new Date();
  msg.content = '';
  msg.attachments = [];
  msg.reactions = [];
  msg.pinned = false;
  await msg.save();
  return broadcastUpdate(io, msg, type);
}

export async function toggleReaction(io, userId, id, emoji) {
  emoji = String(emoji || '').trim();
  if (!emoji || emoji.length > 16) throw badRequest('Invalid emoji');
  const { msg, type, access } = await loadMessage(id, userId);
  if (!access.isMember) throw forbidden('Join this channel to react');
  if (msg.deletedAt) throw badRequest('This message was deleted');
  const reaction = msg.reactions.find((r) => r.emoji === emoji);
  if (!reaction) {
    msg.reactions.push({ emoji, users: [userId] });
  } else {
    const i = reaction.users.findIndex((u) => same(u, userId));
    if (i >= 0) reaction.users.splice(i, 1);
    else reaction.users.push(userId);
  }
  msg.reactions = msg.reactions.filter((r) => r.users.length > 0);
  await msg.save();
  return broadcastUpdate(io, msg, type);
}

export async function togglePin(io, userId, id) {
  const { msg, type, access } = await loadMessage(id, userId);
  if (!access.isMember) throw forbidden('Join this channel to pin messages');
  if (msg.deletedAt) throw badRequest('This message was deleted');
  msg.pinned = !msg.pinned;
  await msg.save();
  return broadcastUpdate(io, msg, type);
}

/** Stores the user's read position. In direct chats the other person sees a "Seen" receipt. */
export async function markRead(io, userId, roomType, roomId) {
  const at = new Date();
  if (roomType === 'channel') {
    await Channel.updateOne({ _id: roomId, 'members.user': userId }, { $set: { 'members.$.lastRead': at } });
  } else {
    const res = await Conversation.updateOne({ _id: roomId, 'participants.user': userId }, { $set: { 'participants.$.lastRead': at } });
    // Direct chats show a "Seen" receipt to the other person
    if (res.modifiedCount) io.to(roomName(roomType, roomId)).emit('message:read', { roomType, roomId, userId: String(userId), at });
  }
  return at;
}

/**
 * Cursor pagination over top-level messages.
 *  - default / before=<id>: newest first page, older pages
 *  - after=<id>:            messages newer than a cursor
 *  - around=<id>:           a window centred on one message (used by "jump to message")
 */
export async function listMessages(userId, type, id, { before, after, around, limit = 40 }) {
  await roomAccess(userId, type, id);
  limit = Math.min(Math.max(Number(limit) || 40, 1), 100);
  const base = { [type]: id, parent: null };

  if (around) {
    let pivot = await Message.findOne({ _id: around, [type]: id }).select('parent');
    if (!pivot) throw notFound('That message no longer exists');
    const pivotId = pivot.parent || pivot._id; // replies live inside their parent's thread
    const half = Math.floor(limit / 2);
    const [older, newer] = await Promise.all([
      populateSender(Message.find({ ...base, _id: { $lt: pivotId } }).sort({ _id: -1 }).limit(half + 1)),
      populateSender(Message.find({ ...base, _id: { $gte: pivotId } }).sort({ _id: 1 }).limit(half + 2)),
    ]);
    return {
      messages: [...older.slice(0, half).reverse(), ...newer.slice(0, half + 1)].map(toDto),
      hasMore: older.length > half,
      hasNewer: newer.length > half + 1,
      focusId: String(pivotId),
    };
  }
  if (after) {
    const rows = await populateSender(Message.find({ ...base, _id: { $gt: after } }).sort({ _id: 1 }).limit(limit + 1));
    return { messages: rows.slice(0, limit).map(toDto), hasNewer: rows.length > limit };
  }
  const q = { ...base };
  if (before) q._id = { $lt: before };
  const rows = await populateSender(Message.find(q).sort({ _id: -1 }).limit(limit + 1));
  return { messages: rows.slice(0, limit).reverse().map(toDto), hasMore: rows.length > limit };
}

export async function listReplies(userId, parentId) {
  const { msg } = await loadMessage(parentId, userId);
  await msg.populate('sender', SENDER_FIELDS);
  const replies = await populateSender(Message.find({ parent: msg._id }).sort({ _id: 1 }).limit(500));
  return { parent: toDto(msg), replies: replies.map(toDto) };
}

export async function listPins(userId, type, id) {
  await roomAccess(userId, type, id);
  const rows = await populateSender(Message.find({ [type]: id, pinned: true, deletedAt: null }).sort({ _id: -1 }).limit(100));
  return rows.map(toDto);
}
