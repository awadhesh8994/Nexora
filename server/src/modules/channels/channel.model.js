import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

const channelSchema = new mongoose.Schema(
  {
    workspace: { type: ObjectId, ref: 'Workspace', required: true },
    name: { type: String, required: true, trim: true, lowercase: true, maxlength: 40 },
    topic: { type: String, trim: true, maxlength: 120, default: '' },
    description: { type: String, trim: true, maxlength: 500, default: '' },
    isPrivate: { type: Boolean, default: false },
    isDefault: { type: Boolean, default: false },
    createdBy: { type: ObjectId, ref: 'User' },
    members: [
      {
        _id: false,
        user: { type: ObjectId, ref: 'User', required: true },
        lastRead: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true }
);
channelSchema.index({ workspace: 1, name: 1 }, { unique: true });
channelSchema.index({ 'members.user': 1 });

export const Channel = mongoose.model('Channel', channelSchema);
