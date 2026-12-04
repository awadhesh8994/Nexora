import { NavLink, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Bell, ChevronDown, Hash, Lock, LogOut, Plus, Search, Settings, ShieldCheck, UserPlus, Users, Compass, ArrowLeftRight } from 'lucide-react';
import { api } from '../lib/api';
import { useWs, useStatus, conversationTitle } from '../hooks/useWs';
import { useChat, roomKey } from '../store/chat';
import { useUi } from '../store/ui';
import { useAuth } from '../store/auth';
import { getSocket } from '../socket';
import { Avatar, MenuItem, Popover, STATUS } from './ui';

const Badge = ({ n, mention }) => n > 0 ? <span className={`ml-auto min-w-5 rounded-full px-1.5 text-center text-[11.5px] font-bold ${mention ? 'bg-amber text-[#2a1b00]' : 'bg-brand text-[#04201c]'}`}>{n > 99 ? '99+' : n}</span> : null;

const rowCls = ({ isActive }) => `group flex items-center gap-2 rounded-lg px-2.5 py-1.5 transition ${isActive ? 'bg-raised text-ink' : 'text-mute hover:bg-surface hover:text-ink'}`;

function ChannelRow({ c }) {
  const unread = useChat((s) => s.unread[roomKey('channel', c.id)] || 0);
  const muted = useAuth((s) => s.user.mutedRooms?.includes(roomKey('channel', c.id)));
  const { wid } = useWs();
  return (
    <NavLink to={`/w/${wid}/c/${c.id}`} className={rowCls}>
      {c.isPrivate ? <Lock size={15} className="shrink-0" /> : <Hash size={16} className="shrink-0" />}
      <span className={`truncate ${unread && !muted ? 'font-bold text-ink' : ''} ${muted ? 'opacity-50' : ''}`}>{c.name}</span>
      {muted ? (unread > 0 && <span className="ml-auto h-2 w-2 rounded-full bg-faint" />) : <Badge n={unread} />}
    </NavLink>
  );
}

function DmRow({ c }) {
  const { wid, membersById, me } = useWs();
  const unread = useChat((s) => s.unread[roomKey('conversation', c.id)] || 0);
  const muted = useAuth((s) => s.user.mutedRooms?.includes(roomKey('conversation', c.id)));
  const other = c.isGroup ? null : membersById[c.participants.find((p) => p.user !== me.id)?.user] || membersById[me.id];
  const status = useStatus(other?.id);
  return (
    <NavLink to={`/w/${wid}/d/${c.id}`} className={rowCls}>
      {other ? <Avatar user={other} size={22} status={status} /> : <span className="flex h-[22px] w-[22px] items-center justify-center rounded-md bg-raised text-mute"><Users size={13} /></span>}
      <span className={`truncate ${unread && !muted ? 'font-bold text-ink' : ''} ${muted ? 'opacity-50' : ''}`}>{conversationTitle(c, membersById, me.id)}</span>
      {muted ? (unread > 0 && <span className="ml-auto h-2 w-2 rounded-full bg-faint" />) : <Badge n={unread} />}
    </NavLink>
  );
}

function SelfCard() {
  const { me: _m, membersById } = useWs();
  const user = useAuth((s) => s.user);
  const openModal = useUi((s) => s.openModal);
  const navigate = useNavigate();
  const status = useStatus(user.id);
  const setStatus = (s) => getSocket().emit('presence:set', { status: s });
  const logout = async () => { await api.post('/auth/logout').catch(() => {}); useAuth.getState().clear(); navigate('/login'); };
  return (
    <div className="flex items-center gap-2.5 border-t border-line p-3">
      <Popover up trigger={({ toggle }) => (
        <button onClick={toggle} className="flex cursor-pointer items-center gap-2.5 rounded-lg p-1 pr-2 text-left transition hover:bg-surface">
          <Avatar user={user} size={34} status={status === 'offline' ? 'online' : status} />
          <span className="min-w-0 leading-tight">
            <span className="block max-w-[130px] truncate font-bold">{user.name}</span>
            <span className="block max-w-[130px] truncate text-[12px] text-mute">{user.statusText || STATUS[status === 'offline' ? 'online' : status].label}</span>
          </span>
        </button>
      )}>
        {(close) => (<>
          {['online', 'away', 'busy'].map((s) => (
            <MenuItem key={s} onClick={() => { setStatus(s); close(); }}><span className={`h-2.5 w-2.5 rounded-full ${STATUS[s].color}`} />{STATUS[s].label}</MenuItem>
          ))}
          <div className="my-1 border-t border-line" />
          <MenuItem icon={Settings} onClick={() => { openModal('profile'); close(); }}>Profile and sessions</MenuItem>
          <MenuItem icon={LogOut} danger onClick={logout}>Sign out</MenuItem>
        </>)}
      </Popover>
      <div className="ml-auto flex gap-0.5">
        <button className="icon-btn" aria-label="Profile settings" onClick={() => openModal('profile')}><Settings size={17} /></button>
      </div>
    </div>
  );
}

