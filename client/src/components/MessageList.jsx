import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, Loader2 } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { useChat, roomKey } from '../store/chat';
import { useWs } from '../hooks/useWs';
import { dayLabel } from '../lib/format';
import MessageItem from './MessageItem';
import { Spinner } from './ui';

const GROUP_MS = 5 * 60 * 1000;

export default function MessageList({ type, id, emptyHint }) {
  const key = roomKey(type, id);
  const { me } = useWs();
  const room = useChat((s) => s.rooms[key]);
  const typingMap = useChat((s) => s.typing[key]);
  const receipts = useChat((s) => s.receipts[key]);
  const loadOlder = useChat((s) => s.loadOlder);
  const loadNewer = useChat((s) => s.loadNewer);
  const loadRoom = useChat((s) => s.loadRoom);
  const clearFocus = useChat((s) => s.clearFocus);
  const [, setParams] = useSearchParams();
  const ref = useRef(null);
  const stick = useRef(true);
  const prev = useRef({ first: null, height: 0 });
  const [away, setAway] = useState(false);
  const messages = room?.messages || [];

  const typers = Object.entries(typingMap || {}).filter(([uid]) => uid !== me.id).map(([, v]) => v.name.split(' ')[0]);

  // For direct chats: has the other person read my latest message?
  const seenInfo = useMemo(() => {
    if (type !== 'conversation') return null;
    const lastMine = [...messages].reverse().find((m) => m.sender.id === me.id && !m.pending && !m.failed);
    if (!lastMine) return null;
    const seen = Object.entries(receipts || {}).some(([uid, at]) => uid !== me.id && new Date(at) >= new Date(lastMine.createdAt));
    return { id: lastMine.id, seen };
  }, [messages, receipts, type, me.id]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const first = messages[0]?.id ?? null;
    const last = messages[messages.length - 1];
    if (prev.current.first && first !== prev.current.first && !stick.current) {
      el.scrollTop += el.scrollHeight - prev.current.height; // older messages were prepended: hold position
    } else if (stick.current || last?.sender.id === me.id) {
      el.scrollTop = el.scrollHeight;
      stick.current = true;
    }
    prev.current = { first, height: el.scrollHeight };
  }, [messages, typers.length, me.id]);

  // "Jump to message": scroll the target into view and flash it
  const focusId = room?.focusId;
  useLayoutEffect(() => {
    if (!focusId) return;
    const el = document.getElementById(`m-${focusId}`);
    if (el) {
      stick.current = false;
      el.scrollIntoView({ block: 'center' });
      el.classList.add('flash');
      setTimeout(() => el.classList.remove('flash'), 2300);
    }
    clearFocus(type, id);
  }, [focusId]); // eslint-disable-line

  const backToPresent = () => { setParams({}, { replace: true }); stick.current = true; loadRoom(type, id); };

  useEffect(() => { // images loading can change height
    const el = ref.current;
    if (!el) return;
    const onLoad = () => stick.current && (el.scrollTop = el.scrollHeight);
    el.addEventListener('load', onLoad, true);
    return () => el.removeEventListener('load', onLoad, true);
  }, []);

  const onScroll = () => {
    const el = ref.current;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    stick.current = near;
    setAway(!near);
    if (el.scrollTop < 100) loadOlder(type, id);
  };

  if (!room || (!room.loaded && room.loading)) return <div className="flex flex-1 items-center justify-center"><Spinner className="h-6 w-6" /></div>;
  if (room.error && !messages.length) return <div className="flex flex-1 items-center justify-center text-mute">{room.error}</div>;

  const rows = [];
  messages.forEach((m, i) => {
    const p = messages[i - 1];
    const newDay = !p || new Date(p.createdAt).toDateString() !== new Date(m.createdAt).toDateString();
    if (newDay) rows.push(<div key={`d-${m.id}`} className="sticky top-1 z-10 my-3 flex justify-center"><span className="rounded-full border border-line bg-panel/95 px-3 py-0.5 text-[12px] font-semibold text-mute backdrop-blur">{dayLabel(m.createdAt)}</span></div>);
    const grouped = !newDay && p.sender.id === m.sender.id && new Date(m.createdAt) - new Date(p.createdAt) < GROUP_MS && !m.deletedAt === !p.deletedAt;
    rows.push(<MessageItem key={m.clientId || m.id} m={m} grouped={grouped} seen={seenInfo?.id === m.id ? seenInfo.seen : null} />);
  });

  return (
    <div className="relative min-h-0 flex-1">
      <div ref={ref} onScroll={onScroll} className="h-full overflow-y-auto pb-3 pt-2" role="log" aria-live="polite" aria-label="Messages">
        {room.hasMore && <div className="flex justify-center py-3 text-mute">{room.loading ? <Loader2 size={16} className="animate-spin" /> : <button className="cursor-pointer text-[13px] underline" onClick={() => loadOlder(type, id)}>Load earlier messages</button>}</div>}
        {!room.hasMore && <div className="px-5 pb-4 pt-8 text-mute">{emptyHint}</div>}
        {rows}
        {room.hasNewer && <div className="flex justify-center py-3"><button className="btn btn-outline !py-1.5" onClick={() => loadNewer(type, id)} disabled={room.loading}>Load newer messages</button></div>}
        <div className="h-6 px-5 pt-1 text-[12.5px] text-mute" aria-live="polite">
          {typers.length > 0 && (
            <span className="flex items-center gap-2">
              <span className="flex gap-0.5"><i className="typing-dot h-1.5 w-1.5 rounded-full bg-brand" /><i className="typing-dot h-1.5 w-1.5 rounded-full bg-brand" /><i className="typing-dot h-1.5 w-1.5 rounded-full bg-brand" /></span>
              {typers.length === 1 ? `${typers[0]} is typing…` : typers.length === 2 ? `${typers[0]} and ${typers[1]} are typing…` : 'Several people are typing…'}
            </span>
          )}
        </div>
      </div>
      {room.hasNewer && (
        <button onClick={backToPresent} className="pop absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 cursor-pointer items-center gap-2 rounded-full bg-brand px-4 py-2 text-[13px] font-bold text-[#04201c] shadow-lg shadow-black/40">
          <ArrowDown size={14} /> You are viewing older messages. Jump to present
        </button>
      )}
      {away && !room.hasNewer && (
        <button onClick={() => { ref.current.scrollTo({ top: ref.current.scrollHeight, behavior: 'smooth' }); }} className="pop absolute bottom-3 left-1/2 flex -translate-x-1/2 cursor-pointer items-center gap-1.5 rounded-full border border-line bg-raised px-3.5 py-1.5 text-[13px] font-semibold shadow-lg shadow-black/40 hover:border-brand/60">
          <ArrowDown size={14} /> Jump to latest
        </button>
      )}
    </div>
  );
}
