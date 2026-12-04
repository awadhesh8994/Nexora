import mongoose from 'mongoose';

const COLORS = ['#5eead4', '#7dd3fc', '#a5b4fc', '#f0abfc', '#fda4af', '#fcd34d', '#86efac', '#fdba74'];

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 50 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true, select: false },
    avatar: String,
    avatarColor: { type: String, default: () => COLORS[Math.floor(Math.random() * COLORS.length)] },
    // The status the person chose. They only appear as this while connected; otherwise "offline".
    status: { type: String, enum: ['online', 'offline', 'away', 'busy'], default: 'online' },
    statusText: { type: String, maxlength: 80, default: '' },
    lastSeen: Date,
    emailVerified: { type: Boolean, default: false },
    mutedRooms: [String], // 'channel:<id>' | 'conversation:<id>'
    deletedAt: Date,
    verifyTokenHash: { type: String, select: false },
    resetTokenHash: { type: String, select: false },
    resetExpires: { type: Date, select: false },
  },
  { timestamps: true }
);

export const User = mongoose.model('User', userSchema);

export const publicUser = (u) => ({
  id: u._id,
  name: u.name,
  email: u.email,
  avatar: u.avatar || null,
  avatarColor: u.avatarColor,
  status: u.status,
  statusText: u.statusText || '',
  emailVerified: u.emailVerified,
  mutedRooms: u.mutedRooms || [],
  createdAt: u.createdAt,
});
