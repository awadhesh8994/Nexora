import mongoose from 'mongoose';
import { randomToken } from '../../utils/tokens.js';

const { ObjectId } = mongoose.Schema.Types;

const workspaceSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    description: { type: String, trim: true, maxlength: 300, default: '' },
    owner: { type: ObjectId, ref: 'User', required: true },
    inviteCode: { type: String, unique: true, default: () => randomToken(6) },
    members: [
      {
        _id: false,
        user: { type: ObjectId, ref: 'User', required: true },
        role: { type: String, enum: ['owner', 'admin', 'member'], default: 'member' },
        joinedAt: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true }
);
workspaceSchema.index({ 'members.user': 1 });

export const Workspace = mongoose.model('Workspace', workspaceSchema);
