import mongoose from 'mongoose';

const auditSchema = new mongoose.Schema(
  {
    workspace: { type: mongoose.Schema.Types.ObjectId, ref: 'Workspace', index: true },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    action: String,
    detail: String,
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);
export const AuditLog = mongoose.model('AuditLog', auditSchema);

export const audit = (workspace, actor, action, detail = '') =>
  AuditLog.create({ workspace, actor, action, detail }).catch(() => {});
