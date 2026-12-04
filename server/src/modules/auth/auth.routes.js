import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { ipKeyGenerator } from 'express-rate-limit';
import { limiter } from '../../utils/rateLimit.js';
import { Workspace } from '../workspaces/workspace.model.js';
import { Channel } from '../channels/channel.model.js';
import { Message } from '../messages/message.model.js';
import { Conversation } from '../conversations/conversation.model.js';
import { Notification } from '../notifications/notification.model.js';
import { isOurFileUrl } from '../../utils/files.js';
import { User, publicUser } from './user.model.js';
import { Session } from './session.model.js';
import { env } from '../../config/env.js';
import { requireAuth } from '../../middlewares/auth.js';
import { badRequest, conflict, notFound, unauthorized } from '../../utils/errors.js';
import { randomToken, sha256, signAccess, signRefresh, verifyRefresh } from '../../utils/tokens.js';
import { enqueueEmail } from '../../jobs/queues.js';

const router = Router();
const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000;

const authLimiter = limiter({ windowMs: 15 * 60 * 1000, limit: 30, message: 'Too many attempts. Please try again in a few minutes.' });

const loginLimiter = limiter({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  keyGenerator: (req) => `${ipKeyGenerator(req.ip)}|${String(req.body?.email || '').toLowerCase()}`,
  message: 'Too many sign-in attempts for this account. Try again in a few minutes.',
});

const cookieOpts = {
  httpOnly: true,
  secure: env.cookieSecure,
  sameSite: 'lax',
  path: '/api/v1/auth',
  maxAge: THIRTY_DAYS,
};

const password = z
  .string()
  .min(8, 'Use at least 8 characters')
  .max(100)
  .regex(/[A-Za-z]/, 'Include at least one letter')
  .regex(/\d/, 'Include at least one number');

async function startSession(req, res, user) {
  const session = await Session.create({
    user: user._id,
    tokenHash: 'pending',
    userAgent: (req.headers['user-agent'] || '').slice(0, 200),
    ip: req.ip,
    expiresAt: new Date(Date.now() + THIRTY_DAYS),
  });
  const refresh = signRefresh(user._id, session._id);
  session.tokenHash = sha256(refresh);
  await session.save();
  res.cookie('rt', refresh, cookieOpts);
  return { user: publicUser(user), accessToken: signAccess(user._id) };
}

async function sendVerification(user) {
  const token = randomToken();
  await User.updateOne({ _id: user._id }, { verifyTokenHash: sha256(token) });
  const link = `${env.clientUrl}/verify-email?token=${token}`;
  await enqueueEmail({
    to: user.email,
    subject: 'Verify your ConnectSphere email',
    text: `Hi ${user.name},\n\nConfirm your email address:\n${link}\n`,
  });
}

router.post('/register', authLimiter, async (req, res) => {
  const body = z
    .object({ name: z.string().trim().min(2, 'Enter your name').max(50), email: z.string().trim().email('Enter a valid email'), password })
    .parse(req.body);
  if (await User.exists({ email: body.email.toLowerCase() })) throw conflict('An account with this email already exists');
  const user = await User.create({ name: body.name, email: body.email, password: await bcrypt.hash(body.password, 12) });
  sendVerification(user).catch(() => {});
  res.status(201).json(await startSession(req, res, user));
});

router.post('/login', authLimiter, loginLimiter, async (req, res) => {
  const body = z.object({ email: z.string().trim().email(), password: z.string().min(1) }).parse(req.body);
  const user = await User.findOne({ email: body.email.toLowerCase() }).select('+password');
  if (!user || !(await bcrypt.compare(body.password, user.password))) throw unauthorized('Incorrect email or password');
  res.json(await startSession(req, res, user));
});

// Rotates the refresh token on every use. A reused (stolen) token revokes the session.
router.post('/refresh', async (req, res) => {
  const token = req.cookies?.rt;
  if (!token) throw unauthorized();
  let payload;
  try {
    payload = verifyRefresh(token);
  } catch {
    res.clearCookie('rt', { ...cookieOpts, maxAge: undefined });
    throw unauthorized('Session expired');
  }
  const session = await Session.findById(payload.sid);
  if (!session || String(session.user) !== payload.sub) throw unauthorized('Session expired');
  if (session.tokenHash !== sha256(token)) {
    await session.deleteOne();
    throw unauthorized('Session revoked');
  }
  const user = await User.findById(payload.sub);
  if (!user) throw unauthorized();
  const next = signRefresh(user._id, session._id);
  session.tokenHash = sha256(next);
  session.lastUsedAt = new Date();
  session.expiresAt = new Date(Date.now() + THIRTY_DAYS);
  await session.save();
  res.cookie('rt', next, cookieOpts);
  res.json({ user: publicUser(user), accessToken: signAccess(user._id) });
});

router.post('/logout', async (req, res) => {
  try {
    const { sid } = verifyRefresh(req.cookies?.rt || '');
    await Session.deleteOne({ _id: sid });
  } catch {}
  res.clearCookie('rt', { ...cookieOpts, maxAge: undefined });
  res.json({ ok: true });
});

router.post('/forgot-password', authLimiter, async (req, res) => {
  const { email } = z.object({ email: z.string().trim().email() }).parse(req.body);
  const user = await User.findOne({ email: email.toLowerCase() });
  if (user) {
    const token = randomToken();
    await User.updateOne({ _id: user._id }, { resetTokenHash: sha256(token), resetExpires: new Date(Date.now() + 60 * 60 * 1000) });
    await enqueueEmail({
      to: user.email,
      subject: 'Reset your ConnectSphere password',
      text: `Reset your password (valid for 1 hour):\n${env.clientUrl}/reset-password?token=${token}\n`,
    });
  }
  res.json({ message: 'If that email exists, a reset link is on its way.' }); // never reveal which emails exist
});

