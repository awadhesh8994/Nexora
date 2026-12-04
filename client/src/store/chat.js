import { create } from 'zustand';
import { api } from '../lib/api';
import { emitAck } from '../socket';
import { useAuth } from './auth';

export const roomKey = (type, id) => `${type}:${id}`;

const upsert = (list, m) => {
  const i = list.findIndex((x) => x.id === m.id || (m.clientId && x.clientId === m.clientId));
  if (i === -1) return [...list, m];
  const next = list.slice();
  next[i] = m;
  return next;
};
const countedReplies = new Set(); // reply ids already added to a parent's counter

export const useChat = create((set, get) => ({
  rooms: {}, // key -> { messages, hasMore, loading, loaded, error }
  threads: {}, // parentId -> { parent, replies, loading }
  unread: {}, // key -> number
  typing: {}, // key -> { [userId]: { name, at } }
  presence: {}, // userId -> { status, lastSeen }
  receipts: {}, // conversation key -> { [userId]: ISO date }
  drafts: {},

  setDraft: (key, text) => set((s) => ({ drafts: { ...s.drafts, [key]: text } })),

  async loadRoom(type, id) {
    const key = roomKey(type, id);
    set((s) => ({ rooms: { ...s.rooms, [key]: { messages: [], hasMore: false, ...s.rooms[key], loading: true, error: null } } }));
    try {
      const { data } = await api.get(`/rooms/${type}/${id}/messages`, { params: { limit: 40 } });
      set((s) => {
        const pending = (s.rooms[key]?.messages || []).filter((m) => m.pending || m.failed);
        let messages = data.messages;
        for (const p of pending) if (!messages.some((m) => m.clientId === p.clientId)) messages = [...messages, p];
        return { rooms: { ...s.rooms, [key]: { messages, hasMore: data.hasMore, hasNewer: false, loading: false, loaded: true, error: null } } };
      });
    } catch (e) {
      set((s) => ({ rooms: { ...s.rooms, [key]: { ...s.rooms[key], loading: false, error: e?.response?.data?.message || 'Could not load messages' } } }));
    }
  },

  /** Loads a window of history around one message ("jump to message"). */
  async loadAround(type, id, messageId) {
    const key = roomKey(type, id);
    set((s) => ({ rooms: { ...s.rooms, [key]: { messages: [], hasMore: false, ...s.rooms[key], loading: true, error: null } } }));
    try {
      const { data } = await api.get(`/rooms/${type}/${id}/messages`, { params: { around: messageId, limit: 40 } });
      set((s) => ({ rooms: { ...s.rooms, [key]: { messages: data.messages, hasMore: data.hasMore, hasNewer: data.hasNewer, focusId: data.focusId, loading: false, loaded: true, error: null } } }));
    } catch (e) {
      set((s) => ({ rooms: { ...s.rooms, [key]: { ...s.rooms[key], loading: false, error: e?.response?.data?.message || 'Could not load that message' } } }));
      get().loadRoom(type, id);
    }
  },
  clearFocus(type, id) { const key = roomKey(type, id); set((s) => (s.rooms[key] ? { rooms: { ...s.rooms, [key]: { ...s.rooms[key], focusId: null } } } : s)); },
  async loadNewer(type, id) {
    const key = roomKey(type, id);
    const room = get().rooms[key];
    const last = room?.messages.filter((m) => !m.pending && !m.failed).at(-1);
    if (!room || room.loading || !room.hasNewer || !last) return;
    set((s) => ({ rooms: { ...s.rooms, [key]: { ...s.rooms[key], loading: true } } }));
    try {
      const { data } = await api.get(`/rooms/${type}/${id}/messages`, { params: { after: last.id, limit: 40 } });
      set((s) => ({ rooms: { ...s.rooms, [key]: { ...s.rooms[key], messages: [...s.rooms[key].messages, ...data.messages], hasNewer: data.hasNewer, loading: false } } }));
    } catch { set((s) => ({ rooms: { ...s.rooms, [key]: { ...s.rooms[key], loading: false } } })); }
  },

  async loadOlder(type, id) {
    const key = roomKey(type, id);
    const room = get().rooms[key];
    if (!room || room.loading || !room.hasMore) return;
    const first = room.messages.find((m) => !m.pending && !m.failed);
    if (!first) return;
    set((s) => ({ rooms: { ...s.rooms, [key]: { ...s.rooms[key], loading: true } } }));
    try {
      const { data } = await api.get(`/rooms/${type}/${id}/messages`, { params: { before: first.id, limit: 40 } });
      set((s) => ({ rooms: { ...s.rooms, [key]: { ...s.rooms[key], messages: [...data.messages, ...s.rooms[key].messages], hasMore: data.hasMore, loading: false } } }));
    } catch {
      set((s) => ({ rooms: { ...s.rooms, [key]: { ...s.rooms[key], loading: false } } }));
    }
  },

  async openThread(parentId) {
    set((s) => ({ threads: { ...s.threads, [parentId]: { ...(s.threads[parentId] || { parent: null, replies: [] }), loading: true } } }));
    try {
      const { data } = await api.get(`/messages/${parentId}/replies`);
      data.replies.forEach((r) => countedReplies.add(r.id));
      set((s) => ({ threads: { ...s.threads, [parentId]: { parent: data.parent, replies: data.replies, loading: false } } }));
    } catch {
      set((s) => ({ threads: { ...s.threads, [parentId]: { ...s.threads[parentId], loading: false, error: true } } }));
    }
  },

  /** Handles message:new from the server (including our own message echoing back). */
  addMessage(m) {
    set((s) => {
      const key = roomKey(m.roomType, m.roomId);
      let { rooms, threads } = s;
      if (m.parent) {
        const t = threads[m.parent];
        if (t) threads = { ...threads, [m.parent]: { ...t, replies: upsert(t.replies, m) } };
        if (!countedReplies.has(m.id)) {
          countedReplies.add(m.id);
          const bump = (x) => (x.id === m.parent ? { ...x, replyCount: (x.replyCount || 0) + 1 } : x);
          if (rooms[key]) rooms = { ...rooms, [key]: { ...rooms[key], messages: rooms[key].messages.map(bump) } };
          if (threads[m.parent]?.parent) threads = { ...threads, [m.parent]: { ...threads[m.parent], parent: bump(threads[m.parent].parent) } };
        }
      } else if (rooms[key]?.loaded && !rooms[key].hasNewer) { // not while viewing an older window
        rooms = { ...rooms, [key]: { ...rooms[key], messages: upsert(rooms[key].messages, m) } };
      }
      return { rooms, threads };
    });
  },

  updateMessage(m) {
    set((s) => {
      const key = roomKey(m.roomType, m.roomId);
      const swap = (x) => (x.id === m.id ? { ...x, ...m } : x);
      const rooms = s.rooms[key] ? { ...s.rooms, [key]: { ...s.rooms[key], messages: s.rooms[key].messages.map(swap) } } : s.rooms;
      let threads = s.threads;
      if (m.parent && threads[m.parent]) threads = { ...threads, [m.parent]: { ...threads[m.parent], replies: threads[m.parent].replies.map(swap) } };
      if (threads[m.id]) threads = { ...threads, [m.id]: { ...threads[m.id], parent: swap(threads[m.id].parent) } };
      return { rooms, threads };
    });
  },

  /** Optimistic send for top-level messages; thread replies wait for the ack. */
  async send(roomType, roomId, { content, attachments = [], parent = null }) {
    const me = useAuth.getState().user;
    const clientId = crypto.randomUUID();
    const key = roomKey(roomType, roomId);
    const payload = { roomType, roomId, content, attachments, parent, clientId };
    if (!parent) {
      const temp = {
        id: `tmp-${clientId}`, clientId, roomType, roomId, pending: true, content, attachments, reactions: [], replyCount: 0, parent: null,
        sender: { id: me.id, name: me.name, avatar: me.avatar, avatarColor: me.avatarColor }, createdAt: new Date().toISOString(),
      };
      set((s) => ({ rooms: { ...s.rooms, [key]: { ...(s.rooms[key] || { messages: [] }), messages: [...(s.rooms[key]?.messages || []), temp] } } }));
    }
    return get().deliver(payload);
  },

  async deliver(payload) {
    try {
      const saved = await emitAck('message:send', payload);
      get().addMessage(saved);
    } catch (e) {
      if (!payload.parent) get().markFailed(payload.roomType, payload.roomId, payload.clientId, true);
      throw e;
    }
  },

  markFailed(roomType, roomId, clientId, failed) {
    const key = roomKey(roomType, roomId);
    set((s) => ({
      rooms: { ...s.rooms, [key]: { ...s.rooms[key], messages: s.rooms[key].messages.map((m) => (m.clientId === clientId ? { ...m, failed, pending: !failed } : m)) } },
    }));
  },

  async retry(m) {
    get().markFailed(m.roomType, m.roomId, m.clientId, false);
    try {
      await get().deliver({ roomType: m.roomType, roomId: m.roomId, content: m.content, attachments: m.attachments, parent: null, clientId: m.clientId });
    } catch {}
  },

  discard(m) {
    const key = roomKey(m.roomType, m.roomId);
    set((s) => ({ rooms: { ...s.rooms, [key]: { ...s.rooms[key], messages: s.rooms[key].messages.filter((x) => x.clientId !== m.clientId) } } }));
  },

  seedUnread(data) {
    const unread = {};
    data.channels.forEach((c) => c.joined && c.unread && (unread[roomKey('channel', c.id)] = c.unread));
    data.conversations.forEach((c) => c.unread && (unread[roomKey('conversation', c.id)] = c.unread));
    const receipts = { ...get().receipts };
    data.conversations.forEach((c) => {
      const k = roomKey('conversation', c.id);
      receipts[k] = { ...(receipts[k] || {}) };
      c.participants.forEach((p) => {
        const prev = receipts[k][p.user];
        if (!prev || new Date(p.lastRead) > new Date(prev)) receipts[k][p.user] = p.lastRead;
      });
    });
    set({ unread, receipts });
  },
  bumpUnread: (key) => set((s) => ({ unread: { ...s.unread, [key]: (s.unread[key] || 0) + 1 } })),
  clearUnread: (key) => set((s) => (s.unread[key] ? { unread: { ...s.unread, [key]: 0 } } : s)),

  setTyping(key, userId, name, on) {
    set((s) => {
      const room = { ...(s.typing[key] || {}) };
      if (on) room[userId] = { name, at: Date.now() };
      else delete room[userId];
      return { typing: { ...s.typing, [key]: room } };
    });
  },
  setPresence: (userId, status, lastSeen) => set((s) => ({ presence: { ...s.presence, [userId]: { status, lastSeen } } })),
  setReceipt: (key, userId, at) => set((s) => ({ receipts: { ...s.receipts, [key]: { ...(s.receipts[key] || {}), [userId]: at } } })),
  resetPresence: () => set({ presence: {} }),
}));
