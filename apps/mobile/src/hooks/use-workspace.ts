import { useSession } from '@/hooks/use-session';

/**
 * The workspace notes and journal entries are read from and written to: the user's personal
 * workspace (every account has exactly one). Null until the profile with its workspaces has
 * loaded; `reload` fetches it again, e.g. when it failed right after sign-in.
 */
export function useWorkspace() {
  const { workspaces, reloadProfile } = useSession();
  const workspace = workspaces.find((item) => item.kind === 'personal') ?? workspaces[0] ?? null;
  return { workspaceId: workspace?.id ?? null, reload: reloadProfile };
}
