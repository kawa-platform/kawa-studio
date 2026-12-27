import { useQuery } from '@tanstack/vue-query';
import { useApi } from '@/api/api';
import type { ClusterView } from '@/api/types';
import { keys } from '@/queries/keys';

/// The upstream cluster, polled so the topbar follows its state.
export function useCluster() {
    const api = useApi();
    return useQuery<ClusterView>({
        queryKey: keys.cluster(),
        queryFn: () => api.getCluster(),
        refetchInterval: 30_000,
        // A poll made while the browser is offline must fail, not pause and keep the old state.
        networkMode: 'always',
    });
}
