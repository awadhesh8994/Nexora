import { useEffect, useMemo, useRef } from 'react';
import { Navigate, Outlet, useNavigate, useParams, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Hash } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../store/auth';
import { useChat, roomKey } from '../store/chat';
import { useUi } from '../store/ui';
import { WsContext } from '../hooks/useWs';
import { useRealtime } from '../hooks/useRealtime';
import { getSocket } from '../socket';
import { EmptyState, Spinner } from '../components/ui';
import Sidebar from '../components/Sidebar';
import ConnectionBanner from '../components/ConnectionBanner';
import Modals from '../components/Modals';
import ThreadPanel from '../components/ThreadPanel';
import RoomInfoPanel from '../components/RoomInfoPanel';

export function WorkspaceIndex() {
  const { wid } = useParams();
  const { data } = useWsData(wid);
  if (!data) return null;
  const first = data.channels.find((c) => c.joined && c.name === 'general') || data.channels.find((c) => c.joined);
  return first ? <Navigate to={`/w/${wid}/c/${first.id}`} replace /> : <EmptyState icon={Hash} title="Nothing here yet">Browse channels from the sidebar to get started.</EmptyState>;
}

function useWsData(wid) {
  return useQuery({ queryKey: ['bootstrap', wid], queryFn: () => api.get(`/workspaces/${wid}/bootstrap`).then((r) => r.data), staleTime: 30_000 });
}

export default function Workspace() {
  const { wid } = useParams();
  const me = useAuth((s) => s.user);
  const navigate = useNavigate();
  const location = useLocation();
  const { data, isLoading, error, refetch } = useWsData(wid);
  const activeRef = useRef(null);
  const { panel, closePanel, setSidebar } = useUi();
  const seedUnread = useChat((s) => s.seedUnread);
  const resetPresence = useChat((s) => s.resetPresence);

  useRealtime(wid, activeRef);

  useEffect(() => { localStorage.setItem('cs:lastWs', wid); closePanel(); }, [wid, closePanel]);
  useEffect(() => { setSidebar(false); }, [location.pathname, setSidebar]);
  useEffect(() => { if (data) { seedUnread(data); } }, [data, seedUnread]);
  useEffect(() => { resetPresence(); }, [wid, resetPresence]);
  useEffect(() => { if (error?.response?.status === 403 || error?.response?.status === 404) navigate('/', { replace: true }); }, [error, navigate]);

  // Global shortcut: Ctrl/Cmd+K opens search.
  useEffect(() => {
    const onKey = (e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); useUi.getState().openModal('search'); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Tab title shows unread count.
  const muted = useAuth((s) => s.user.mutedRooms);
  const totalUnread = useChat((s) => Object.entries(s.unread).reduce((a, [k, v]) => a + (muted?.includes(k) ? 0 : v), 0));
  useEffect(() => { document.title = `${totalUnread ? `(${totalUnread}) ` : ''}${data?.workspace.name || 'ConnectSphere'}`; return () => { document.title = 'ConnectSphere'; }; }, [totalUnread, data?.workspace.name]);

  // Re-sync when the tab becomes visible again.
  useEffect(() => {
    const onVis = () => { if (document.visibilityState === 'visible') { const s = getSocket(); if (s.connected && activeRef.current) { const [type, id] = activeRef.current.split(':'); s.emit('message:read', { roomType: type, roomId: id }); useChat.getState().clearUnread(activeRef.current); } } };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  const ctx = useMemo(() => {
    if (!data) return null;
    return {
      wid, data, me, refetch, activeRef,
      isAdmin: data.workspace.role === 'owner' || data.workspace.role === 'admin',
      membersById: Object.fromEntries(data.members.map((m) => [m.id, m])),
      channelsById: Object.fromEntries(data.channels.map((c) => [c.id, c])),
      convosById: Object.fromEntries(data.conversations.map((c) => [c.id, c])),
    };
  }, [data, wid, me, refetch]);

  if (isLoading || !ctx) return <div className="flex h-full items-center justify-center"><Spinner className="h-6 w-6" /></div>;

  return (
    <WsContext.Provider value={ctx}>
      <div className="flex h-full overflow-hidden bg-bg">
        <Sidebar />
        <main className="flex min-w-0 flex-1 flex-col bg-bg"><ConnectionBanner /><Outlet /></main>
        {panel && (
          <>
            <div className="fixed inset-0 z-30 bg-black/50 lg:hidden" onClick={closePanel} />
            <aside className="fixed inset-y-0 right-0 z-40 flex w-[min(360px,100vw)] flex-col border-l border-line bg-panel lg:static lg:z-auto">
              {panel.type === 'thread' ? <ThreadPanel key={panel.id} parentId={panel.id} /> : <RoomInfoPanel key={`${panel.roomType}:${panel.roomId}`} {...panel} />}
            </aside>
          </>
        )}
      </div>
      <Modals />
    </WsContext.Provider>
  );
}