export default function Sidebar() {
  const { wid, data, isAdmin } = useWs();
  const navigate = useNavigate();
  const { openModal, sidebarOpen, setSidebar } = useUi();
  const { data: notif } = useQuery({ queryKey: ['notifications', wid], queryFn: () => api.get('/notifications', { params: { workspace: wid } }).then((r) => r.data) });
  const joined = data.channels.filter((c) => c.joined);

  return (
    <>
      {sidebarOpen && <div className="fixed inset-0 z-30 bg-black/50 lg:hidden" onClick={() => setSidebar(false)} />}
      <nav className={`fixed inset-y-0 left-0 z-40 flex w-72 shrink-0 flex-col border-r border-line bg-panel transition-transform lg:static lg:translate-x-0 ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}`} aria-label="Workspace navigation">
        <div className="flex items-center gap-1 border-b border-line p-3">
          <Popover trigger={({ toggle }) => (
            <button onClick={toggle} className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-lg p-1.5 text-left transition hover:bg-surface">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand font-extrabold text-[#04201c]">{data.workspace.name[0]?.toUpperCase()}</span>
              <span className="truncate font-extrabold tracking-tight">{data.workspace.name}</span>
              <ChevronDown size={16} className="shrink-0 text-mute" />
            </button>
          )}>
            {(close) => (<>
              {isAdmin && <MenuItem icon={UserPlus} onClick={() => { openModal('invite'); close(); }}>Invite people</MenuItem>}
              {isAdmin && <MenuItem icon={Settings} onClick={() => { openModal('workspaceSettings'); close(); }}>Workspace settings</MenuItem>}
              {isAdmin && <MenuItem icon={ShieldCheck} onClick={() => { navigate(`/w/${wid}/admin`); close(); }}>Admin dashboard</MenuItem>}
              <MenuItem icon={ArrowLeftRight} onClick={() => { navigate('/?all'); close(); }}>Switch workspace</MenuItem>
              <MenuItem icon={LogOut} danger onClick={() => { openModal('leaveWorkspace'); close(); }}>Leave workspace</MenuItem>
            </>)}
          </Popover>
        </div>

        <div className="space-y-0.5 p-3 pb-1">
          <button onClick={() => openModal('search')} className="flex w-full cursor-pointer items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-left text-faint transition hover:border-faint">
            <Search size={15} /> <span>Search</span><kbd className="ml-auto rounded border border-line px-1.5 text-[11px]">Ctrl K</kbd>
          </button>
          <NavLink to={`/w/${wid}/activity`} className={({ isActive }) => `mt-2 ${rowCls({ isActive })}`}>
            <Bell size={16} /> Mentions &amp; activity <Badge n={notif?.unread || 0} mention />
          </NavLink>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
          <div className="mb-1 mt-4 flex items-center justify-between pl-2.5 pr-1 text-[13px] font-bold text-mute">
            Channels
            <span className="flex">
              <button className="icon-btn !h-6 !w-6" onClick={() => openModal('browseChannels')} aria-label="Browse channels" title="Browse channels"><Compass size={15} /></button>
              <button className="icon-btn !h-6 !w-6" onClick={() => openModal('createChannel')} aria-label="Create channel" title="Create channel"><Plus size={16} /></button>
            </span>
          </div>
          <div className="space-y-0.5">{joined.map((c) => <ChannelRow key={c.id} c={c} />)}</div>

          <div className="mb-1 mt-5 flex items-center justify-between pl-2.5 pr-1 text-[13px] font-bold text-mute">
            Direct messages
            <button className="icon-btn !h-6 !w-6" onClick={() => openModal('newConversation')} aria-label="New message" title="New message"><Plus size={16} /></button>
          </div>
          <div className="space-y-0.5">
            {data.conversations.map((c) => <DmRow key={c.id} c={c} />)}
            {!data.conversations.length && <button onClick={() => openModal('newConversation')} className="w-full cursor-pointer rounded-lg px-2.5 py-1.5 text-left text-faint hover:text-ink">Start a conversation</button>}
          </div>
        </div>
        <SelfCard />
      </nav>
    </>
  );
}
