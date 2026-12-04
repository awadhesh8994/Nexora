import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, FileText, Hash, Laptop, Lock, MailCheck, RefreshCw, Search as SearchIcon, Smartphone, Users, Camera } from 'lucide-react';
import { api, errMsg } from '../lib/api';
import { useUi, toast } from '../store/ui';
import { useAuth } from '../store/auth';
import { useWs, useStartConversation, useStatus } from '../hooks/useWs';
import { useDebounced } from '../hooks/useDebounced';
import { Avatar, Modal, Spinner } from './ui';
import { ago, timeOf } from '../lib/format';
import { useChat } from '../store/chat';
import { getPrefs, setPrefs } from '../lib/prefs';
import { conversationTitle } from '../hooks/useWs';

function PeoplePicker({ people, selected, onToggle, max = 50 }) {
  const [q, setQ] = useState('');
  const list = people.filter((p) => p.name.toLowerCase().includes(q.toLowerCase()) || p.email?.toLowerCase().includes(q.toLowerCase()));
  return (
    <div>
      {selected.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {selected.map((id) => { const p = people.find((x) => x.id === id); return p && <button key={id} onClick={() => onToggle(id)} className="flex cursor-pointer items-center gap-1.5 rounded-full bg-brand/15 py-0.5 pl-1 pr-2.5 text-[13px] font-semibold text-brand"><Avatar user={p} size={20} />{p.name}<span aria-hidden>×</span></button>; })}
        </div>
      )}
      <input className="input mb-2" placeholder="Search people" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      <ul className="max-h-60 overflow-y-auto rounded-lg border border-line">
        {list.map((p) => {
          const on = selected.includes(p.id);
          return (
            <li key={p.id}>
              <button onClick={() => (on || selected.length < max) && onToggle(p.id)} className="flex w-full cursor-pointer items-center gap-3 px-3 py-2 text-left hover:bg-surface" aria-pressed={on}>
                <Avatar user={p} size={30} /><span className="min-w-0 flex-1"><span className="block truncate font-semibold">{p.name}</span><span className="block truncate text-[12.5px] text-mute">{p.email}</span></span>
                <span className={`flex h-5 w-5 items-center justify-center rounded-md border ${on ? 'border-brand bg-brand text-[#04201c]' : 'border-line'}`}>{on && <Check size={14} />}</span>
              </button>
            </li>
          );
        })}
        {!list.length && <li className="p-4 text-center text-mute">No one matches “{q}”.</li>}
      </ul>
    </div>
  );
}

function Confirm({ title, body, confirmLabel = 'Confirm', danger, onConfirm }) {
  const close = useUi((s) => s.closeModal);
  return (
    <Modal title={title} onClose={close} footer={<><button className="btn btn-ghost" onClick={close}>Cancel</button><button className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} onClick={() => { close(); onConfirm(); }}>{confirmLabel}</button></>}>
      <p className="text-mute">{body}</p>
    </Modal>
  );
}

