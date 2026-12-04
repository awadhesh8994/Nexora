import { Workspace } from './workspace.model.js';
import { forbidden, notFound } from '../../utils/errors.js';

export const isAdminRole = (role) => role === 'owner' || role === 'admin';

/** Loads a workspace and verifies the user belongs to it. */
export async function loadWorkspace(workspaceId, userId) {
  const ws = await Workspace.findById(workspaceId);
  if (!ws) throw notFound('Workspace not found');
  const member = ws.members.find((m) => String(m.user) === String(userId));
  if (!member) throw forbidden('You are not a member of this workspace');
  return { ws, role: member.role };
}

export async function requireAdmin(workspaceId, userId) {
  const ctx = await loadWorkspace(workspaceId, userId);
  if (!isAdminRole(ctx.role)) throw forbidden('Only workspace admins can do that');
  return ctx;
}
