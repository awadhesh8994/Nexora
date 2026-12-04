import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AtSign, CheckCheck, Menu } from 'lucide-react';
import { api } from '../lib/api';
import { useWs } from '../hooks/useWs';
import { useUi } from '../store/ui';
import { ago } from '../lib/format';
import { Avatar, EmptyState, Spinner } from '../components/ui';

export default function Activity() {
  const { wid } = useWs();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const setSidebar = useUi((s) => s.setSidebar);
  const { data, isLoading } = useQuery({ queryKey: ['notifications', wid], queryFn: () => api.get('/notifications', { params: { workspace: wid } }).then((r) => r.data) });
  const refresh = () => qc.invalidateQueries({ queryKey: ['notifications'] });
  const readAll = useMutation({ mutationFn: () => api.post('/notifications/read-all', { workspace: wid }), onSuccess: refresh });
  const open = async (n) => { if (!n.read) await api.patch(`/notifications/${n.id}/read`).then(refresh); navigate(`/w/${wid}/${n.roomType === 'channel' ? 'c' : 'd'}/${n.roomId}${n.message ? `?m=${n.message}` : ''}`); };
  return (
    <>
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line px-4">
        <button className="icon-btn lg:hidden" onClick={() => setSidebar(true)} aria-label="Open navigation"><Menu size={19} /></button>
        <h1 className="flex-1 text-[16px] font-extrabold tracking-tight">Mentions &amp; activity</h1>
        {data?.unread > 0 && <button className="btn btn-outline !py-1.5" onClick={() => readAll.mutate()}><CheckCheck size={16} /> Mark all as read</button>}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {isLoading ? <div className="flex justify-center p-10"><Spinner /></div> : !data?.notifications.length ? (
          <EmptyState icon={AtSign} title="Nothing to catch up on">When someone mentions you with @ or @channel, it shows up here.</EmptyState>
        ) : (
          <ul className="mx-auto max-w-3xl divide-y divide-line p-4">
            {data.notifications.map((n) => (
              <li key={n.id}>
                <button onClick={() => open(n)} className={`flex w-full cursor-pointer gap-3 rounded-xl px-3 py-3 text-left transition hover:bg-surface ${n.read ? 'opacity-70' : ''}`}>
                  <Avatar user={n.from} size={36} />
                  <span className="min-w-0 flex-1"><span className="flex items-baseline gap-2"><b>{n.from?.name || 'Someone'}</b><span className="text-mute">mentioned you</span><span className="ml-auto text-[12.5px] text-faint">{ago(n.createdAt)}</span></span><span className="block truncate text-mute">{n.text}</span></span>
                  {!n.read && <span className="mt-2 h-2.5 w-2.5 shrink-0 rounded-full bg-amber" aria-label="Unread" />}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
