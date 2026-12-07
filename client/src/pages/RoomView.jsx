import { useEffect } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { BellOff, Hash, Info, Lock, Menu, Pin, Users, Eye } from 'lucide-react';
import { ago } from '../lib/format';
import { useAuth } from '../store/auth';
import { useWs, useStatus, usePeople, conversationTitle } from '../hooks/useWs';
import { useChat, roomKey } from '../store/chat';
import { useUi, toast } from '../store/ui';
import { api, errMsg } from '../lib/api';
import { getSocket } from '../socket';
import { Avatar, EmptyState } from '../components/ui';
import MessageList from '../components/MessageList';
import Composer from '../components/Composer';

function JoinBar({ channel }) {
  const { refetch } = useWs();
  const join = useMutation({
    mutationFn: () => api.post(`/channels/${channel.id}/join`),
    onSuccess: async () => { await refetch(); useChat.getState().loadRoom('channel', channel.id); },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  return (
    <div className="mx-4 mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface p-3.5 shadow-sm sm:px-4">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-raised text-mute">
        <Eye size={18} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[14px] font-bold text-ink">
          You’re previewing <span className="text-mute">#{channel.name}</span>
        </p>
        <p className="text-[13px] text-mute">
          {channel.isPrivate ? 'This channel is private. Ask a member to add you.' : 'Join to post, react and get notifications.'}
        </p>
      </div>
      {!channel.isPrivate && (
        <button className="btn btn-primary" onClick={() => join.mutate()} disabled={join.isPending}>
          {join.isPending ? 'Joining…' : 'Join channel'}
        </button>
      )}
    </div>
  );
}

function RoomIntro({ icon: Icon, title, children }) {
  return (
    <div className="mb-2 max-w-xl">
      <span className="mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-raised text-ink">
        <Icon size={24} />
      </span>
      <h2 className="mb-1 text-2xl font-extrabold tracking-tight text-ink">{title}</h2>
      <p className="text-[14px] leading-relaxed text-mute">{children}</p>
    </div>
  );
}

export default function RoomView({ type }) {
  const { id } = useParams();
  const { wid, me, activeRef, channelsById, convosById, membersById } = useWs();
  const navigate = useNavigate();
  const { openPanel, setSidebar, panel } = useUi();
  const key = roomKey(type, id);
  const room = type === 'channel' ? channelsById[id] : convosById[id];
  const joined = type === 'conversation' || !!room?.joined;
  const people = usePeople(type, id);
  const loadRoom = useChat((s) => s.loadRoom);
  const loadAround = useChat((s) => s.loadAround);
  const [params] = useSearchParams();
  const target = params.get('m');
  const muted = useAuth((s) => s.user.mutedRooms?.includes(roomKey(type, id)));
  const clearUnread = useChat((s) => s.clearUnread);
  const lastId = useChat((s) => s.rooms[key]?.messages.at(-1)?.id);
  const exists = !!room;

  useEffect(() => {
    if (!exists) return;
    activeRef.current = key;
    if (target) loadAround(type, id, target); else loadRoom(type, id);
    clearUnread(key);
    return () => { if (activeRef.current === key) activeRef.current = null; };
  }, [key, exists, target]); // eslint-disable-line

  // Keep the server's read position (and the other person's "Seen" receipt) up to date.
  useEffect(() => {
    if (!joined || !lastId || String(lastId).startsWith('tmp-') || document.visibilityState !== 'visible') return;
    const t = setTimeout(() => { getSocket().emit('message:read', { roomType: type, roomId: id }); clearUnread(key); }, 300);
    return () => clearTimeout(t);
  }, [lastId, joined, key]); // eslint-disable-line

  const other = type === 'conversation' && room && !room.isGroup ? membersById[room.participants.find((p) => p.user !== me.id)?.user] || me : null;
  const otherStatus = useStatus(other?.id);
  const otherSeen = useChat((s) => s.presence[other?.id]?.lastSeen) || other?.lastSeen;

  if (!room) return <EmptyState icon={Hash} title="We could not find that conversation">It may have been deleted, or you may not have access. Pick another one from the sidebar.</EmptyState>;

  const title = type === 'channel' ? room.name : conversationTitle(room, membersById, me.id);
  const info = (tab) => openPanel({ type: 'info', roomType: type, roomId: id, tab });
  const memberCount = type === 'channel' ? room.members.length : room.participants.length;
  const infoOpen = panel?.type === 'info';

  const statusLabel = otherStatus === 'offline'
    ? (otherSeen ? `Last seen ${ago(otherSeen)}` : 'Offline')
    : otherStatus === 'busy' ? 'Do not disturb'
    : otherStatus === 'away' ? 'Away'
    : 'Active now';
  const subtitle = type === 'channel' ? room.topic : other ? (other.statusText || statusLabel) : `${room.participants.length} people`;
  const isLive = other && !other.statusText && (otherStatus === 'online' || statusLabel === 'Active now');

  return (
    <div key={key} className="flex min-h-0 flex-1 flex-col">
      <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-2 border-b border-line bg-surface/80 px-3 backdrop-blur sm:px-4">
        <button className="icon-btn lg:hidden" onClick={() => setSidebar(true)} aria-label="Open navigation"><Menu size={19} /></button>

        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          {type === 'channel' ? (
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-raised text-mute">
              {room.isPrivate ? <Lock size={16} /> : <Hash size={18} />}
            </span>
          ) : other ? (
            <Avatar user={other} size={30} status={otherStatus} />
          ) : (
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-raised text-mute"><Users size={17} /></span>
          )}

          <div className="min-w-0 leading-tight">
            <div className="flex items-center gap-1.5">
              <h1 className="truncate text-[15px] font-extrabold tracking-tight">{title}</h1>
              {muted && <BellOff size={13} className="shrink-0 text-faint" aria-label="Muted" title="Muted" />}
            </div>
            {subtitle && (
              <button
                onClick={() => info('about')}
                title={subtitle}
                className={`block max-w-full cursor-pointer truncate text-left text-[12px] hover:text-ink ${isLive ? 'text-ink/70' : 'text-mute'}`}
              >
                {subtitle}
              </button>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          <button className="icon-btn" onClick={() => info('pinned')} aria-label="Pinned messages" title="Pinned messages"><Pin size={17} /></button>
          <button className="btn btn-ghost !gap-1.5 !px-2.5 !py-1.5" onClick={() => info('members')} aria-label={`Members (${memberCount})`} title="Members">
            <Users size={17} />
            <span className="text-[13px] font-semibold tabular-nums">{memberCount}</span>
          </button>
          <span className="mx-1 hidden h-5 w-px bg-line sm:block" aria-hidden="true" />
          <button
            className={`icon-btn ${infoOpen ? '!bg-raised !text-ink' : ''}`}
            onClick={() => info('about')}
            aria-label="Details"
            aria-pressed={infoOpen}
            title="Details"
          >
            <Info size={18} />
          </button>
        </div>
      </header>

      <MessageList
        type={type} id={id}
        emptyHint={type === 'channel'
          ? <RoomIntro icon={room.isPrivate ? Lock : Hash} title={`Welcome to #${room.name}`}>
              {room.topic ? `${room.topic.replace(/\.$/, '')}. ` : ''}This is the start of the channel. Say hello 👋
            </RoomIntro>
          : <RoomIntro icon={other ? Users : Users} title={title}>
              This is the start of your conversation. Messages here are only visible to the people in it.
            </RoomIntro>}
      />

      {joined ? (
        <Composer roomType={type} roomId={id} people={people} placeholder={type === 'channel' ? `Message #${room.name}` : `Message ${title}`} />
      ) : <JoinBar channel={room} />}
    </div>
  );
}