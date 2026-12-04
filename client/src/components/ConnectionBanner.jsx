import { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';
import { getSocket } from '../socket';

/** Appears when the realtime connection drops for more than a moment. */
export default function ConnectionBanner() {
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const s = getSocket();
    let t;
    const down = () => { clearTimeout(t); t = setTimeout(() => setOffline(true), 2500); };
    const up = () => { clearTimeout(t); setOffline(false); };
    s.on('disconnect', down); s.on('connect_error', down); s.on('connect', up);
    window.addEventListener('offline', down); window.addEventListener('online', () => s.connect());
    if (!s.connected && !s.active) down();
    return () => { clearTimeout(t); s.off('disconnect', down); s.off('connect_error', down); s.off('connect', up); window.removeEventListener('offline', down); };
  }, []);
  if (!offline) return null;
  return (
    <div role="status" className="flex items-center justify-center gap-2 bg-amber/15 px-4 py-1.5 text-[13px] font-semibold text-amber">
      <WifiOff size={15} /> Reconnecting… your messages will send when you are back online.
    </div>
  );
}
