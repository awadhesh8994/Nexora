import { Router } from 'express';
import { requireAuth } from '../../middlewares/auth.js';
import { Notification, notificationDto } from './notification.model.js';

const router = Router();
router.use(requireAuth);

router.get('/notifications', async (req, res) => {
  const q = { user: req.userId };
  if (req.query.workspace) q.workspace = req.query.workspace;
  const [rows, unread] = await Promise.all([
    Notification.find(q).sort('-createdAt').limit(50).populate('from', 'name avatar avatarColor'),
    Notification.countDocuments({ ...q, readAt: null }),
  ]);
  res.json({ notifications: rows.map(notificationDto), unread });
});

router.post('/notifications/read-all', async (req, res) => {
  const q = { user: req.userId, readAt: null };
  if (req.body?.workspace) q.workspace = req.body.workspace;
  await Notification.updateMany(q, { readAt: new Date() });
  res.json({ ok: true });
});

router.patch('/notifications/:id/read', async (req, res) => {
  await Notification.updateOne({ _id: req.params.id, user: req.userId }, { readAt: new Date() });
  res.json({ ok: true });
});

export default router;