function CreateChannel() {
  const { wid, data, me } = useWs();
  const close = useUi((s) => s.closeModal);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [topic, setTopic] = useState('');
  const [isPrivate, setPrivate] = useState(false);
  const [members, setMembers] = useState([]);
  const m = useMutation({
    mutationFn: () => api.post(`/workspaces/${wid}/channels`, { name, topic, isPrivate, members }).then((r) => r.data.channel),
    onSuccess: async (c) => { await qc.invalidateQueries({ queryKey: ['bootstrap', wid] }); close(); navigate(`/w/${wid}/c/${c.id}`); },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  return (
    <Modal title="Create a channel" onClose={close} footer={<><button className="btn btn-ghost" onClick={close}>Cancel</button><button className="btn btn-primary" disabled={!name.trim() || m.isPending} onClick={() => m.mutate()}>Create channel</button></>}>
      <div className="space-y-4">
        <div><label className="label" htmlFor="cn">Name</label>
          <div className="relative"><span className="absolute left-3 top-2.5 text-faint">{isPrivate ? <Lock size={16} /> : <Hash size={16} />}</span><input id="cn" className="input pl-9" value={name} onChange={(e) => setName(e.target.value.toLowerCase().replace(/\s+/g, '-'))} placeholder="e.g. design-review" maxLength={40} autoFocus /></div>
        </div>
        <div><label className="label" htmlFor="ct">Topic <span className="font-normal text-faint">(optional)</span></label><input id="ct" className="input" value={topic} onChange={(e) => setTopic(e.target.value)} maxLength={120} placeholder="What is this channel for?" /></div>
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-surface p-3">
          <input type="checkbox" className="mt-1 h-4 w-4 accent-[#5eead4]" checked={isPrivate} onChange={(e) => setPrivate(e.target.checked)} />
          <span><span className="block font-semibold">Make it private</span><span className="text-[13px] text-mute">Only people you add can see and join this channel.</span></span>
        </label>
        {isPrivate && <div><label className="label">Add people</label><PeoplePicker people={data.members.filter((x) => x.id !== me.id)} selected={members} onToggle={(id) => setMembers((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))} /></div>}
      </div>
    </Modal>
  );
}

function BrowseChannels() {
  const { wid, data, refetch } = useWs();
  const close = useUi((s) => s.closeModal);
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const list = data.channels.filter((c) => c.name.includes(q.toLowerCase()));
  const join = async (c) => { try { await api.post(`/channels/${c.id}/join`); await refetch(); close(); navigate(`/w/${wid}/c/${c.id}`); } catch (e) { toast(errMsg(e), 'error'); } };
  return (
    <Modal title="Browse channels" onClose={close} width="max-w-lg">
      <input className="input mb-3" placeholder="Search channels" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      <ul className="max-h-80 divide-y divide-line overflow-y-auto rounded-lg border border-line">
        {list.map((c) => (
          <li key={c.id} className="flex items-center gap-3 px-3 py-2.5">
            <span className="text-mute">{c.isPrivate ? <Lock size={16} /> : <Hash size={17} />}</span>
            <button className="min-w-0 flex-1 cursor-pointer text-left" onClick={() => { close(); navigate(`/w/${wid}/c/${c.id}`); }}>
              <span className="block truncate font-semibold">{c.name}</span><span className="block truncate text-[12.5px] text-mute">{c.members.length} members{c.topic ? ` · ${c.topic}` : ''}</span>
            </button>
            {c.joined ? <span className="text-[12.5px] font-semibold text-ok">Joined</span> : <button className="btn btn-outline !py-1" onClick={() => join(c)}>Join</button>}
          </li>
        ))}
        {!list.length && <li className="p-4 text-center text-mute">No channels match.</li>}
      </ul>
    </Modal>
  );
}

function NewConversation() {
  const { data, me } = useWs();
  const close = useUi((s) => s.closeModal);
  const start = useStartConversation();
  const [sel, setSel] = useState([]);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal title="New message" onClose={close} footer={<><button className="btn btn-ghost" onClick={close}>Cancel</button><button className="btn btn-primary" disabled={!sel.length || busy} onClick={async () => { setBusy(true); (await start(sel, name)) ? close() : setBusy(false); }}>{sel.length > 1 ? 'Start group chat' : 'Open conversation'}</button></>}>
      <PeoplePicker people={data.members.filter((m) => m.id !== me.id)} selected={sel} max={8} onToggle={(id) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))} />
      {sel.length > 1 && <input className="input mt-3" placeholder="Group name (optional)" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />}
    </Modal>
  );
}

