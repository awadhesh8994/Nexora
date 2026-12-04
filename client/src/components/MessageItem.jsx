import { useState, useRef, useEffect } from 'react';
import { Check, CheckCheck, FileText, Download, Forward, MessageSquareText, Pencil, Pin, SmilePlus, Trash2, AlertCircle, RotateCw, X } from 'lucide-react';
import { useWs, useStatus } from '../hooks/useWs';
import { useChat } from '../store/chat';
import { useUi, toast } from '../store/ui';
import { emitAck } from '../socket';
import { bytes, isImage, timeOf } from '../lib/format';
import { Avatar, EmojiGrid, Popover, QUICK_REACTIONS } from './ui';
import Rich from './Rich';

function Attachment({ a }) {
  if (isImage(a.mime)) {
    return (
      <a href={a.url} target="_blank" rel="noopener noreferrer" className="mt-1.5 block w-fit">
        <img src={a.url} alt={a.name} loading="lazy" className="max-h-72 max-w-full rounded-xl border border-line object-cover" />
      </a>
    );
  }
  return (
    <a href={a.url} download={a.name} className="mt-1.5 flex w-72 max-w-full items-center gap-3 rounded-xl border border-line bg-surface p-3 transition hover:border-brand/50">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-raised text-brand"><FileText size={20} /></span>
      <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{a.name}</span><span className="text-[12px] text-mute">{bytes(a.size)}</span></span>
      <Download size={16} className="text-mute" />
    </a>
  );
}

const act = (event, payload) => emitAck(event, payload).catch((e) => toast(e.message, 'error'));

