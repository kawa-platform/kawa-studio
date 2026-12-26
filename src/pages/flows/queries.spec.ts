import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, ref } from 'vue';
import { ApiError } from '@/api/error';
import type { FlowWindow } from '@/api/types';
import { keys } from '@/queries/keys';
import { graph, summary, topicFlows } from './lib/graph.fixtures';
import { useFlowGraph, useFlowSettings, useFlowSummary, useTopicFlows, useUpdateFlowSettings } from './queries';

const mocks = vi.hoisted(() => ({
    getFlowSettings: vi.fn(),
    updateFlowSettings: vi.fn(),
    getFlowGraph: vi.fn(),
    getFlowSummary: vi.fn(),
    getTopicFlows: vi.fn(),
}));

vi.mock('@/api/api', () => ({ useApi: () => mocks }));

describe('flow settings queries', () => {
    it('shows the stored settings and the new ones after a save', async () => {
        // given
        let retention = '30d';
        mocks.getFlowSettings.mockImplementation(async () => ({ retention }));
        mocks.updateFlowSettings.mockImplementation(async (request: { retention: string }) => {
            retention = request.retention;
            return { retention };
        });
        const client = new QueryClient();
        let settings!: ReturnType<typeof useFlowSettings>;
        let update!: ReturnType<typeof useUpdateFlowSettings>;
        mount(defineComponent({
            setup() {
                settings = useFlowSettings();
                update = useUpdateFlowSettings();
                return () => h('div');
            },
        }), { global: { plugins: [[VueQueryPlugin, { queryClient: client }]] } });
        await flushPromises();
        expect(settings.data.value).toEqual({ retention: '30d' });

        // when
        await update.mutateAsync({ retention: '7d' });
        await flushPromises();

        // then
        expect(mocks.updateFlowSettings).toHaveBeenCalledWith({ retention: '7d' });
        await vi.waitFor(() => expect(settings.data.value).toEqual({ retention: '7d' }));
        expect(client.getQueryData(keys.flowSettings())).toEqual({ retention: '7d' });
        client.clear();
    });
});

describe('flow graph and summary queries', () => {
    let client: QueryClient;

    beforeEach(() => {
        vi.useFakeTimers();
        client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
        mocks.getFlowGraph.mockReset().mockResolvedValue(graph([], []));
        mocks.getFlowSummary.mockReset().mockResolvedValue(summary());
        mocks.getTopicFlows.mockReset().mockResolvedValue(topicFlows());
    });

    afterEach(() => {
        client.clear();
        vi.useRealTimers();
    });

    function run(setup: () => void) {
        mount(defineComponent({
            setup() {
                setup();
                return () => h('div');
            },
        }), { global: { plugins: [[VueQueryPlugin, { queryClient: client }]] } });
    }

    it('reads nothing until enabled, then again every 30 s', async () => {
        // given
        const enabled = ref(false);
        run(() => {
            useFlowGraph({ window: '1h' }, enabled);
            useFlowSummary({ window: '1h' }, enabled);
        });
        await vi.advanceTimersByTimeAsync(0);
        expect(mocks.getFlowGraph).not.toHaveBeenCalled();
        expect(mocks.getFlowSummary).not.toHaveBeenCalled();

        // when
        enabled.value = true;
        await vi.advanceTimersByTimeAsync(0);

        // then
        expect(mocks.getFlowGraph).toHaveBeenCalledTimes(1);
        expect(client.getQueryData(keys.flowGraph('1h'))).toEqual(graph([], []));
        expect(client.getQueryData(keys.flowSummary('1h'))).toEqual(summary());
        await vi.advanceTimersByTimeAsync(30_000);
        expect(mocks.getFlowGraph).toHaveBeenCalledTimes(2);
        expect(mocks.getFlowSummary).toHaveBeenCalledTimes(2);
    });

    it('reads again when the window or cluster changes', async () => {
        const query = ref<{ window: FlowWindow; cluster?: string }>({ window: '1h' });
        run(() => void useFlowGraph(query, true));
        await vi.advanceTimersByTimeAsync(0);

        query.value = { window: '7d', cluster: 'eu' };
        await vi.advanceTimersByTimeAsync(0);

        expect(mocks.getFlowGraph).toHaveBeenLastCalledWith({ window: '7d', cluster: 'eu' });
        expect(client.getQueryData(keys.flowGraph('7d', 'eu'))).toBeDefined();
    });

    it('reads the summary again when the window or cluster changes', async () => {
        const query = ref<{ window: FlowWindow; cluster?: string }>({ window: '7d' });
        run(() => void useFlowSummary(query, true));
        await vi.advanceTimersByTimeAsync(0);

        query.value = { window: '7d', cluster: 'eu' };
        await vi.advanceTimersByTimeAsync(0);

        expect(mocks.getFlowSummary).toHaveBeenCalledTimes(2);
        expect(mocks.getFlowSummary).toHaveBeenLastCalledWith({ window: '7d', cluster: 'eu' });
        expect(client.getQueryCache().find({ queryKey: keys.flowSummary('7d', 'eu'), exact: true })).toBeDefined();
        expect(client.getQueryCache().find({ queryKey: keys.flowSummary('7d'), exact: true })).toBeDefined();
        expect(keys.flowSummary('7d', 'eu')).not.toEqual(keys.flowSummary('7d'));
    });

    it('does not retry a 404', async () => {
        mocks.getFlowGraph.mockRejectedValue(new ApiError('404', 'not found'));
        mocks.getFlowSummary.mockRejectedValue(new ApiError('404', 'not found'));

        run(() => {
            useFlowGraph({ window: '1h' }, true);
            useFlowSummary({ window: '1h' }, true);
        });
        await vi.advanceTimersByTimeAsync(1_000);

        expect(mocks.getFlowGraph).toHaveBeenCalledTimes(1);
        expect(mocks.getFlowSummary).toHaveBeenCalledTimes(1);
    });

    it('reads a topic with five hops once enabled, every 30 s and again for another topic or window', async () => {
        // given
        const name = ref('orders');
        const window = ref<FlowWindow>('1h');
        const enabled = ref(false);
        run(() => void useTopicFlows(name, window, enabled));
        await vi.advanceTimersByTimeAsync(0);
        expect(mocks.getTopicFlows).not.toHaveBeenCalled();

        // when
        enabled.value = true;
        await vi.advanceTimersByTimeAsync(30_000);

        // then
        expect(mocks.getTopicFlows).toHaveBeenCalledTimes(2);
        expect(mocks.getTopicFlows).toHaveBeenLastCalledWith('orders', { window: '1h', hops: 5 });
        expect(client.getQueryData(keys.topicFlows('orders', '1h'))).toEqual(topicFlows());

        // and for another topic and window
        name.value = 'invoices';
        window.value = '7d';
        await vi.advanceTimersByTimeAsync(0);
        expect(mocks.getTopicFlows).toHaveBeenLastCalledWith('invoices', { window: '7d', hops: 5 });
    });

    it('does not retry a 404 for a topic', async () => {
        mocks.getTopicFlows.mockRejectedValue(new ApiError('404', 'not found'));

        run(() => void useTopicFlows('orders', '1h', true));
        await vi.advanceTimersByTimeAsync(1_000);

        expect(mocks.getTopicFlows).toHaveBeenCalledTimes(1);
    });
});