function AddMembers({ channelId }) {
  const { data, refetch, channelsById } = useWs();
  const close = useUi((s) => s.closeModal);
  const [sel, setSel] = useState([]);
  const ch = channelsById[channelId];
  const people = data.members.filter((m) => !ch.members.includes(m.id));
  const add = useMutation({ mutationFn: () => api.post(`/channels/${channelId}/members`, { userIds: sel }), onSuccess: async () => { await refetch(); toast('People added', 'success'); close(); }, onError: (e) => toast(errMsg(e), 'error') });
  return (
    <Modal title={`Add people to #${ch.name}`} onClose={close} footer={<><button className="btn btn-ghost" onClick={close}>Cancel</button><button className="btn btn-primary" disabled={!sel.length || add.isPending} onClick={() => add.mutate()}>Add {sel.length || ''}</button></>}>
      {people.length ? <PeoplePicker people={people} selected={sel} onToggle={(id) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))} /> : <p className="text-mute">Everyone in the workspace is already in this channel.</p>}
    </Modal>
  );
}

function ForwardModal({ m }) {
  const { data, me, membersById } = useWs();
  const close = useUi((s) => s.closeModal);
  const send = useChat((s) => s.send);
  const [q, setQ] = useState('');
  const targets = [
    ...data.channels.filter((c) => c.joined).map((c) => ({ type: 'channel', id: c.id, label: `${c.isPrivate ? '🔒 ' : '# '}${c.name}` })),
    ...data.conversations.map((c) => ({ type: 'conversation', id: c.id, label: conversationTitle(c, membersById, me.id) })),
  ].filter((t) => t.label.toLowerCase().includes(q.toLowerCase()));
  const go = async (t) => {
    try { await send(t.type, t.id, { content: `↪ Forwarded from ${m.sender.name}:\n${m.content}`.trim(), attachments: m.attachments || [] }); toast(`Forwarded to ${t.label}`, 'success'); close(); }
    catch (e) { toast(e.message, 'error'); }
  };
  return (
    <Modal title="Forward message" onClose={close}>
      <blockquote className="mb-3 max-h-24 overflow-hidden rounded-lg border-l-2 border-brand bg-surface px-3 py-2 text-mute"><b className="text-ink">{m.sender.name}</b>: {m.content || 'Attachment'}</blockquote>
      <input className="input mb-2" placeholder="Search channels and people" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      <ul className="max-h-60 overflow-y-auto rounded-lg border border-line">
        {targets.map((t) => <li key={t.type + t.id}><button onClick={() => go(t)} className="w-full cursor-pointer px-3 py-2 text-left hover:bg-surface">{t.label}</button></li>)}
        {!targets.length && <li className="p-4 text-center text-mute">Nothing matches.</li>}
      </ul>
    </Modal>
  );
}

function Invite() {
  const { wid, data, refetch } = useWs();
  const close = useUi((s) => s.closeModal);
  const [email, setEmail] = useState('');
  const [copied, setCopied] = useState('');
  const code = data.workspace.inviteCode;
  const link = `${location.origin}/join/${code}`;
  const copy = (text, what) => { navigator.clipboard?.writeText(text); setCopied(what); setTimeout(() => setCopied(''), 1800); };
  const send = useMutation({ mutationFn: () => api.post(`/workspaces/${wid}/invite`, { email }), onSuccess: () => { toast(`Invite sent to ${email}`, 'success'); setEmail(''); }, onError: (e) => toast(errMsg(e), 'error') });
  const regen = useMutation({ mutationFn: () => api.post(`/workspaces/${wid}/invite-code/regenerate`), onSuccess: async () => { await refetch(); toast('Old invite links no longer work', 'success'); }, onError: (e) => toast(errMsg(e), 'error') });
  return (
    <Modal title={`Invite people to ${data.workspace.name}`} onClose={close}>
      <div className="space-y-5">
        <div>
          <label className="label">Invite link</label>
          <div className="flex gap-2"><input readOnly className="input font-mono text-[13px]" value={link} onFocus={(e) => e.target.select()} /><button className="btn btn-outline shrink-0" onClick={() => copy(link, 'link')}>{copied === 'link' ? <Check size={16} /> : <Copy size={16} />}{copied === 'link' ? 'Copied' : 'Copy'}</button></div>
          <div className="mt-2 flex items-center justify-between text-[13px] text-mute"><span>Code: <b className="font-mono text-ink">{code}</b> <button className="ml-1 cursor-pointer underline" onClick={() => copy(code, 'code')}>{copied === 'code' ? 'copied' : 'copy'}</button></span>
            <button className="flex cursor-pointer items-center gap-1.5 hover:text-ink" onClick={() => regen.mutate()} disabled={regen.isPending}><RefreshCw size={13} /> Reset link</button></div>
        </div>
        <form onSubmit={(e) => { e.preventDefault(); email && send.mutate(); }}>
          <label className="label" htmlFor="ie">Or send an email invite</label>
          <div className="flex gap-2"><input id="ie" className="input" type="email" placeholder="teammate@company.com" value={email} onChange={(e) => setEmail(e.target.value)} /><button className="btn btn-primary shrink-0" disabled={!email || send.isPending}>Send invite</button></div>
        </form>
      </div>
    </Modal>
  );
}

