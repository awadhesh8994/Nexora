import { createContext, useContext } from 'react';
import { useChat } from '../store/chat';

export const WsContext = createContext(null);
export const useWs = () => useContext(WsContext);

/** Presence-aware status for a member id (realtime overrides bootstrap data). */
export function useStatus(userId) {
  const { membersById } = useWs();
  const live = useChat((s) => s.presence[userId]);
  return live?.status ?? membersById[userId]?.status ?? 'offline';
}

export function conversationTitle(convo, membersById, myId) {
  if (convo.name) return convo.name;
  const others = convo.participants.map((p) => membersById[p.user]).filter((m) => m && m.id !== myId);
  return others.map((m) => m.name.split(' ')[0]).join(', ') || 'Just you';
}

import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { api, errMsg } from '../lib/api';
import { toast } from '../store/ui';

/** Everyone who can read a room (used for @mention suggestions). */
export function usePeople(roomType, roomId) {
  const { data, channelsById, convosById } = useWs();
  if (roomType === 'channel') {
    const ids = new Set(channelsById[roomId]?.members || []);
    return data.members.filter((m) => ids.has(m.id));
  }
  const ids = new Set((convosById[roomId]?.participants || []).map((p) => p.user));
  return data.members.filter((m) => ids.has(m.id));
}

/** Opens (or creates) a direct message or group conversation. */
export function useStartConversation() {
  const { wid } = useWs();
  const navigate = useNavigate();
  const qc = useQueryClient();
  return async (userIds, name) => {
    try {
      const { data } = await api.post(`/workspaces/${wid}/conversations`, { userIds, name });
      await qc.invalidateQueries({ queryKey: ['bootstrap', wid] });
      navigate(`/w/${wid}/d/${data.conversation.id}`);
      return true;
    } catch (e) {
      toast(errMsg(e), 'error');
      return false;
    }
  };
}
