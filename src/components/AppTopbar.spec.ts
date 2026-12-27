import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { mount, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AppTopbar from './AppTopbar.vue';
import { apiKey } from '@/api/api';
import type { ClusterView } from '@/api/types';

vi.mock('vue-router', () => ({
    useRoute: () => ({ meta: {} }),
}));

const CLUSTER_ID = 'MkU3OEVBNTcwNTJENDM2Qk';

function cluster(overrides: Partial<ClusterView> = {}): ClusterView {
    return { name: 'orders-cluster', clusterId: CLUSTER_ID, connected: true, ...overrides };
}

const getCluster = vi.fn<() => Promise<ClusterView>>();
let queryClient: QueryClient;
let wrapper: VueWrapper | undefined;

beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
    getCluster.mockReset();
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(() => {
    wrapper?.unmount();
    wrapper = undefined;
    queryClient.clear();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

async function mountTopbar(): Promise<VueWrapper> {
    wrapper = mount(AppTopbar, {
        global: {
            plugins: [createPinia(), [VueQueryPlugin, { queryClient }]],
            provide: { [apiKey as symbol]: { getCluster } },
        },
    });
    await vi.advanceTimersByTimeAsync(0);
    return wrapper;
}

/// What the pill shows: dot colour, visible text, tooltip, and the text left for screen readers.
function pill(topbar: VueWrapper) {
    const root = topbar.get('.cluster');
    const rest = root.element.cloneNode(true) as Element;
    rest.querySelector('.mono')?.remove();
    return {
        dot: root.get('.dot').classes().filter((name) => name !== 'dot'),
        text: root.get('.mono').text(),
        tooltip: root.attributes('title') ?? '',
        spoken: rest.textContent?.trim() ?? '',
    };
}

function expectPill(topbar: VueWrapper, dot: string, text: string, status: string): void {
    const shown = pill(topbar);
    expect(shown.dot).toEqual([dot]);
    expect(shown.text).toBe(text);
    expect(shown.tooltip).toContain(status);
    expect(shown.spoken).toContain(status);
}

describe('AppTopbar cluster pill', () => {
    it('is green with the cluster name when connected', async () => {
        getCluster.mockResolvedValue(cluster());

        const topbar = await mountTopbar();

        expectPill(topbar, 'connected', 'orders-cluster', 'Connected');
    });

    it('is red with the cluster name when disconnected', async () => {
        getCluster.mockResolvedValue(cluster({ connected: false }));

        const topbar = await mountTopbar();

        expectPill(topbar, 'disconnected', 'orders-cluster', 'Disconnected');
    });

    it('is grey with an ellipsis while loading', async () => {
        getCluster.mockReturnValue(new Promise(() => undefined));

        const topbar = await mountTopbar();

        expectPill(topbar, 'unknown', '…', 'Loading');
    });

    it('is grey and Unknown when the request fails', async () => {
        getCluster.mockRejectedValue(new Error('404'));

        const topbar = await mountTopbar();

        expectPill(topbar, 'unknown', 'Unknown', 'Status unknown');
    });

    it.each([true, false])('names the Kafka cluster id in the tooltip (connected: %s)', async (connected) => {
        getCluster.mockResolvedValue(cluster({ connected }));

        const topbar = await mountTopbar();

        expect(pill(topbar).tooltip).toContain(CLUSTER_ID);
    });

    it('never shows "null" for an unknown cluster id', async () => {
        getCluster.mockResolvedValue(cluster({ clusterId: null, connected: false }));

        const topbar = await mountTopbar();

        expectPill(topbar, 'disconnected', 'orders-cluster', 'Disconnected');
        expect(topbar.get('.cluster').html()).not.toContain('null');
    });

    it('turns Unknown when a poll fails and recovers on the next successful one', async () => {
        getCluster
            .mockResolvedValueOnce(cluster())
            .mockRejectedValueOnce(new Error('gateway down'))
            .mockResolvedValue(cluster());
        const topbar = await mountTopbar();
        expectPill(topbar, 'connected', 'orders-cluster', 'Connected');

        await vi.advanceTimersByTimeAsync(30_000);

        expect(getCluster).toHaveBeenCalledTimes(2);
        expectPill(topbar, 'unknown', 'Unknown', 'Status unknown');
        expect(pill(topbar).tooltip).not.toContain('Connected');

        await vi.advanceTimersByTimeAsync(30_000);

        expect(getCluster).toHaveBeenCalledTimes(3);
        expectPill(topbar, 'connected', 'orders-cluster', 'Connected');
    });

    it.each([
        ['connected', () => getCluster.mockResolvedValue(cluster())],
        ['loading', () => getCluster.mockReturnValue(new Promise(() => undefined))],
        ['failed', () => getCluster.mockRejectedValue(new Error('404'))],
    ])('shows no hardcoded cluster name or region when %s', async (_state, arrange) => {
        arrange();

        const topbar = await mountTopbar();

        expect(topbar.html()).not.toContain('kafka-prod');
        expect(topbar.html()).not.toContain('eu-west-1');
    });
});