function OwnerZone() {
  const { wid, data, me } = useWs();
  const close = useUi((s) => s.closeModal);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [newOwner, setNewOwner] = useState('');
  const [confirm, setConfirm] = useState('');
  const others = data.members.filter((m) => m.id !== me.id);
  const transfer = async () => { try { await api.post(`/workspaces/${wid}/transfer`, { userId: newOwner }); toast('Ownership transferred', 'success'); close(); } catch (e) { toast(errMsg(e), 'error'); } };
  const remove = async () => { try { await api.delete(`/workspaces/${wid}`, { data: { confirmName: confirm } }); localStorage.removeItem('cs:lastWs'); qc.invalidateQueries({ queryKey: ['workspaces'] }); close(); navigate('/?all'); } catch (e) { toast(errMsg(e), 'error'); } };
  return (
    <div className="space-y-4 rounded-xl border border-danger/30 p-4">
      <h3 className="font-bold text-danger">Owner actions</h3>
      <div>
        <label className="label" htmlFor="to">Transfer ownership</label>
        <div className="flex gap-2"><select id="to" className="input" value={newOwner} onChange={(e) => setNewOwner(e.target.value)}><option value="">Choose a member</option>{others.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select><button className="btn btn-outline shrink-0" disabled={!newOwner} onClick={transfer}>Transfer</button></div>
      </div>
      <div>
        <label className="label" htmlFor="dn">Delete workspace. Type <b className="text-ink">{data.workspace.name}</b> to confirm</label>
        <div className="flex gap-2"><input id="dn" className="input" value={confirm} onChange={(e) => setConfirm(e.target.value)} /><button className="btn btn-danger shrink-0" disabled={confirm.trim() !== data.workspace.name} onClick={remove}>Delete forever</button></div>
        <p className="mt-1.5 text-[12.5px] text-mute">Permanently deletes every channel, message and file reference. This cannot be undone.</p>
      </div>
    </div>
  );
}

function WorkspaceSettings() {
  const { wid, data, refetch } = useWs();
  const close = useUi((s) => s.closeModal);
  const navigate = useNavigate();
  const [name, setName] = useState(data.workspace.name);
  const [description, setDescription] = useState(data.workspace.description || '');
  const save = useMutation({ mutationFn: () => api.patch(`/workspaces/${wid}`, { name, description }), onSuccess: async () => { await refetch(); toast('Workspace updated', 'success'); close(); }, onError: (e) => toast(errMsg(e), 'error') });
  return (
    <Modal title="Workspace settings" onClose={close} footer={<><button className="btn btn-ghost" onClick={close}>Cancel</button><button className="btn btn-primary" disabled={name.trim().length < 2 || save.isPending} onClick={() => save.mutate()}>Save changes</button></>}>
      <div className="space-y-4">
        <div><label className="label" htmlFor="wn">Name</label><input id="wn" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoFocus /></div>
        <div><label className="label" htmlFor="wd">Description</label><textarea id="wd" className="input min-h-20" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={300} /></div>
        <button className="flex cursor-pointer items-center gap-2 text-brand hover:underline" onClick={() => { close(); navigate(`/w/${wid}/admin`); }}><Users size={15} /> Manage members and roles in the admin dashboard</button>
        {data.workspace.role === 'owner' && <OwnerZone />}
      </div>
    </Modal>
  );
}

function LeaveWorkspace() {
  const { wid, me, data } = useWs();
  const close = useUi((s) => s.closeModal);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const leave = async () => { try { await api.delete(`/workspaces/${wid}/members/${me.id}`); localStorage.removeItem('cs:lastWs'); qc.invalidateQueries({ queryKey: ['workspaces'] }); close(); navigate('/?all'); } catch (e) { toast(errMsg(e), 'error'); close(); } };
  return <Modal title={`Leave ${data.workspace.name}?`} onClose={close} footer={<><button className="btn btn-ghost" onClick={close}>Stay</button><button className="btn btn-danger" onClick={leave}>Leave workspace</button></>}><p className="text-mute">You will lose access to its channels and conversations until someone invites you again.</p></Modal>;
}

function deviceName(ua = '') {
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /Windows/.test(ua) ? 'Windows' : /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'Unknown OS';
  return { label: `${browser} on ${os}`, mobile: /iPhone|Android|iPad/.test(ua) };
}

function Profile() {
  const close = useUi((s) => s.closeModal);
  const { user, setUser } = useAuth();
  const qc = useQueryClient();
  const [name, setName] = useState(user.name);
  const [statusText, setStatusText] = useState(user.statusText || '');
  const [uploading, setUploading] = useState(false);
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: () => api.get('/auth/sessions').then((r) => r.data.sessions) });
  const save = useMutation({ mutationFn: (body) => api.patch('/auth/me', body).then((r) => r.data.user), onSuccess: (u) => { setUser(u); qc.invalidateQueries({ queryKey: ['bootstrap'] }); toast('Profile saved', 'success'); }, onError: (e) => toast(errMsg(e), 'error') });
  const revoke = useMutation({ mutationFn: (id) => api.delete(`/auth/sessions/${id}`), onSuccess: () => { sessions.refetch(); toast('Device signed out', 'success'); } });
  const resend = useMutation({ mutationFn: () => api.post('/auth/resend-verification'), onSuccess: () => toast('Verification email sent', 'success'), onError: (e) => toast(errMsg(e), 'error') });
  const changeAvatar = async (file) => {
    if (!file) return;
    setUploading(true);
    try { const body = new FormData(); body.append('file', file); const { data } = await api.post('/uploads', body); if (!data.mime.startsWith('image/')) throw new Error('Choose an image'); await save.mutateAsync({ avatar: data.url }); }
    catch (e) { toast(errMsg(e), 'error'); } finally { setUploading(false); }
  };
  return (
    <Modal title="Your profile" onClose={close} width="max-w-lg">
      <div className="space-y-6">
        {!user.emailVerified && (
          <div className="flex items-center gap-3 rounded-xl border border-amber/30 bg-amber/10 p-3 text-[13.5px]"><MailCheck size={18} className="shrink-0 text-amber" /><span className="flex-1">Your email is not verified yet.</span><button className="btn btn-outline !py-1" onClick={() => resend.mutate()} disabled={resend.isPending}>Resend link</button></div>
        )}
        <div className="flex items-center gap-4">
          <label className="group relative cursor-pointer" title="Change photo"><Avatar user={user} size={72} /><span className="absolute inset-0 flex items-center justify-center rounded-[28%] bg-black/55 opacity-0 transition group-hover:opacity-100">{uploading ? <Spinner /> : <Camera size={20} />}</span><input type="file" accept="image/*" hidden onChange={(e) => changeAvatar(e.target.files[0])} /></label>
          <div className="text-[13.5px] text-mute"><p className="font-bold text-ink">{user.email}</p><p>Click your photo to change it.</p></div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div><label className="label" htmlFor="pn">Display name</label><input id="pn" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={50} /></div>
          <div><label className="label" htmlFor="ps">Status message</label><input id="ps" className="input" value={statusText} onChange={(e) => setStatusText(e.target.value)} maxLength={80} placeholder="In a meeting" /></div>
        </div>
        <button className="btn btn-primary" disabled={save.isPending || name.trim().length < 2 || (name === user.name && statusText === (user.statusText || ''))} onClick={() => save.mutate({ name, statusText })}>Save profile</button>
        <NotificationPrefs />
        <div>
          <h3 className="mb-2 font-bold">Signed-in devices</h3>
          {sessions.isLoading ? <Spinner /> : (
            <ul className="divide-y divide-line rounded-xl border border-line">
              {sessions.data?.map((s) => { const d = deviceName(s.userAgent); const Icon = d.mobile ? Smartphone : Laptop; return (
                <li key={s.id} className="flex items-center gap-3 p-3">
                  <Icon size={20} className="shrink-0 text-mute" />
                  <div className="min-w-0 flex-1 leading-tight"><p className="font-semibold">{d.label} {s.current && <span className="ml-1 rounded bg-brand/15 px-1.5 text-[11.5px] text-brand">This device</span>}</p><p className="text-[12.5px] text-mute">Active {ago(s.lastUsedAt)}{s.ip ? ` · ${s.ip}` : ''}</p></div>
                  {!s.current && <button className="btn btn-outline !py-1" onClick={() => revoke.mutate(s.id)}>Sign out</button>}
                </li>); })}
            </ul>
          )}
        </div>
        <Security onDeleted={close} />
      </div>
    </Modal>
  );
}

