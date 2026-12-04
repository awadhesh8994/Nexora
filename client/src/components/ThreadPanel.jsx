import { useEffect } from 'react';
import { X } from 'lucide-react';
import { useChat } from '../store/chat';
import { useUi } from '../store/ui';
import { usePeople } from '../hooks/useWs';
import { Spinner } from './ui';
import MessageItem from './MessageItem';
import Composer from './Composer';

export default function ThreadPanel({ parentId }) {
  const thread = useChat((s) => s.threads[parentId]);
  const openThread = useChat((s) => s.openThread);
  const closePanel = useUi((s) => s.closePanel);
  const parent = thread?.parent;
  const people = usePeople(parent?.roomType || 'channel', parent?.roomId);

  useEffect(() => { openThread(parentId); }, [parentId, openThread]);

  return (
    <>
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-line px-4">
        <h2 className="font-extrabold">Thread</h2>
        <button className="icon-btn" onClick={closePanel} aria-label="Close thread"><X size={18} /></button>
      </header>
      {!parent ? (
        <div className="flex flex-1 items-center justify-center">{thread?.error ? <p className="text-mute">This thread is not available.</p> : <Spinner />}</div>
      ) : (
        <>
          <div className="min-h-0 flex-1 overflow-y-auto py-3">
            <MessageItem m={parent} grouped={false} inThread />
            <div className="my-3 flex items-center gap-3 px-5 text-[12.5px] font-semibold text-mute">
              <span>{thread.replies.length} {thread.replies.length === 1 ? 'reply' : 'replies'}</span><span className="h-px flex-1 bg-line" />
            </div>
            {thread.replies.map((r, i) => (
              <MessageItem key={r.id} m={r} inThread grouped={i > 0 && thread.replies[i - 1].sender.id === r.sender.id && new Date(r.createdAt) - new Date(thread.replies[i - 1].createdAt) < 300000} />
            ))}
          </div>
          {!parent.deletedAt && <Composer key={parentId} draftKey={`thread:${parentId}`} roomType={parent.roomType} roomId={parent.roomId} parent={parentId} people={people} placeholder="Reply…" />}
        </>
      )}
    </>
  );
}
