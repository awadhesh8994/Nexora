import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

const conversationSchema = new mongoose.Schema(
  {
    workspace: { type: ObjectId, ref: 'Workspace', required: true },
    isGroup: { type: Boolean, default: false },
    name: { type: String, trim: true, maxlength: 60, default: '' },
    participants: [
      {
        _id: false,
        user: { type: ObjectId, ref: 'User', required: true },
        lastRead: { type: Date, default: Date.now },
      },
    ],
    lastMessageAt: { type: Date, default: Date.now },
    lastPreview: { type: String, default: '' },
  },
  { timestamps: true }
);
conversationSchema.index({ workspace: 1, 'participants.user': 1 });

export const Conversation = mongoose.model('Conversation', conversationSchema);