function NotificationPrefs() {
  const [prefs, setP] = useState(getPrefs());
  const supported = typeof Notification !== 'undefined';
  const update = (patch) => { setPrefs(patch); setP(getPrefs()); };
  const toggleDesktop = async (on) => {
    if (on && supported && Notification.permission !== 'granted') {
      const r = await Notification.requestPermission();
      if (r !== 'granted') { toast('Your browser blocked notifications. Allow them in site settings.', 'error'); return; }
    }
    update({ desktop: on });
  };
  return (
    <div>
      <h3 className="mb-2 font-bold">Notifications</h3>
      <div className="space-y-2 rounded-xl border border-line p-3">
        <label className="flex cursor-pointer items-center justify-between gap-3"><span><span className="block font-semibold">Desktop notifications</span><span className="text-[12.5px] text-mute">For direct messages and mentions while this tab is in the background</span></span><input type="checkbox" className="h-4 w-4 accent-[#5eead4]" disabled={!supported} checked={prefs.desktop} onChange={(e) => toggleDesktop(e.target.checked)} /></label>
        <label className="flex cursor-pointer items-center justify-between gap-3"><span className="font-semibold">Play a sound</span><input type="checkbox" className="h-4 w-4 accent-[#5eead4]" checked={prefs.sound} onChange={(e) => update({ sound: e.target.checked })} /></label>
        <p className="text-[12.5px] text-mute">Mute individual channels and chats from their details panel.</p>
      </div>
    </div>
  );
}

