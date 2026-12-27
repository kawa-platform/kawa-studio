import { computed, toValue, type MaybeRefOrGetter } from 'vue';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { useApi } from '@/api/api';
import { ApiError } from '@/api/error';
import type { FlowGraphView, FlowSettingsView, FlowSummaryView, FlowWindow, TopicFlowsView, UpdateFlowSettingsRequest } from '@/api/types';
import { keys } from '@/queries/keys';

/// Flow data is live, so it is read again this often.
const REFETCH_MS = 30_000;

/// A 404 means the module is off, and a 401 was already retried with a fresh token.
const retry = (failures: number, error: Error): boolean =>
    failures < 1 && !(error instanceof ApiError && (error.code === '404' || error.code === '401'));

export function useFlowGraph(
    query: MaybeRefOrGetter<{ window: FlowWindow; cluster?: string }>,
    enabled: MaybeRefOrGetter<boolean>,
) {
    const api = useApi();
    return useQuery<FlowGraphView>({
        queryKey: computed(() => keys.flowGraph(toValue(query).window, toValue(query).cluster)),
        queryFn: () => api.getFlowGraph(toValue(query)),
        enabled: computed(() => toValue(enabled)),
        refetchInterval: REFETCH_MS,
        retry,
        // Keeps the page while another window or cluster loads. A failed load still drops the old data.
        placeholderData: (previous) => previous,
    });
}

export function useFlowSummary(
    query: MaybeRefOrGetter<{ window: FlowWindow; cluster?: string }>,
    enabled: MaybeRefOrGetter<boolean>,
) {
    const api = useApi();
    return useQuery<FlowSummaryView>({
        queryKey: computed(() => keys.flowSummary(toValue(query).window, toValue(query).cluster)),
        queryFn: () => api.getFlowSummary(toValue(query)),
        enabled: computed(() => toValue(enabled)),
        refetchInterval: REFETCH_MS,
        retry,
        // Keeps the page while another window or cluster loads. A failed load still drops the old data.
        placeholderData: (previous) => previous,
    });
}

/// The longest downstream chains the gateway lists, so that the known impact is complete.
const IMPACT_HOPS = 5;

export function useTopicFlows(
    name: MaybeRefOrGetter<string>,
    window: MaybeRefOrGetter<FlowWindow>,
    enabled: MaybeRefOrGetter<boolean>,
) {
    const api = useApi();
    return useQuery<TopicFlowsView>({
        queryKey: computed(() => keys.topicFlows(toValue(name), toValue(window))),
        queryFn: () => api.getTopicFlows(toValue(name), { window: toValue(window), hops: IMPACT_HOPS }),
        enabled: computed(() => toValue(enabled)),
        refetchInterval: REFETCH_MS,
        retry,
    });
}

export function useFlowSettings() {
    const api = useApi();
    return useQuery<FlowSettingsView>({
        queryKey: keys.flowSettings(),
        queryFn: () => api.getFlowSettings(),
    });
}

/// The gateway answers with the stored settings, which replace the cached ones straight away.
export function useUpdateFlowSettings() {
    const api = useApi();
    const client = useQueryClient();
    return useMutation<FlowSettingsView, ApiError, UpdateFlowSettingsRequest>({
        mutationFn: (request) => api.updateFlowSettings(request),
        onSuccess: (stored) => {
            client.setQueryData<FlowSettingsView>(keys.flowSettings(), stored);
            return client.invalidateQueries({ queryKey: keys.flowSettings() });
        },
    });
}
