import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, KeyRound, LogOut, Plus, Users } from 'lucide-react';
import { api, errMsg } from '../lib/api';
import { useAuth } from '../store/auth';
import { Avatar, Logo, Spinner } from '../components/ui';
import { toast } from '../store/ui';

function ActionCard({ icon: Icon, title, hint, onSubmit, children }) {
  return (
    <form onSubmit={onSubmit} className="flex flex-col rounded-2xl border border-line bg-panel p-5 shadow-sm">
      <div className="mb-4 flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-raised text-ink">
          <Icon size={18} />
        </span>
        <div className="min-w-0">
          <h2 className="font-bold leading-tight">{title}</h2>
          <p className="mt-0.5 text-[13.5px] leading-snug text-mute">{hint}</p>
        </div>
      </div>
      {children}
    </form>
  );
}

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

  const count = data?.length || 0;

  return (
    <div className="mx-auto flex min-h-full max-w-3xl flex-col px-5 py-8 sm:px-6 sm:py-10">
      <header className="mb-10 flex items-center justify-between">
        <div className="flex items-center gap-2.5 text-lg font-extrabold tracking-tight"><Logo size={30} /> ConnectSphere</div>
        <div className="flex items-center gap-1.5 rounded-full border border-line bg-panel py-1 pl-1 pr-1.5">
          <Avatar user={user} size={28} />
          <span className="hidden max-w-[10rem] truncate px-1 text-[13.5px] font-semibold sm:block">{user.name}</span>
          <button className="icon-btn" onClick={logout} aria-label="Sign out" title="Sign out"><LogOut size={16} /></button>
        </div>
      </header>

      <div className="mb-6">
        <h1 className="text-3xl font-extrabold tracking-tight">Your workspaces</h1>
        <p className="mt-1 text-mute">
          {count > 0 ? `You’re in ${count} ${count === 1 ? 'workspace' : 'workspaces'}. Pick up where you left off.` : 'Pick up where you left off, or start something new.'}
        </p>
      </div>

      {isLoading ? <div className="mb-10 grid place-items-center py-10"><Spinner /></div> : (
        <div className="mb-10 grid gap-3 sm:grid-cols-2">
          {data?.map((w) => (
            <button
              key={w.id}
              onClick={() => navigate(`/w/${w.id}`)}
              className="group flex cursor-pointer items-center gap-4 rounded-2xl border border-line bg-panel p-4 text-left transition hover:-translate-y-px hover:border-brand/50 hover:bg-surface hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-brand text-lg font-extrabold text-[#04201c]">{w.name[0]?.toUpperCase()}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-bold">{w.name}</span>
                <span className="mt-0.5 flex items-center gap-2 text-[13px] text-mute">
                  <span className="flex items-center gap-1"><Users size={13} /> {w.memberCount} {w.memberCount === 1 ? 'member' : 'members'}</span>
                  {w.role && <span className="rounded-md bg-raised px-1.5 py-px text-[11.5px] font-semibold capitalize">{w.role}</span>}
                </span>
              </span>
              <ArrowRight size={18} className="shrink-0 text-faint transition group-hover:translate-x-0.5 group-hover:text-brand" />
            </button>
          ))}
          {!count && (
            <div className="rounded-2xl border border-dashed border-line p-8 text-center sm:col-span-2">
              <p className="font-bold">No workspaces yet</p>
              <p className="mt-1 text-mute">Create one or join with an invite code below.</p>
            </div>
          )}
        </div>
      )}

      <div className="mb-3 flex items-center gap-3 text-[13px] font-semibold text-mute">
        <span>Add another</span>
        <span className="h-px flex-1 bg-line" aria-hidden="true" />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <ActionCard
          icon={Plus}
          title="Create a workspace"
          hint="A home for your team, with #general and #random ready to go."
          onSubmit={(e) => { e.preventDefault(); name.trim().length >= 2 && create.mutate(); }}
        >
          <input className="input mb-3" placeholder="e.g. Acme Engineering" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} aria-label="Workspace name" />
          <button className="btn btn-primary mt-auto w-full" disabled={name.trim().length < 2 || create.isPending}>
            <Plus size={16} /> {create.isPending ? 'Creating…' : 'Create workspace'}
          </button>
        </ActionCard>

        <ActionCard
          icon={KeyRound}
          title="Join with an invite"
          hint="Paste the invite code or link someone shared with you."
          onSubmit={(e) => { e.preventDefault(); code.trim() && join.mutate(); }}
        >
          <input className="input mb-3" placeholder="Invite code or link" value={code} onChange={(e) => setCode(e.target.value)} aria-label="Invite code or link" />
          <button className="btn btn-outline mt-auto w-full" disabled={!code.trim() || join.isPending}>
            {join.isPending ? 'Joining…' : 'Join workspace'}
          </button>
        </ActionCard>
      </div>
    </div>
  );
}