router.post('/reset-password', authLimiter, async (req, res) => {
  const body = z.object({ token: z.string().min(10), password }).parse(req.body);
  const user = await User.findOne({ resetTokenHash: sha256(body.token), resetExpires: { $gt: new Date() } });
  if (!user) throw badRequest('This reset link is invalid or has expired');
  user.password = await bcrypt.hash(body.password, 12);
  user.resetTokenHash = undefined;
  user.resetExpires = undefined;
  await user.save();
  await Session.deleteMany({ user: user._id }); // sign out everywhere
  res.json({ message: 'Password updated. Sign in with your new password.' });
});

router.post('/verify-email', async (req, res) => {
  const { token } = z.object({ token: z.string().min(10) }).parse(req.body);
  const user = await User.findOne({ verifyTokenHash: sha256(token) }).select('+verifyTokenHash');
  if (!user) throw badRequest('This verification link is invalid or already used');
  user.emailVerified = true;
  user.verifyTokenHash = undefined;
  await user.save();
  res.json({ message: 'Email verified' });
});

router.post('/resend-verification', requireAuth, authLimiter, async (req, res) => {
  const user = await User.findById(req.userId);
  if (!user) throw notFound();
  if (!user.emailVerified) await sendVerification(user);
  res.json({ ok: true });
});

router.get('/me', requireAuth, async (req, res) => {
  const user = await User.findById(req.userId);
  if (!user) throw unauthorized();
  res.json({ user: publicUser(user) });
});

router.patch('/me', requireAuth, async (req, res) => {
  const body = z
    .object({
      name: z.string().trim().min(2).max(50).optional(),
      statusText: z.string().trim().max(80).optional(),
      avatar: z.string().refine(isOurFileUrl, 'Invalid avatar').nullable().optional(),
    })
    .parse(req.body);
  const user = await User.findByIdAndUpdate(req.userId, body, { new: true });
  res.json({ user: publicUser(user) });
});

router.post('/change-password', requireAuth, authLimiter, async (req, res) => {
  const body = z.object({ currentPassword: z.string().min(1), newPassword: password }).parse(req.body);
  const user = await User.findById(req.userId).select('+password');
  if (!user || !(await bcrypt.compare(body.currentPassword, user.password))) throw unauthorized('Your current password is incorrect');
  user.password = await bcrypt.hash(body.newPassword, 12);
  await user.save();
  const keep = await currentSid(req);
  await Session.deleteMany({ user: user._id, ...(keep ? { _id: { $ne: keep } } : {}) }); // sign out other devices
  res.json({ message: 'Password changed. Other devices were signed out.' });
});

router.put('/mute', requireAuth, async (req, res) => {
  const { roomType, roomId, muted } = z.object({ roomType: z.enum(['channel', 'conversation']), roomId: z.string().min(12).max(30), muted: z.boolean() }).parse(req.body);
  const key = `${roomType}:${roomId}`;
  const user = await User.findByIdAndUpdate(req.userId, muted ? { $addToSet: { mutedRooms: key } } : { $pull: { mutedRooms: key } }, { new: true });
  res.json({ user: publicUser(user) });
});

/** Deletes the account. Messages stay but are attributed to "Deleted user". */
router.delete('/me', requireAuth, authLimiter, async (req, res) => {
  const { password: pw } = z.object({ password: z.string().min(1) }).parse(req.body);
  const user = await User.findById(req.userId).select('+password');
  if (!user || !(await bcrypt.compare(pw, user.password))) throw unauthorized('Incorrect password');
  const owned = await Workspace.find({ owner: user._id });
  if (owned.some((w) => w.members.length > 1)) throw badRequest('Transfer ownership of your workspaces (or remove the other members) before deleting your account');
  for (const w of owned) {
    await Promise.all([Channel.deleteMany({ workspace: w._id }), Conversation.deleteMany({ workspace: w._id }), Message.deleteMany({ workspace: w._id }), Notification.deleteMany({ workspace: w._id }), w.deleteOne()]);
  }
  await Workspace.updateMany({ 'members.user': user._id }, { $pull: { members: { user: user._id } } });
  await Channel.updateMany({ 'members.user': user._id }, { $pull: { members: { user: user._id } } });
  await Promise.all([Session.deleteMany({ user: user._id }), Notification.deleteMany({ user: user._id })]);
  user.name = 'Deleted user';
  user.email = `deleted-${user._id}@deleted.invalid`;
  user.password = await bcrypt.hash(randomToken(), 4);
  user.avatar = undefined; user.statusText = ''; user.status = 'offline'; user.deletedAt = new Date(); user.mutedRooms = [];
  await user.save();
  req.app.get('io')?.in(`user:${user._id}`).disconnectSockets(true);
  res.clearCookie('rt', { ...cookieOpts, maxAge: undefined });
  res.json({ ok: true });
});

async function currentSid(req) {
  try {
    return verifyRefresh(req.cookies?.rt || '').sid;
  } catch {
    return null;
  }
}

router.get('/sessions', requireAuth, async (req, res) => {
  const sid = await currentSid(req);
  const sessions = await Session.find({ user: req.userId }).sort('-lastUsedAt').lean();
  res.json({
    sessions: sessions.map((s) => ({
      id: s._id,
      userAgent: s.userAgent,
      ip: s.ip,
      lastUsedAt: s.lastUsedAt,
      createdAt: s.createdAt,
      current: String(s._id) === sid,
    })),
  });
});

router.delete('/sessions/:id', requireAuth, async (req, res) => {
  await Session.deleteOne({ _id: req.params.id, user: req.userId });
  res.json({ ok: true });
});

export default router;
