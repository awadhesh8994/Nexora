const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export { escapeRe };

/**
 * Finds @mentions in a message.
 * users: [{ _id, name }]  -> ids of explicitly mentioned users
 * everyone: true when @channel / @here / @everyone is used
 */
export function extractMentions(content, users) {
  const everyone = /(^|\s)@(channel|here|everyone)(?![\w])/i.test(content);
  const ids = [];
  for (const u of users) {
    if (new RegExp(`@${escapeRe(u.name)}(?![\\w])`, 'i').test(content)) ids.push(String(u._id));
  }
  return { ids, everyone };
}
