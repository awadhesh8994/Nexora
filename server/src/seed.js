// Creates a demo workspace so you can explore the app immediately.
//   npm run seed      ->  alex@demo.com / sarah@demo.com / john@demo.com   (password: Password123)
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { connectDb } from './config/db.js';
import { User } from './modules/auth/user.model.js';
import { Workspace } from './modules/workspaces/workspace.model.js';
import { Channel } from './modules/channels/channel.model.js';
import { Conversation } from './modules/conversations/conversation.model.js';
import { Message } from './modules/messages/message.model.js';

await connectDb();
await Promise.all([User, Workspace, Channel, Conversation, Message].map((m) => m.deleteMany({ ...(m === User ? { email: /@demo\.com$/ } : {}) })));
const hash = await bcrypt.hash('Password123', 10);
const [alex, sarah, john, priya] = await User.insertMany(
  ['Alex Morgan', 'Sarah Chen', 'John Davis', 'Priya Nair'].map((name) => ({ name, email: `${name.split(' ')[0].toLowerCase()}@demo.com`, password: hash, emailVerified: true }))
);
const everyone = [alex, sarah, john, priya];
const ws = await Workspace.create({
  name: 'Acme Engineering', description: 'Demo workspace', owner: alex._id,
  members: everyone.map((u, i) => ({ user: u._id, role: i === 0 ? 'owner' : i === 1 ? 'admin' : 'member' })),
});
const mk = (name, topic, extra = {}) => ({ workspace: ws._id, name, topic, createdBy: alex._id, members: everyone.map((u) => ({ user: u._id })), ...extra });
const [general, , dev] = await Channel.insertMany([
  mk('general', 'Company-wide chat', { isDefault: true }), mk('random', 'Off-topic', { isDefault: true }),
  mk('development', 'Backend, frontend and DevOps'), mk('announcements', 'Read-only vibes, important news'),
]);
await Channel.create({ ...mk('leads', 'Private lead chat', { isPrivate: true }), members: [alex, sarah].map((u) => ({ user: u._id })) });
const dm = await Conversation.create({ workspace: ws._id, participants: [alex, sarah].map((u) => ({ user: u._id })), lastPreview: 'Sounds good, shipping it today.' });

const t = (m) => new Date(Date.now() - m * 60000);
const say = (room, key, u, content, m, extra = {}) => ({ workspace: ws._id, [key]: room._id, sender: u._id, content, createdAt: t(m), updatedAt: t(m), ...extra });
await Message.insertMany([
  say(general, 'channel', alex, 'Welcome to ConnectSphere! 👋 This is a demo workspace.', 300),
  say(general, 'channel', sarah, 'Great to be here. Pinning the handbook later today.', 280),
  say(dev, 'channel', alex, 'Hey team, the backend API is ready!', 120),
  say(dev, 'channel', john, `@Alex Morgan nice, I'll integrate the frontend this afternoon.`, 110),
  say(dev, 'channel', priya, 'CI is green on main. Deploy pipeline next 🚀', 60, { reactions: [{ emoji: '🎉', users: [alex._id, sarah._id] }] }),
  say(dm, 'conversation', sarah, 'Did you review the release notes?', 45),
  say(dm, 'conversation', alex, 'Sounds good, shipping it today.', 40),
]);
console.log('Seeded. Log in with alex@demo.com / Password123');
await mongoose.disconnect();
