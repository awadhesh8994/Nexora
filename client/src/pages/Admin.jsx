import { Navigate } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Hash, Menu, MessageSquare, Radio, Users, Zap } from 'lucide-react';
import { api, errMsg } from '../lib/api';
import { useWs } from '../hooks/useWs';
import { useUi, toast } from '../store/ui';
import { ago } from '../lib/format';
import { Avatar, Spinner } from '../components/ui';

const Stat = ({ icon: Icon, label, value }) => (
  <div className="rounded-2xl border border-line bg-panel p-4">
    <div className="flex items-center gap-2 text-[13px] text-mute"><Icon size={15} className="text-brand" />{label}</div>
    <div className="mt-1 text-3xl font-extrabold tracking-tight">{value}</div>
  </div>
);

function Bars({ rows, labelKey, height = 140 }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <div className="flex items-end gap-2" style={{ height }} role="img" aria-label="Bar chart">
      {rows.map((r) => (
        <div key={r[labelKey]} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
          <span className="text-[12px] font-semibold text-mute">{r.count}</span>
          <div className="w-full rounded-t-md bg-brand/80 transition-all" style={{ height: `${(r.count / max) * 100}%`, minHeight: r.count ? 4 : 2, opacity: r.count ? 1 : 0.25 }} />
          <span className="text-[11.5px] text-faint">{labelKey === 'date' ? new Date(r.date).toLocaleDateString([], { weekday: 'short' }) : r[labelKey]}</span>
        </div>
      ))}
    </div>
  );
}

const Ranked = ({ rows, prefix = '' }) => {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return rows.length ? (
    <ul className="space-y-3">{rows.map((r) => (
      <li key={r.name}><div className="mb-1 flex justify-between text-[13.5px]"><span className="font-semibold">{prefix}{r.name}</span><span className="text-mute">{r.count}</span></div><div className="h-1.5 rounded-full bg-raised"><div className="h-full rounded-full bg-brand" style={{ width: `${(r.count / max) * 100}%` }} /></div></li>
    ))}</ul>
  ) : <p className="text-mute">No activity yet.</p>;
};

