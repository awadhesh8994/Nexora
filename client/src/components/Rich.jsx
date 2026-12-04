import { useMemo } from 'react';

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Renders message text: links, `code`, and highlighted @mentions. Everything else stays plain text. */
export default function Rich({ text, members = [], myName }) {
  const re = useMemo(() => {
    const names = members.map((m) => m.name).sort((a, b) => b.length - a.length).map(escapeRe);
    const mention = names.length ? `|@(?:${names.join('|')})(?![\\w])` : '';
    return new RegExp(`(\`[^\`\\n]+\`|https?:\\/\\/[^\\s<]+|@(?:channel|here|everyone)(?![\\w])${mention})`, 'gi');
  }, [members]);

  const parts = text.split(re);
  return (
    <span className="whitespace-pre-wrap break-words">
      {parts.map((p, i) => {
        if (i % 2 === 0) return p;
        if (p.startsWith('`')) return <code key={i} className="rounded bg-raised px-1.5 py-0.5 font-mono text-[13px] text-brand">{p.slice(1, -1)}</code>;
        if (/^https?:/i.test(p)) {
          const url = p.replace(/[).,!?;:]+$/, '');
          return <span key={i}><a href={url} target="_blank" rel="noopener noreferrer nofollow" className="text-brand underline decoration-brand/40 hover:decoration-brand">{url}</a>{p.slice(url.length)}</span>;
        }
        const me = myName && p.toLowerCase() === `@${myName.toLowerCase()}`;
        const all = /^@(channel|here|everyone)$/i.test(p);
        return <span key={i} className={`rounded px-1 font-semibold ${me || all ? 'bg-amber/20 text-amber' : 'bg-brand/15 text-brand'}`}>{p}</span>;
      })}
    </span>
  );
}