export default function MessageItem({ m, grouped, seen, inThread }) {
  const { data, me, isAdmin } = useWs();
  const openPanel = useUi((s) => s.openPanel);
  const openModal = useUi((s) => s.openModal);
  const retry = useChat((s) => s.retry);
  const discard = useChat((s) => s.discard);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(m.content);
  const taRef = useRef(null);
  const status = useStatus(m.sender.id);
  const mine = m.sender.id === me.id;
  const sender = data.members.find((x) => x.id === m.sender.id) || m.sender;
  const deleted = !!m.deletedAt;

  useEffect(() => { if (editing) { taRef.current?.focus(); taRef.current?.setSelectionRange(draft.length, draft.length); } }, [editing]); // eslint-disable-line

  const saveEdit = async () => {
    const text = draft.trim();
    setEditing(false);
    if (text === m.content || (!text && !m.attachments.length)) return;
    await act('message:edit', { id: m.id, content: text });
  };

  const confirmDelete = () => openModal('confirm', { title: 'Delete this message?', body: 'This cannot be undone.', confirmLabel: 'Delete message', danger: true, onConfirm: () => act('message:delete', { id: m.id }) });
  const react = (emoji) => act('reaction:add', { id: m.id, emoji });
  const canAct = !m.pending && !m.failed && !deleted;

  return (
    <div className={`group relative flex gap-3 px-5 transition hover:bg-surface/60 ${grouped ? 'py-0.5' : 'mt-2 pt-1.5 pb-0.5'} ${m.pinned ? 'bg-amber/[0.04]' : ''} ${m.pending ? 'opacity-60' : ''}`} id={`m-${m.id}`}>
      <div className="w-9 shrink-0 pt-0.5">
        {grouped ? <span className="hidden pt-1 text-[11px] text-faint group-hover:block">{timeOf(m.createdAt)}</span> : <Avatar user={sender} size={36} status={status} />}
      </div>
      <div className="min-w-0 flex-1">
        {!grouped && (
          <div className="flex items-baseline gap-2">
            <span className="font-bold">{m.sender.name}</span>
            <span className="text-[12px] text-faint">{timeOf(m.createdAt)}</span>
            {m.pinned && <Pin size={12} className="self-center text-amber" aria-label="Pinned" />}
          </div>
        )}

        {deleted ? (
          <p className="italic text-faint">This message was deleted.</p>
        ) : editing ? (
          <div className="mt-1">
            <textarea ref={taRef} value={draft} onChange={(e) => setDraft(e.target.value)} rows={Math.min(8, draft.split('\n').length + 1)} className="input resize-none"
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); saveEdit(); } if (e.key === 'Escape') { setEditing(false); setDraft(m.content); } }} />
            <p className="mt-1 text-[12px] text-faint">Enter to save · Esc to cancel</p>
          </div>
        ) : (
          <>
            {m.content && <p className="leading-relaxed text-ink/95"><Rich text={m.content} members={data.members} myName={me.name} />{m.editedAt && <span className="ml-1.5 text-[11.5px] text-faint">(edited)</span>}</p>}
            {m.attachments?.map((a) => <Attachment key={a.url} a={a} />)}
          </>
        )}

        {m.reactions?.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {m.reactions.map((r) => {
              const own = r.users.includes(me.id);
              const names = r.users.map((u) => data.members.find((x) => x.id === u)?.name || 'Someone').join(', ');
              return (
                <button key={r.emoji} title={names} onClick={() => react(r.emoji)} className={`flex cursor-pointer items-center gap-1.5 rounded-full border px-2 py-0.5 text-[13px] transition ${own ? 'border-brand/60 bg-brand/15 text-brand' : 'border-line bg-surface text-mute hover:border-faint'}`}>
                  <span>{r.emoji}</span><span className="font-semibold">{r.users.length}</span>
                </button>
              );
            })}
          </div>
        )}

        {!inThread && m.replyCount > 0 && !deleted && (
          <button onClick={() => openPanel({ type: 'thread', id: m.id })} className="mt-1.5 flex cursor-pointer items-center gap-1.5 rounded-lg px-1.5 py-0.5 text-[13px] font-semibold text-brand transition hover:bg-brand/10">
            <MessageSquareText size={14} /> {m.replyCount} {m.replyCount === 1 ? 'reply' : 'replies'}
          </button>
        )}

        {m.failed && (
          <p className="mt-1 flex items-center gap-2 text-[13px] text-danger"><AlertCircle size={14} /> Not sent.
            <button className="inline-flex cursor-pointer items-center gap-1 font-semibold underline" onClick={() => retry(m)}><RotateCw size={12} /> Retry</button>
            <button className="cursor-pointer text-mute underline" onClick={() => discard(m)}>Discard</button>
          </p>
        )}
        {seen != null && mine && !m.pending && !m.failed && (
          <p className="mt-0.5 flex items-center gap-1 text-[11.5px] text-faint">{seen ? <><CheckCheck size={13} className="text-brand" /> Seen</> : <><Check size={13} /> Delivered</>}</p>
        )}
      </div>

      {canAct && !editing && (
        <div className="absolute -top-3.5 right-5 hidden items-center rounded-lg border border-line bg-panel p-0.5 shadow-lg shadow-black/40 group-focus-within:flex group-hover:flex">
          {QUICK_REACTIONS.slice(0, 3).map((e) => <button key={e} onClick={() => react(e)} className="h-7 w-7 cursor-pointer rounded-md text-[15px] hover:bg-raised" aria-label={`React ${e}`}>{e}</button>)}
          <Popover align="right" trigger={({ toggle }) => <button onClick={toggle} className="icon-btn !h-7 !w-7" aria-label="Add reaction"><SmilePlus size={16} /></button>}>
            {(close) => <EmojiGrid onPick={(e) => { react(e); close(); }} />}
          </Popover>
          {!inThread && <button className="icon-btn !h-7 !w-7" aria-label="Reply in thread" title="Reply in thread" onClick={() => openPanel({ type: 'thread', id: m.id })}><MessageSquareText size={16} /></button>}
          <button className={`icon-btn !h-7 !w-7 ${m.pinned ? '!text-amber' : ''}`} aria-label={m.pinned ? 'Unpin' : 'Pin'} title={m.pinned ? 'Unpin' : 'Pin message'} onClick={() => act('message:pin', { id: m.id })}><Pin size={15} /></button>
          <button className="icon-btn !h-7 !w-7" aria-label="Forward" title="Forward" onClick={() => openModal('forward', { m })}><Forward size={15} /></button>
          {mine && <button className="icon-btn !h-7 !w-7" aria-label="Edit" title="Edit" onClick={() => { setDraft(m.content); setEditing(true); }}><Pencil size={15} /></button>}
          {(mine || isAdmin) && <button className="icon-btn !h-7 !w-7 hover:!text-danger" aria-label="Delete" title="Delete" onClick={confirmDelete}><Trash2 size={15} /></button>}
        </div>
      )}
    </div>
  );
}
