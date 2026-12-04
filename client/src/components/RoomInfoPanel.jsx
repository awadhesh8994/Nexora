import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { BellOff, Bell, Hash, Lock, LogOut, Trash2, UserPlus, X } from 'lucide-react';
import { useAuth } from '../store/auth';
import { useNavigate } from 'react-router-dom';
import { api, errMsg } from '../lib/api';
import { useWs, useStatus, useStartConversation, conversationTitle } from '../hooks/useWs';
import { useUi, toast } from '../store/ui';
import { useChat } from '../store/chat';
import { Avatar, Spinner, STATUS } from './ui';
import MessageItem from './MessageItem';

function MemberRow({ m, canRemove, onRemove }) {
  const { me } = useWs();
  const status = useStatus(m.id);
  const startDm = useStartConversation();
  return (
    <li className="group flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-surface">
      <button className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left" onClick={() => m.id !== me.id && startDm([m.id])} title={m.id === me.id ? 'This is you' : `Message ${m.name}`}>
        <Avatar user={m} size={34} status={status} />
        <span className="min-w-0 leading-tight">
          <span className="block truncate font-semibold">{m.name}{m.id === me.id && <span className="ml-1 text-mute">(you)</span>}</span>
          <span className="block truncate text-[12.5px] text-mute">{m.statusText || STATUS[status].label}</span>
        </span>
      </button>
      {canRemove && <button className="icon-btn !h-7 !w-7 opacity-0 hover:!text-danger group-hover:opacity-100" onClick={onRemove} aria-label={`Remove ${m.name}`}><X size={15} /></button>}
    </li>
  );
}

