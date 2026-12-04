import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { getSocket } from '../socket';
import { useChat, roomKey } from '../store/chat';
import { useAuth } from '../store/auth';
import { toast } from '../store/ui';
import { alertUser } from '../lib/prefs';

/** Wires socket events into the stores for the lifetime of the workspace screen. */
export function useRealtime(wid, activeRef) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const wasConnected = useRef(false);

  useEffect(() => {
    const s = getSocket();
    const chat = useChat.getState;
    const me = () => useAuth.getState().user?.id;
    const refetchBootstrap = () => qc.invalidateQueries({ queryKey: ['bootstrap', wid] });

    const onNew = ({ roomType, roomId, message }) => {
      chat().addMessage(message);
      const key = roomKey(roomType, roomId);
      if (message.sender.id === me() || message.parent) return;
      const viewing = activeRef.current === key && document.visibilityState === 'visible';
      if (viewing) return;
      chat().bumpUnread(key);
      const muted = useAuth.getState().user.mutedRooms?.includes(key);
      if (roomType === 'conversation' && !muted) {
        alertUser({ title: message.sender.name, body: message.content || 'Sent an attachment', onClick: () => navigate(`/w/${wid}/d/${roomId}`) });
      }
    };
    const onUpdated = ({ message }) => chat().updateMessage(message);
    const onTyping = ({ roomType, roomId, userId, name, typing }) => {
      const key = roomKey(roomType, roomId);
      chat().setTyping(key, userId, name, typing);
      if (typing) setTimeout(() => {
        const t = chat().typing[key]?.[userId];
        if (t && Date.now() - t.at >= 4500) chat().setTyping(key, userId, name, false);
      }, 5000);
    };
    const onPresence = ({ userId, status, lastSeen }) => chat().setPresence(userId, status, lastSeen);
    const onRead = ({ roomType, roomId, userId, at }) => chat().setReceipt(roomKey(roomType, roomId), userId, at);
    const onNotification = (n) => {
      qc.invalidateQueries({ queryKey: ['notifications'] });
      if (n.workspace !== wid) return;
      const here = activeRef.current === `${n.roomType}:${n.roomId}` && document.visibilityState === 'visible';
      if (here) return;
      toast(`${n.from?.name || 'Someone'} mentioned you: ${n.text}`, 'info');
      alertUser({ title: `${n.from?.name || 'Someone'} mentioned you`, body: n.text, onClick: () => navigate(`/w/${wid}/${n.roomType === 'channel' ? 'c' : 'd'}/${n.roomId}?m=${n.message}`) });
    };
    const onRemoved = ({ workspaceId }) => {
      if (workspaceId === wid) { toast('You were removed from this workspace', 'error'); navigate('/'); }
    };
    const onChannelDeleted = ({ workspaceId, channelId }) => {
      if (workspaceId === wid) { refetchBootstrap(); if (activeRef.current === roomKey('channel', channelId)) navigate(`/w/${wid}`); }
    };
    const onConnect = () => {
      if (wasConnected.current) {
        // Recovered from a dropped connection: pull anything we missed.
        refetchBootstrap();
        const key = activeRef.current;
        if (key) { const [t, id] = key.split(':'); chat().loadRoom(t, id); }
      }
      wasConnected.current = true;
    };

    s.on('message:new', onNew);
    s.on('message:updated', onUpdated);
    s.on('typing', onTyping);
    s.on('presence:update', onPresence);
    s.on('message:read', onRead);
    s.on('notification:new', onNotification);
    s.on('workspace:changed', refetchBootstrap);
    s.on('workspace:removed', onRemoved);
    s.on('channel:deleted', onChannelDeleted);
    s.on('connect', onConnect);
    if (s.connected) wasConnected.current = true;
    return () => {
      s.off('message:new', onNew); s.off('message:updated', onUpdated); s.off('typing', onTyping);
      s.off('presence:update', onPresence); s.off('message:read', onRead); s.off('notification:new', onNotification);
      s.off('workspace:changed', refetchBootstrap); s.off('workspace:removed', onRemoved);
      s.off('channel:deleted', onChannelDeleted); s.off('connect', onConnect);
    };
  }, [wid, qc, navigate, activeRef]);
}
