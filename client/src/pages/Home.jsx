import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, LogOut, Plus, Users } from 'lucide-react';
import { api, errMsg } from '../lib/api';
import { useAuth } from '../store/auth';
import { Avatar, Logo, Spinner } from '../components/ui';
import { toast } from '../store/ui';

export default function Home() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const user = useAuth((s) => s.user);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const { data, isLoading } = useQuery({ queryKey: ['workspaces'], queryFn: () => api.get('/workspaces').then((r) => r.data.workspaces) });

  // Jump straight back into the last workspace you used.
  useEffect(() => {
    const last = localStorage.getItem('cs:lastWs');
    if (data?.some((w) => w.id === last) && !new URLSearchParams(location.search).has('all')) navigate(`/w/${last}`, { replace: true });
  }, [data, navigate]);

  const create = useMutation({
    mutationFn: () => api.post('/workspaces', { name }).then((r) => r.data.workspace),
    onSuccess: (w) => { qc.invalidateQueries({ queryKey: ['workspaces'] }); navigate(`/w/${w.id}`); },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  const join = useMutation({
    mutationFn: () => api.post('/workspaces/join', { code: code.trim().split('/').pop() }).then((r) => r.data.workspace),
    onSuccess: (w) => { qc.invalidateQueries({ queryKey: ['workspaces'] }); navigate(`/w/${w.id}`); },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  const logout = async () => { await api.post('/auth/logout').catch(() => {}); useAuth.getState().clear(); };

  return (
    <div className="mx-auto flex min-h-full max-w-3xl flex-col px-6 py-10">
      <header className="mb-10 flex items-center justify-between">
        <div className="flex items-center gap-2.5 text-lg font-extrabold"><Logo size={30} /> ConnectSphere</div>
        <div className="flex items-center gap-3">
          <Avatar user={user} size={32} /><span className="hidden text-mute sm:block">{user.name}</span>
          <button className="icon-btn" onClick={logout} aria-label="Sign out" title="Sign out"><LogOut size={17} /></button>
        </div>
      </header>

      <h1 className="text-3xl font-extrabold tracking-tight">Your workspaces</h1>
      <p className="mb-6 mt-1 text-mute">Pick up where you left off, or start something new.</p>

      {isLoading ? <Spinner /> : (
        <div className="mb-10 grid gap-3 sm:grid-cols-2">
          {data?.map((w) => (
            <button key={w.id} onClick={() => navigate(`/w/${w.id}`)} className="group flex cursor-pointer items-center gap-4 rounded-2xl border border-line bg-panel p-4 text-left transition hover:border-brand/50 hover:bg-surface">
              <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand text-lg font-extrabold text-[#04201c]">{w.name[0]?.toUpperCase()}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-bold">{w.name}</span>
                <span className="flex items-center gap-1.5 text-[13px] text-mute"><Users size={13} /> {w.memberCount} {w.memberCount === 1 ? 'member' : 'members'} · {w.role}</span>
              </span>
              <ArrowRight size={18} className="text-faint transition group-hover:translate-x-0.5 group-hover:text-brand" />
            </button>
          ))}
          {!data?.length && <p className="rounded-2xl border border-dashed border-line p-6 text-mute sm:col-span-2">You are not in a workspace yet. Create one or join with an invite code below.</p>}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <form onSubmit={(e) => { e.preventDefault(); name.trim().length >= 2 && create.mutate(); }} className="rounded-2xl border border-line bg-panel p-5">
          <h2 className="mb-1 font-bold">Create a workspace</h2>
          <p className="mb-4 text-[13.5px] text-mute">A home for your team, with #general and #random ready to go.</p>
          <input className="input mb-3" placeholder="e.g. Acme Engineering" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
          <button className="btn btn-primary w-full" disabled={name.trim().length < 2 || create.isPending}><Plus size={16} /> Create workspace</button>
        </form>
        <form onSubmit={(e) => { e.preventDefault(); code.trim() && join.mutate(); }} className="rounded-2xl border border-line bg-panel p-5">
          <h2 className="mb-1 font-bold">Join with an invite</h2>
          <p className="mb-4 text-[13.5px] text-mute">Paste the invite code or link someone shared with you.</p>
          <input className="input mb-3" placeholder="Invite code or link" value={code} onChange={(e) => setCode(e.target.value)} />
          <button className="btn btn-outline w-full" disabled={!code.trim() || join.isPending}>Join workspace</button>
        </form>
      </div>
    </div>
  );
}