export default function RoomInfoPanel({ roomType, roomId, tab: initial = 'about' }) {
  const { wid, data, me, isAdmin, channelsById, convosById, membersById, refetch } = useWs();
  const { closePanel, openModal } = useUi();
  const navigate = useNavigate();
  const [tab, setTab] = useState(initial);
  useEffect(() => setTab(initial), [initial]);
  const room = roomType === 'channel' ? channelsById[roomId] : convosById[roomId];
  const [topic, setTopic] = useState(room?.topic || '');
  const [description, setDescription] = useState(room?.description || '');
  useEffect(() => { setTopic(room?.topic || ''); setDescription(room?.description || ''); }, [room?.topic, room?.description]);

  const pins = useQuery({ queryKey: ['pins', roomType, roomId], enabled: tab === 'pinned', staleTime: 0, queryFn: () => api.get(`/rooms/${roomType}/${roomId}/pins`).then((r) => r.data.messages) });
  const pinSignal = useChat((s) => s.rooms[`${roomType}:${roomId}`]?.messages.filter((m) => m.pinned).length);
  useEffect(() => { if (tab === 'pinned') pins.refetch(); }, [pinSignal]); // eslint-disable-line

  const save = useMutation({ mutationFn: () => api.patch(`/channels/${roomId}`, { topic, description }), onSuccess: () => { toast('Channel updated', 'success'); refetch(); }, onError: (e) => toast(errMsg(e), 'error') });
  const leave = useMutation({ mutationFn: () => api.post(`/channels/${roomId}/leave`), onSuccess: async () => { await refetch(); navigate(`/w/${wid}`); }, onError: (e) => toast(errMsg(e), 'error') });
  const removeMember = (uid) => api.delete(`/channels/${roomId}/members/${uid}`).then(refetch).catch((e) => toast(errMsg(e), 'error'));

  const authUser = useAuth((s) => s.user);
  const setUser = useAuth((s) => s.setUser);
  const mutedNow = authUser.mutedRooms?.includes(`${roomType}:${roomId}`);
  const toggleMute = () => api.put('/auth/mute', { roomType, roomId, muted: !mutedNow }).then((r) => { setUser(r.data.user); toast(mutedNow ? 'Notifications on' : 'Muted. Mentions still appear in Activity.', 'success'); }).catch((e) => toast(errMsg(e), 'error'));

  if (!room) return null;
  const ids = roomType === 'channel' ? room.members : room.participants.map((p) => p.user);
  const members = ids.map((id) => membersById[id]).filter(Boolean);
  const isChannel = roomType === 'channel';
  const title = isChannel ? `# ${room.name}` : conversationTitle(room, membersById, me.id);
  const tabs = [['about', 'About'], ['members', `Members ${members.length}`], ['pinned', 'Pinned']];
  const canEdit = isChannel && room.joined;

  return (
    <>
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-line px-4">
        <h2 className="truncate font-extrabold">{title}</h2>
        <button className="icon-btn" onClick={closePanel} aria-label="Close panel"><X size={18} /></button>
      </header>
      <div className="flex gap-1 border-b border-line px-3 pt-2" role="tablist">
        {tabs.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`cursor-pointer border-b-2 px-3 pb-2 pt-1 text-[13.5px] font-semibold transition ${tab === k ? 'border-brand text-ink' : 'border-transparent text-mute hover:text-ink'}`}>{label}</button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {tab === 'about' && <button className="btn btn-outline mb-5 w-full justify-start" onClick={toggleMute}>{mutedNow ? <><Bell size={16} /> Unmute notifications</> : <><BellOff size={16} /> Mute notifications</>}</button>}
        {tab === 'about' && (isChannel ? (
          <div className="space-y-5">
            <div>
              <label className="label" htmlFor="topic">Topic</label>
              <input id="topic" className="input" value={topic} onChange={(e) => setTopic(e.target.value)} disabled={!canEdit && !isAdmin} placeholder="What is this channel about?" maxLength={120} />
            </div>
            <div>
              <label className="label" htmlFor="desc">Description</label>
              <textarea id="desc" className="input min-h-24 resize-y" value={description} onChange={(e) => setDescription(e.target.value)} disabled={!canEdit && !isAdmin} placeholder="Add details, links or guidelines" maxLength={500} />
            </div>
            {(canEdit || isAdmin) && <button className="btn btn-primary" onClick={() => save.mutate()} disabled={save.isPending || (topic === room.topic && description === room.description)}>Save changes</button>}
            <dl className="space-y-1.5 rounded-xl border border-line bg-surface p-3 text-[13.5px]">
              <div className="flex justify-between"><dt className="text-mute">Visibility</dt><dd className="flex items-center gap-1.5 font-semibold">{room.isPrivate ? <><Lock size={13} /> Private</> : <><Hash size={13} /> Public</>}</dd></div>
              <div className="flex justify-between"><dt className="text-mute">Created by</dt><dd className="font-semibold">{membersById[room.createdBy]?.name || 'Unknown'}</dd></div>
            </dl>
            <div className="flex flex-col gap-2">
              {room.joined && !(room.isDefault && room.name === 'general') && <button className="btn btn-outline justify-start" onClick={() => openModal('confirm', { title: `Leave #${room.name}?`, body: room.isPrivate ? 'You will need to be added again to rejoin this private channel.' : 'You can rejoin any time.', confirmLabel: 'Leave channel', danger: true, onConfirm: () => leave.mutate() })}><LogOut size={16} /> Leave channel</button>}
              {!room.isDefault && (isAdmin || room.createdBy === me.id) && <button className="btn btn-danger justify-start" onClick={() => openModal('confirm', { title: `Delete #${room.name}?`, body: 'All messages in this channel will be permanently deleted.', confirmLabel: 'Delete channel', danger: true, onConfirm: () => api.delete(`/channels/${roomId}`).then(() => navigate(`/w/${wid}`)).catch((e) => toast(errMsg(e), 'error')) })}><Trash2 size={16} /> Delete channel</button>}
            </div>
          </div>
        ) : (
          <p className="text-mute">{room.isGroup ? 'A group conversation.' : 'A private conversation between you and one other person.'} Only the people in it can read these messages.</p>
        ))}

        {tab === 'members' && (
          <>
            {isChannel && room.joined && <button className="mb-3 flex w-full cursor-pointer items-center gap-3 rounded-lg px-2 py-2 font-semibold text-brand hover:bg-surface" onClick={() => openModal('addMembers', { channelId: roomId })}><span className="flex h-[34px] w-[34px] items-center justify-center rounded-[28%] bg-brand/15"><UserPlus size={17} /></span> Add people</button>}
            <ul>{members.map((m) => <MemberRow key={m.id} m={m} canRemove={isChannel && isAdmin && m.id !== me.id && room.joined} onRemove={() => removeMember(m.id)} />)}</ul>
          </>
        )}

        {tab === 'pinned' && (pins.isLoading ? <Spinner /> : pins.data?.length ? (
          <div className="-mx-4 space-y-1">{pins.data.map((m) => <MessageItem key={m.id} m={m} grouped={false} inThread />)}</div>
        ) : <p className="text-mute">Nothing is pinned yet. Hover over a message and choose the pin to keep important things easy to find.</p>)}
      </div>
    </>
  );
}
