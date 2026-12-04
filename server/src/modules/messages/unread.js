import mongoose from 'mongoose';
import { Message } from './message.model.js';

/**
 * Unread counts for many rooms in ONE aggregation (instead of one query per room).
 * items: [{ id, lastRead }]  ->  { [roomId]: count }
 */
export async function unreadCounts(field, userId, items) {
  if (!items.length) return {};
  const min = Math.min(...items.map((i) => +new Date(i.lastRead)));
  const lr = items.map((i) => ({ id: i.id, t: new Date(i.lastRead) }));
  const rows = await Message.aggregate([
    { $match: { [field]: { $in: items.map((i) => i.id) }, parent: null, deletedAt: null, sender: { $ne: new mongoose.Types.ObjectId(String(userId)) }, _id: { $gt: mongoose.Types.ObjectId.createFromTime(Math.floor(min / 1000)) } } },
    {
      $group: {
        _id: `$${field}`,
        n: {
          $sum: {
            $cond: [
              { $gt: ['$createdAt', { $let: { vars: { m: { $first: { $filter: { input: { $literal: lr }, as: 'x', cond: { $eq: ['$$x.id', `$${field}`] } } } } }, in: '$$m.t' } }] },
              1, 0,
            ],
          },
        },
      },
    },
  ]).option({ maxTimeMS: 5000 });
  return Object.fromEntries(rows.map((r) => [String(r._id), Math.min(r.n, 999)]));
}
