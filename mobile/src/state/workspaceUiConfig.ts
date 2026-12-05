import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';

import {
  buildDefaultWorkspaceUiConfig,
  fetchWorkspaceUiConfig,
  updateWorkspaceUiConfig,
  type WorkspaceUiConfig,
  type WorkspaceUiConfigPatch,
  type WorkspaceUiConfigResponse,
} from '@/api/workspaceUiConfig';
import { useSession } from '@/state/session';

export function workspaceUiConfigQueryKey(workspaceId: string | null | undefined) {
  return ['workspace-ui-config', workspaceId || 'none'] as const;
}

export function useWorkspaceUiConfig() {
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();

  const fallback = useMemo(() => buildDefaultWorkspaceUiConfig(workspaceId), [workspaceId]);

  const query = useQuery<WorkspaceUiConfigResponse>({
    queryKey: workspaceUiConfigQueryKey(workspaceId),
    queryFn: () => fetchWorkspaceUiConfig(workspaceId!),
    enabled: Boolean(workspaceId),
    staleTime: 60_000,
    retry: 1,
  });

  const mutation = useMutation<
    WorkspaceUiConfigResponse,
    Error,
    { patch: WorkspaceUiConfigPatch; reset?: boolean }
  >({
    mutationFn: ({ patch, reset }) => {
      if (!workspaceId) throw new Error('尚未选择工作区');
      return updateWorkspaceUiConfig(workspaceId, patch, { reset });
    },
    onSuccess: (res) => {
      queryClient.setQueryData(workspaceUiConfigQueryKey(workspaceId), res);
    },
  });

  const config: WorkspaceUiConfig = query.data?.config ?? fallback;

  return {
    config,
    revision: query.data?.revision ?? 0,
    isLoading: query.isLoading,
    isSaving: mutation.isPending,
    refetch: query.refetch,
    savePatch: (patch: WorkspaceUiConfigPatch) => mutation.mutateAsync({ patch }),
    resetConfig: () => mutation.mutateAsync({ patch: {}, reset: true }),
  };
}