export default function Admin() {
  const { wid, data, me, isAdmin, refetch } = useWs();
  const setSidebar = useUi((s) => s.setSidebar);
  const openModal = useUi((s) => s.openModal);
  const stats = useQuery({ queryKey: ['analytics', wid], enabled: isAdmin, refetchInterval: 30000, queryFn: () => api.get(`/workspaces/${wid}/analytics`).then((r) => r.data) });
  const audit = useQuery({ queryKey: ['audit', wid], enabled: isAdmin, queryFn: () => api.get(`/workspaces/${wid}/audit`).then((r) => r.data.logs) });
  const role = useMutation({ mutationFn: ({ id, role }) => api.patch(`/workspaces/${wid}/members/${id}`, { role }), onSuccess: () => { refetch(); audit.refetch(); }, onError: (e) => toast(errMsg(e), 'error') });
  const remove = (m) => openModal('confirm', { title: `Remove ${m.name}?`, body: 'They will lose access to this workspace immediately.', confirmLabel: 'Remove member', danger: true, onConfirm: () => api.delete(`/workspaces/${wid}/members/${m.id}`).then(() => { refetch(); audit.refetch(); }).catch((e) => toast(errMsg(e), 'error')) });

  if (!isAdmin) return <Navigate to={`/w/${wid}`} replace />;
  const myRole = data.workspace.role;

  return (
    <>
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line px-4">
        <button className="icon-btn lg:hidden" onClick={() => setSidebar(true)} aria-label="Open navigation"><Menu size={19} /></button>
        <h1 className="text-[16px] font-extrabold tracking-tight">Admin dashboard</h1>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-5">
        <div className="mx-auto max-w-5xl space-y-6">
          {stats.isLoading ? <Spinner /> : stats.data && (<>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
              <Stat icon={Users} label="Members" value={stats.data.totals.members} />
              <Stat icon={Radio} label="Online now" value={stats.data.totals.onlineNow} />
              <Stat icon={Zap} label="Active in 24h" value={stats.data.totals.activeToday} />
              <Stat icon={Hash} label="Channels" value={stats.data.totals.channels} />
              <Stat icon={MessageSquare} label="Messages" value={stats.data.totals.messages} />
            </div>
            <div className="grid gap-4 lg:grid-cols-3">
              <section className="rounded-2xl border border-line bg-panel p-5 lg:col-span-2"><h2 className="mb-4 font-bold">Messages in the last 7 days</h2><Bars rows={stats.data.messagesPerDay} labelKey="date" /></section>
              <section className="rounded-2xl border border-line bg-panel p-5"><h2 className="mb-4 font-bold">Most active channels</h2><Ranked rows={stats.data.topChannels} prefix="#" /></section>
            </div>
            <section className="rounded-2xl border border-line bg-panel p-5"><h2 className="mb-4 font-bold">Most active people</h2><Ranked rows={stats.data.topUsers} /></section>
          </>)}

          <section className="overflow-hidden rounded-2xl border border-line bg-panel">
            <div className="flex items-center justify-between p-5 pb-3"><h2 className="font-bold">Members</h2><button className="btn btn-outline !py-1.5" onClick={() => openModal('invite')}>Invite people</button></div>
            <div className="overflow-x-auto"><table className="w-full min-w-[520px] text-left">
              <thead className="text-[12.5px] text-mute"><tr><th className="px-5 py-2 font-semibold">Person</th><th className="px-3 py-2 font-semibold">Role</th><th className="px-3 py-2 font-semibold">Last seen</th><th /></tr></thead>
              <tbody className="divide-y divide-line">
                {data.members.map((m) => {
                  const locked = m.role === 'owner' || m.id === me.id || (m.role === 'admin' && myRole !== 'owner');
                  return (
                    <tr key={m.id}>
                      <td className="px-5 py-2.5"><div className="flex items-center gap-3"><Avatar user={m} size={32} status={m.status} /><div className="leading-tight"><p className="font-semibold">{m.name}</p><p className="text-[12.5px] text-mute">{m.email}</p></div></div></td>
                      <td className="px-3 py-2.5">{locked ? <span className="capitalize text-mute">{m.role}</span> : <select className="input !w-auto !py-1 text-[13px]" value={m.role} aria-label={`Role for ${m.name}`} onChange={(e) => role.mutate({ id: m.id, role: e.target.value })}><option value="member">Member</option><option value="admin">Admin</option></select>}</td>
                      <td className="px-3 py-2.5 text-[13px] text-mute">{m.status !== 'offline' ? 'Online now' : m.lastSeen ? ago(m.lastSeen) : 'Never'}</td>
                      <td className="px-3 py-2.5 text-right">{!locked && <button className="btn btn-danger !py-1" onClick={() => remove(m)}>Remove</button>}</td>
                    </tr>);
                })}
              </tbody>
            </table></div>
          </section>

          <section className="rounded-2xl border border-line bg-panel p-5">
            <h2 className="mb-3 font-bold">Audit log</h2>
            {audit.isLoading ? <Spinner /> : audit.data?.length ? (
              <ul className="divide-y divide-line">{audit.data.map((l) => <li key={l.id} className="flex flex-wrap items-baseline gap-x-3 py-2 text-[13.5px]"><b>{l.actor}</b><span className="font-mono text-[12.5px] text-brand">{l.action}</span><span className="min-w-0 flex-1 truncate text-mute">{l.detail}</span><span className="text-[12.5px] text-faint">{ago(l.createdAt)}</span></li>)}</ul>
            ) : <p className="text-mute">No events recorded yet.</p>}
          </section>
        </div>
      </div>
    </>
  );
}