function Security({ onDeleted }) {
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [delPw, setDelPw] = useState('');
  const [open, setOpen] = useState(false);
  const change = useMutation({ mutationFn: () => api.post('/auth/change-password', { currentPassword: cur, newPassword: next }), onSuccess: (r) => { toast(r.data.message, 'success'); setCur(''); setNext(''); }, onError: (e) => toast(errMsg(e), 'error') });
  const del = useMutation({ mutationFn: () => api.delete('/auth/me', { data: { password: delPw } }), onSuccess: () => { useAuth.getState().clear(); onDeleted(); }, onError: (e) => toast(errMsg(e), 'error') });
  return (
    <div className="space-y-4">
      <div>
        <h3 className="mb-2 font-bold">Change password</h3>
        <div className="grid gap-2 sm:grid-cols-2"><input className="input" type="password" autoComplete="current-password" placeholder="Current password" value={cur} onChange={(e) => setCur(e.target.value)} /><input className="input" type="password" autoComplete="new-password" placeholder="New password (8+ chars, with a number)" value={next} onChange={(e) => setNext(e.target.value)} /></div>
        <button className="btn btn-outline mt-2" disabled={!cur || next.length < 8 || change.isPending} onClick={() => change.mutate()}>Update password</button>
      </div>
      <div className="rounded-xl border border-danger/30 p-3">
        {!open ? <button className="cursor-pointer text-[13.5px] font-semibold text-danger hover:underline" onClick={() => setOpen(true)}>Delete my account…</button> : (
          <div className="space-y-2">
            <p className="text-[13.5px] text-mute">This removes you from every workspace. Your past messages stay but show as “Deleted user”. This cannot be undone.</p>
            <div className="flex gap-2"><input className="input" type="password" placeholder="Confirm with your password" value={delPw} onChange={(e) => setDelPw(e.target.value)} /><button className="btn btn-danger shrink-0" disabled={!delPw || del.isPending} onClick={() => del.mutate()}>Delete account</button></div>
          </div>
        )}
      </div>
    </div>
  );
}

