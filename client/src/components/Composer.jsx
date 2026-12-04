import { useEffect, useRef, useState } from 'react';
import { AtSign, FileText, Loader2, Paperclip, SendHorizonal, Smile, X } from 'lucide-react';
import { api, errMsg } from '../lib/api';
import { useChat, roomKey } from '../store/chat';
import { toast } from '../store/ui';
import { getSocket } from '../socket';
import { bytes, isImage } from '../lib/format';
import { Avatar, EmojiGrid, Popover } from './ui';

const MAX = 10 * 1024 * 1024;

export default function Composer({ roomType, roomId, parent = null, people = [], placeholder, autoFocus = true, draftKey }) {
  const key = draftKey || roomKey(roomType, roomId);
  const draft = useChat((s) => s.drafts[key] || '');
  const setDraft = useChat((s) => s.setDraft);
  const send = useChat((s) => s.send);
  const [files, setFiles] = useState([]);
  const [drag, setDrag] = useState(false);
  const [mention, setMention] = useState(null); // { query, start, index }
  const ta = useRef(null);
  const fileInput = useRef(null);
  const typing = useRef({ on: false, timer: null });

  const emitTyping = (on) => {
    if (parent) return;
    if (typing.current.on !== on) { typing.current.on = on; getSocket().emit(on ? 'typing:start' : 'typing:stop', { roomType, roomId }); }
  };
  useEffect(() => () => { clearTimeout(typing.current.timer); emitTyping(false); }, []); // eslint-disable-line
  useEffect(() => { if (autoFocus) ta.current?.focus(); }, [key, autoFocus]);
  useEffect(() => { const el = ta.current; if (el) { el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight, 200) + 'px'; } }, [draft]);

  const suggestions = mention
    ? [
        ...['channel', 'here'].filter((n) => n.startsWith(mention.query.toLowerCase())).map((n) => ({ special: true, name: n })),
        ...people.filter((p) => p.name.toLowerCase().includes(mention.query.toLowerCase())).sort((a, b) => Number(b.name.toLowerCase().startsWith(mention.query.toLowerCase())) - Number(a.name.toLowerCase().startsWith(mention.query.toLowerCase()))),
      ].slice(0, 6)
    : [];

  const onChange = (e) => {
    const value = e.target.value;
    setDraft(key, value);
    const caret = e.target.selectionStart;
    const m = /(?:^|\s)@([^\s@]*)$/.exec(value.slice(0, caret));
    setMention(m ? { query: m[1], start: caret - m[1].length - 1, index: 0 } : null);
    if (value.trim()) {
      emitTyping(true);
      clearTimeout(typing.current.timer);
      typing.current.timer = setTimeout(() => emitTyping(false), 2500);
    } else emitTyping(false);
  };

  const insertText = (text, from, to) => {
    const el = ta.current;
    const start = from ?? el.selectionStart;
    const end = to ?? el.selectionEnd;
    const next = draft.slice(0, start) + text + draft.slice(end);
    setDraft(key, next);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(start + text.length, start + text.length); });
  };

  const pickMention = (s) => {
    insertText(`@${s.name} `, mention.start, ta.current.selectionStart);
    setMention(null);
  };

  const upload = async (list) => {
    for (const file of Array.from(list).slice(0, 5 - files.length)) {
      const id = Math.random().toString(36).slice(2);
      if (file.size > MAX) { toast(`${file.name} is larger than 10 MB`, 'error'); continue; }
      const entry = { id, name: file.name, size: file.size, mime: file.type, progress: 0, preview: isImage(file.type) ? URL.createObjectURL(file) : null };
      setFiles((f) => [...f, entry]);
      const body = new FormData();
      body.append('file', file);
      api.post('/uploads', body, { onUploadProgress: (e) => setFiles((f) => f.map((x) => (x.id === id ? { ...x, progress: e.total ? e.loaded / e.total : 0.5 } : x))) })
        .then((r) => setFiles((f) => f.map((x) => (x.id === id ? { ...x, ...r.data, progress: 1, done: true } : x))))
        .catch((e) => { toast(errMsg(e), 'error'); setFiles((f) => f.filter((x) => x.id !== id)); });
    }
  };

  const uploading = files.some((f) => !f.done);
  const canSend = (draft.trim() || files.length) && !uploading;

  const submit = async () => {
    if (!canSend) return;
    const content = draft.trim();
    const attachments = files.map(({ url, name, size, mime }) => ({ url, name, size, mime }));
    setDraft(key, '');
    setFiles([]);
    setMention(null);
    clearTimeout(typing.current.timer);
    emitTyping(false);
    try {
      await send(roomType, roomId, { content, attachments, parent });
    } catch (e) {
      if (parent) { toast(e.message, 'error'); setDraft(key, content); } // top-level failures show a retry on the message
    }
  };

  const onKeyDown = (e) => {
    if (mention && suggestions.length) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setMention({ ...mention, index: (mention.index + 1) % suggestions.length }); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setMention({ ...mention, index: (mention.index - 1 + suggestions.length) % suggestions.length }); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pickMention(suggestions[mention.index]); return; }
      if (e.key === 'Escape') { setMention(null); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); }
  };

  return (
    <div className="relative px-4 pb-4 pt-1" onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); upload(e.dataTransfer.files); }}>
      {mention && suggestions.length > 0 && (
        <ul className="pop absolute bottom-full left-4 z-30 mb-1 w-72 rounded-xl border border-line bg-surface p-1.5 shadow-2xl shadow-black/50" role="listbox">
          {suggestions.map((s, i) => (
            <li key={s.name} role="option" aria-selected={i === mention.index}>
              <button onMouseDown={(e) => { e.preventDefault(); pickMention(s); }} className={`flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-left ${i === mention.index ? 'bg-raised' : ''}`}>
                {s.special ? <span className="flex h-6 w-6 items-center justify-center rounded-md bg-amber/20 text-amber"><AtSign size={14} /></span> : <Avatar user={s} size={24} />}
                <span className="font-semibold">{s.name}</span>
                {s.special && <span className="text-[12px] text-mute">Notify everyone here</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className={`rounded-xl border bg-surface transition ${drag ? 'border-brand bg-brand/5' : 'border-line focus-within:border-brand/60'}`}>
        {files.length > 0 && (
          <div className="flex flex-wrap gap-2 border-b border-line p-2.5">
            {files.map((f) => (
              <div key={f.id} className="relative flex max-w-[220px] items-center gap-2 rounded-lg border border-line bg-raised py-1.5 pl-1.5 pr-7">
                {f.preview ? <img src={f.preview} alt="" className="h-9 w-9 rounded-md object-cover" /> : <span className="flex h-9 w-9 items-center justify-center rounded-md bg-surface text-brand"><FileText size={18} /></span>}
                <span className="min-w-0 text-[12.5px] leading-tight"><span className="block truncate font-semibold">{f.name}</span><span className="text-mute">{f.done ? bytes(f.size) : `${Math.round(f.progress * 100)}%`}</span></span>
                {!f.done && <Loader2 size={14} className="absolute right-2 top-2 animate-spin text-mute" />}
                {f.done && <button className="absolute right-1.5 top-1.5 cursor-pointer text-mute hover:text-ink" onClick={() => setFiles((x) => x.filter((y) => y.id !== f.id))} aria-label={`Remove ${f.name}`}><X size={14} /></button>}
              </div>
            ))}
          </div>
        )}
        <textarea
          ref={ta} rows={1} value={draft} onChange={onChange} onKeyDown={onKeyDown} maxLength={4000} placeholder={placeholder} aria-label="Message"
          onPaste={(e) => { if (e.clipboardData.files.length) { e.preventDefault(); upload(e.clipboardData.files); } }}
          className="block max-h-[200px] w-full resize-none bg-transparent px-3.5 pb-1 pt-3 text-ink outline-none placeholder:text-faint"
        />
        <div className="flex items-center gap-0.5 px-2 pb-2">
          <button className="icon-btn" onClick={() => fileInput.current.click()} aria-label="Attach files" title="Attach files"><Paperclip size={17} /></button>
          <input ref={fileInput} type="file" multiple hidden onChange={(e) => { upload(e.target.files); e.target.value = ''; }} />
          <Popover up trigger={({ toggle }) => <button className="icon-btn" onClick={toggle} aria-label="Add emoji" title="Add emoji"><Smile size={17} /></button>}>
            {(close) => <EmojiGrid onPick={(e) => { insertText(e); close(); }} />}
          </Popover>
          <button className="icon-btn" onClick={() => insertText('@')} aria-label="Mention someone" title="Mention someone"><AtSign size={17} /></button>
          {parent ? <span className="ml-auto" /> : <span className="ml-auto mr-2 hidden text-[12px] text-faint sm:block">Enter to send · Shift+Enter for a new line</span>}
          <button onClick={submit} disabled={!canSend} className="btn btn-primary !h-8 !px-3 !py-0" aria-label="Send message"><SendHorizonal size={16} /></button>
        </div>
      </div>
    </div>
  );
}
