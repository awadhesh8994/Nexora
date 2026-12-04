import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middlewares/auth.js';
import * as svc from './message.service.js';

const router = Router();
router.use(requireAuth);

const roomType = z.enum(['channel', 'conversation']);

router.get('/rooms/:type/:id/messages', async (req, res) => {
  const type = roomType.parse(req.params.type);
  const { before, after, around, limit } = req.query;
  res.json(await svc.listMessages(req.userId, type, req.params.id, { before, after, around, limit }));
});

router.get('/rooms/:type/:id/pins', async (req, res) => {
  const type = roomType.parse(req.params.type);
  res.json({ messages: await svc.listPins(req.userId, type, req.params.id) });
});

router.post('/rooms/:type/:id/read', async (req, res) => {
  const type = roomType.parse(req.params.type);
  await svc.roomAccess(req.userId, type, req.params.id);
  await svc.markRead(req.app.get('io'), req.userId, type, req.params.id);
  res.json({ ok: true });
});

router.get('/messages/:id/replies', async (req, res) => res.json(await svc.listReplies(req.userId, req.params.id)));

router.patch('/messages/:id', async (req, res) => {
  const { content } = z.object({ content: z.string().max(4000) }).parse(req.body);
  res.json({ message: await svc.editMessage(req.app.get('io'), req.userId, req.params.id, content) });
});

router.delete('/messages/:id', async (req, res) => {
  res.json({ message: await svc.deleteMessage(req.app.get('io'), req.userId, req.params.id) });
});

router.post('/messages/:id/reactions', async (req, res) => {
  const { emoji } = z.object({ emoji: z.string().min(1).max(16) }).parse(req.body);
  res.json({ message: await svc.toggleReaction(req.app.get('io'), req.userId, req.params.id, emoji) });
});

router.post('/messages/:id/pin', async (req, res) => {
  res.json({ message: await svc.togglePin(req.app.get('io'), req.userId, req.params.id) });
});

export default router;