function highlight(text, q) {
  if (!q) return text;
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return text;
  return <>{text.slice(Math.max(0, i - 40), i)}<mark className="rounded bg-brand/25 px-0.5 text-ink">{text.slice(i, i + q.length)}</mark>{text.slice(i + q.length, i + q.length + 100)}</>;
}

function SearchModal() {
  const { wid, data, me } = useWs();
  const close = useUi((s) => s.closeModal);
  const navigate = useNavigate();
  const startDm = useStartConversation();
  const [q, setQ] = useState('');
  const [tab, setTab] = useState('all');
  const [filters, setFilters] = useState({ sender: '', from: '', to: '', hasFile: false, channel: '' });
  const dq = useDebounced(q.trim());
  const hasFilter = filters.sender || filters.from || filters.to || filters.hasFile || filters.channel;
  const enabled = dq.length >= 2 || !!hasFilter;
  const res = useQuery({
    queryKey: ['search', wid, dq, tab, filters], enabled, staleTime: 5000,
    queryFn: () => api.get(`/workspaces/${wid}/search`, { params: { q: dq, type: tab === 'people' ? 'users' : tab, ...filters, hasFile: filters.hasFile || undefined, sender: filters.sender || undefined, channel: filters.channel || undefined, from: filters.from || undefined, to: filters.to || undefined } }).then((r) => r.data),
  });
  const go = (m) => { close(); navigate(`/w/${wid}/${m.roomType === 'channel' ? 'c' : 'd'}/${m.roomId}?m=${m.id}`); };
  const out = res.data;
  const empty = enabled && out && !res.isFetching && !out.messages.length && !out.users.length && !out.channels.length;
  const joined = data.channels.filter((c) => c.joined);
  return (
    <Modal title="Search" onClose={close} width="max-w-2xl">
      <div className="relative"><SearchIcon size={17} className="absolute left-3 top-3 text-faint" /><input className="input pl-10" placeholder="Search messages, files, people and channels" value={q} onChange={(e) => setQ(e.target.value)} autoFocus /></div>
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {[['all', 'All'], ['messages', 'Messages'], ['people', 'People'], ['channels', 'Channels']].map(([k, l]) => <button key={k} onClick={() => setTab(k)} className={`cursor-pointer rounded-full px-3 py-1 text-[13px] font-semibold transition ${tab === k ? 'bg-brand text-[#04201c]' : 'bg-raised text-mute hover:text-ink'}`}>{l}</button>)}
      </div>
      {(tab === 'all' || tab === 'messages') && (
        <div className="mt-3 grid gap-2 sm:grid-cols-4">
          <select className="input !py-1.5 text-[13px]" value={filters.sender} onChange={(e) => setFilters({ ...filters, sender: e.target.value })} aria-label="From person"><option value="">Anyone</option>{data.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
          <select className="input !py-1.5 text-[13px]" value={filters.channel} onChange={(e) => setFilters({ ...filters, channel: e.target.value })} aria-label="In channel"><option value="">Any channel</option>{joined.map((c) => <option key={c.id} value={c.id}>#{c.name}</option>)}</select>
          <input type="date" className="input !py-1.5 text-[13px]" value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value })} aria-label="After date" />
          <input type="date" className="input !py-1.5 text-[13px]" value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value })} aria-label="Before date" />
          <label className="flex cursor-pointer items-center gap-2 text-[13px] text-mute sm:col-span-4"><input type="checkbox" className="accent-[#5eead4]" checked={filters.hasFile} onChange={(e) => setFilters({ ...filters, hasFile: e.target.checked })} /> Only messages with files</label>
        </div>
      )}
      <div className="mt-4 max-h-[46vh] overflow-y-auto">
        {!enabled && <p className="py-6 text-center text-mute">Type at least two characters, or use a filter. Press <kbd className="rounded border border-line px-1.5">Esc</kbd> to close.</p>}
        {enabled && res.isFetching && !out && <div className="flex justify-center py-6"><Spinner /></div>}
        {empty && <p className="py-6 text-center text-mute">No results for “{dq}”. Try a different word, or loosen the filters.</p>}
        {out?.channels.length > 0 && <section className="mb-3"><h3 className="mb-1 px-1 text-[12.5px] font-bold text-mute">Channels</h3>{out.channels.map((c) => <button key={c.id} onClick={() => { close(); navigate(`/w/${wid}/c/${c.id}`); }} className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 py-2 text-left hover:bg-surface">{c.isPrivate ? <Lock size={15} /> : <Hash size={16} />}<span className="font-semibold">{c.name}</span><span className="truncate text-[12.5px] text-mute">{c.topic}</span></button>)}</section>}
        {out?.users.length > 0 && <section className="mb-3"><h3 className="mb-1 px-1 text-[12.5px] font-bold text-mute">People</h3>{out.users.map((u) => <button key={u.id} onClick={async () => { if (u.id === me.id) return; if (await startDm([u.id])) close(); }} className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-surface"><Avatar user={u} size={28} /><span className="font-semibold">{u.name}</span><span className="text-[12.5px] text-mute">{u.email}</span></button>)}</section>}
        {out?.messages.length > 0 && <section><h3 className="mb-1 px-1 text-[12.5px] font-bold text-mute">Messages</h3>{out.messages.map((m) => (
          <button key={m.id} onClick={() => go(m)} className="flex w-full cursor-pointer gap-3 rounded-lg px-2 py-2 text-left hover:bg-surface">
            <Avatar user={m.sender} size={30} />
            <span className="min-w-0 flex-1"><span className="flex items-baseline gap-2"><b>{m.sender.name}</b><span className="text-[12.5px] text-mute">{m.roomLabel} · {new Date(m.createdAt).toLocaleDateString()} {timeOf(m.createdAt)}</span></span>
              <span className="block truncate text-mute">{highlight(m.content, dq)}</span>
              {m.attachments?.map((a) => <span key={a.url} className="mt-0.5 inline-flex items-center gap-1 text-[12.5px] text-brand"><FileText size={13} />{a.name}</span>)}</span>
          </button>))}</section>}
      </div>
    </Modal>
  );
}

export default function Modals() {
  const modal = useUi((s) => s.modal);
  if (!modal) return null;
  const p = modal.props;
  switch (modal.name) {
    case 'confirm': return <Confirm {...p} />;
    case 'forward': return <ForwardModal {...p} />;
    case 'createChannel': return <CreateChannel />;
    case 'browseChannels': return <BrowseChannels />;
    case 'newConversation': return <NewConversation />;
    case 'addMembers': return <AddMembers {...p} />;
    case 'invite': return <Invite />;
    case 'workspaceSettings': return <WorkspaceSettings />;
    case 'leaveWorkspace': return <LeaveWorkspace />;
    case 'profile': return <Profile />;
    case 'search': return <SearchModal />;
    default: return null;
  }
}
