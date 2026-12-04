import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

const messageSchema = new mongoose.Schema(
  {
    workspace: { type: ObjectId, ref: 'Workspace', required: true },
    channel: { type: ObjectId, ref: 'Channel' },
    conversation: { type: ObjectId, ref: 'Conversation' },
    sender: { type: ObjectId, ref: 'User', required: true },
    content: { type: String, trim: true, maxlength: 4000, default: '' },
    attachments: [
      { _id: false, url: String, name: String, size: Number, mime: String },
    ],
    // Threads are one level deep: replies point at a top-level message.
    parent: { type: ObjectId, ref: 'Message', default: null },
    replyCount: { type: Number, default: 0 },
    lastReplyAt: Date,
    // Reactions are compact: one entry per emoji holding the user ids.
    reactions: [{ _id: false, emoji: String, users: [{ type: ObjectId, ref: 'User' }] }],
    mentions: [{ type: ObjectId, ref: 'User' }],
    pinned: { type: Boolean, default: false },
    editedAt: Date,
    deletedAt: Date,
    clientId: String, // idempotency key supplied by the client
  },
  { timestamps: true }
);

// Cursor pagination + unread counts
messageSchema.index({ channel: 1, parent: 1, _id: -1 });
messageSchema.index({ conversation: 1, parent: 1, _id: -1 });
messageSchema.index({ parent: 1, _id: 1 });
messageSchema.index({ workspace: 1, createdAt: -1 });
// Word search (stemmed, language-aware). Used by /search
messageSchema.index({ content: 'text' }, { default_language: 'none' });
// Idempotency: the same client cannot create the same message twice
messageSchema.index({ sender: 1, clientId: 1 }, { unique: true, partialFilterExpression: { clientId: { $type: 'string' } } });

export const Message = mongoose.model('Message', messageSchema);
