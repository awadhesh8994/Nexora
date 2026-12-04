import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

const notificationSchema = new mongoose.Schema(
  {
    user: { type: ObjectId, ref: 'User', required: true },
    workspace: { type: ObjectId, ref: 'Workspace', required: true },
    type: { type: String, enum: ['mention', 'invite'], default: 'mention' },
    from: { type: ObjectId, ref: 'User' },
    roomType: { type: String, enum: ['channel', 'conversation'] },
    roomId: ObjectId,
    message: { type: ObjectId, ref: 'Message' },
    text: String,
    readAt: Date,
  },
  { timestamps: true }
);
notificationSchema.index({ user: 1, workspace: 1, createdAt: -1 });

export const Notification = mongoose.model('Notification', notificationSchema);

export const notificationDto = (n) => ({
  id: n._id,
  type: n.type,
  workspace: n.workspace,
  roomType: n.roomType,
  roomId: n.roomId,
  message: n.message,
  text: n.text,
  from: n.from && n.from.name ? { id: n.from._id, name: n.from.name, avatar: n.from.avatar || null, avatarColor: n.from.avatarColor } : null,
  read: !!n.readAt,
  createdAt: n.createdAt,
});
