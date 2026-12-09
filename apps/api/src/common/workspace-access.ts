import { NotFoundException } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';

import type { DbExecutor } from '../db';
import { workspaceMembers } from '../db/schema';

/** Who is acting, and in which workspace. */
export type WorkspaceScope = { userId: string; workspaceId: string };

/**
 * Throws 404 unless the user belongs to the workspace. 404 rather than 403, so ids of other
 * people's workspaces don't leak.
 */
export async function assertWorkspaceMember(
  executor: DbExecutor,
  scope: WorkspaceScope,
): Promise<void> {
  const [membership] = await executor
    .select({ userId: workspaceMembers.userId })
    .from(workspaceMembers)
    .where(
      and(
        eq(workspaceMembers.workspaceId, scope.workspaceId),
        eq(workspaceMembers.userId, scope.userId),
      ),
    )
    .limit(1);
  if (!membership) {
    throw new NotFoundException('Workspace not found.');
  }
}
