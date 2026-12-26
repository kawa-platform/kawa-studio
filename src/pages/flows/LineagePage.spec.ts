import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';
import { ApiError } from '@/api/error';
import type { FlowGraphView } from '@/api/types';
import LineagePage from './LineagePage.vue';
import type { DrawnGraph } from './lib/graph';
import {
    application, BILLING_LINEAGE, edge, EU_ORDERS, graph, INFERRED_LINEAGE, INVOICES, ORDERS, ORDERS_V1, SCENARIO, topic,
} from './lib/graph.fixtures';

interface Call {
    query: () => unknown;
    enabled: () => boolean;
}

const mocks = await vi.hoisted(async () => {
    const { reactive } = await import('vue');
    return {
        state: reactive({
            module: 'on' as 'loading' | 'on' | 'off',
            graph: undefined as FlowGraphView | undefined,
            error: null as Error | null,
        }),
        calls: [] as Call[],
    };
});

vi.mock('./queries', async () => {
    const { computed, toValue } = await import('vue');
    return {
        useFlowGraph: (query: unknown, enabled: unknown) => {
            const call = { query: () => toValue(query), enabled: () => toValue(enabled) as boolean };
            mocks.calls.push(call);
            const data = computed(() => (call.enabled() ? mocks.state.graph : undefined));
            const error = computed(() => (call.enabled() ? mocks.state.error : null));
            const pending = computed(() => !data.value && !error.value);
            return {
                data,
                error,
                isError: computed(() => !!error.value),
                isSuccess: computed(() => !!data.value),
                isPending: pending,
                isLoading: computed(() => pending.value && call.enabled()),
                isFetching: computed(() => pending.value && call.enabled()),
            };
        },
    };
});

vi.mock('@/pages/modules/queries', async () => {
    const { computed } = await import('vue');
    return { useModuleState: () => computed(() => mocks.state.module) };
});

vi.mock('./components/FlowCanvas.vue', () => ({
    __esModule: true,
    default: {
        name: 'FlowCanvas',
        props: { graph: null, unit: null, selected: null, labels: null, showVia: Boolean },
        emits: ['select'],
        template: '<div data-canvas />',
    },
}));

async function settle() {
    await flushPromises();
    await vi.dynamicImportSettled();
    await flushPromises();
}

async function mountPage(url = '/flows/lineage?topic=orders') {
    const page = { render: () => null };
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [{ path: '/flows', component: page }, { path: '/flows/lineage', component: page }],
    });
    await router.push(url);
    const wrapper = mount(LineagePage, { global: { plugins: [router] } });
    await settle();
    return { wrapper, router };
}

type Page = Awaited<ReturnType<typeof mountPage>>['wrapper'];

const shown = (wrapper: Page) => [
    ...['off', 'loading', 'error', 'choose', 'empty', 'large']
        .filter((state) => wrapper.find(`[data-state="${state}"]`).exists()),
    ...wrapper.findAll('[data-canvas]').map(() => 'canvas'),
];
const canvas = (wrapper: Page) => wrapper.findComponent({ name: 'FlowCanvas' });
const drawn = (wrapper: Page) => canvas(wrapper).props('graph') as DrawnGraph;
const nodeIds = (wrapper: Page) => drawn(wrapper).nodes.map((node) => node.id).sort();

/// A lineage chain of this many topics, starting at `t0`.
const chain = (count: number) => graph(
    Array.from({ length: count }, (_, i) => topic(`t${i}`)),
    Array.from({ length: count - 1 }, (_, i) => edge('lineage', topic(`t${i}`).id, topic(`t${i + 1}`).id, { basis: 'transaction' })),
);

const WITH_INFERRED = graph(SCENARIO.nodes, [...SCENARIO.edges, INFERRED_LINEAGE]);

describe('LineagePage', () => {
    beforeEach(() => {
        Object.assign(mocks.state, { module: 'on', graph: WITH_INFERRED, error: null });
        mocks.calls.length = 0;
    });

    it('draws the lineage from the topic of the URL, with the via names of the whole graph', async () => {
        const { wrapper } = await mountPage();

        expect(wrapper.get('h1').text()).toBe('Lineage');
        expect(wrapper.find('nav[aria-label="Data flows views"]').exists()).toBe(true);
        expect(shown(wrapper)).toEqual(['canvas']);
        expect(nodeIds(wrapper)).toEqual([ORDERS.id, INVOICES.id, ORDERS_V1.id].sort());
        expect(canvas(wrapper).props('unit')).toBe('bytes');
        expect(canvas(wrapper).props('showVia')).toBe(true);
        expect(canvas(wrapper).props('selected')).toBe(ORDERS.id);
        expect(canvas(wrapper).props('labels')).toEqual(
            Object.fromEntries(SCENARIO.nodes.map((node) => [node.id, node.label])));
        expect(mocks.calls).toHaveLength(1);
        expect(mocks.calls[0]!.query()).toMatchObject({ window: '1h' });
        expect(mocks.calls[0]!.enabled()).toBe(true);
    });

    it('asks for a starting topic, offering all topics, and takes it on change only', async () => {
        // given
        const { wrapper, router } = await mountPage('/flows/lineage');
        expect(shown(wrapper)).toEqual(['choose']);
        const input = wrapper.get<HTMLInputElement>('input[aria-label="Topic"]');
        const options = wrapper.findAll(`datalist#${input.attributes('list')} option`);
        expect(options.map((option) => option.attributes('value')).sort())
            .toEqual(['eu.orders', 'invoices', 'orders', 'orders-v1']);

        // when typing
        input.element.value = 'orders';
        await input.trigger('input');
        await settle();

        // then
        expect(router.currentRoute.value.query.topic).toBeUndefined();

        // and on change
        await input.trigger('change');
        await settle();
        expect(router.currentRoute.value.query.topic).toBe('orders');
        expect(shown(wrapper)).toEqual(['canvas']);
    });

    it('has the window and inferred controls', async () => {
        const { wrapper, router } = await mountPage();

        await wrapper.get('select[aria-label="Window"]').setValue('24h');
        await settle();
        await wrapper.get('[aria-label="Show inferred"]').trigger('click');
        await settle();

        expect(router.currentRoute.value.query).toEqual({ topic: 'orders', window: '24h', inferred: 'false' });
        expect(mocks.calls[0]!.query()).toMatchObject({ window: '24h' });
        expect(nodeIds(wrapper)).toEqual([ORDERS.id, INVOICES.id].sort());
    });

    it('starts from the topic selected on the canvas, and ignores a cleared selection', async () => {
        const { wrapper, router } = await mountPage();

        canvas(wrapper).vm.$emit('select', null);
        await settle();
        expect(router.currentRoute.value.query.topic).toBe('orders');

        canvas(wrapper).vm.$emit('select', INVOICES.id);
        await settle();
        expect(router.currentRoute.value.query.topic).toBe('invoices');
        expect(canvas(wrapper).props('selected')).toBe(INVOICES.id);
        expect(nodeIds(wrapper)).toEqual([INVOICES.id, ORDERS_V1.id].sort());
    });

    it('selects the topic of that name in its virtual cluster, keeping the name in the URL', async () => {
        // given
        const eu = { virtualCluster: 'eu' };
        const [payments, ledger, archive] = [topic('payments', eu), topic('ledger', eu), topic('archive', eu)];
        const namesake = application('User:alice', 'payments', ['c'], 'eu');
        const lineage = (from: string, to: string) =>
            edge('lineage', from, to, { basis: 'transaction', via: namesake.id });
        mocks.state.graph = graph(
            [namesake, payments, ledger, archive], [lineage(payments.id, ledger.id), lineage(ledger.id, archive.id)]);

        // when
        const { wrapper, router } = await mountPage('/flows/lineage?topic=payments');

        // then
        expect(canvas(wrapper).props('selected')).toBe(payments.id);
        expect(nodeIds(wrapper)).toEqual([payments.id, ledger.id, archive.id].sort());

        // and another one
        canvas(wrapper).vm.$emit('select', ledger.id);
        await settle();
        expect(router.currentRoute.value.query.topic).toBe('ledger');
        expect(canvas(wrapper).props('selected')).toBe(ledger.id);
    });

    it.each(['off', 'loading'] as const)('sends no request while the module state is %s', async (state) => {
        mocks.state.module = state;

        const { wrapper } = await mountPage();

        expect(shown(wrapper)).toEqual([state]);
        expect(mocks.calls[0]!.enabled()).toBe(false);
    });

    it('is loading until the graph arrives', async () => {
        mocks.state.graph = undefined;

        expect(shown((await mountPage()).wrapper)).toEqual(['loading']);
    });

    it.each([
        ['500', 'error'],
        ['404', 'off'],
    ])('shows a %s as %s', async (code, state) => {
        mocks.state.graph = undefined;
        mocks.state.error = new ApiError(code, 'flow store unavailable');

        const { wrapper } = await mountPage();

        expect(shown(wrapper)).toEqual([state]);
        if (state === 'error') expect(wrapper.get('[data-state="error"]').text()).toContain('flow store unavailable');
    });

    it('keeps the drawing when a refetch fails, except on a 404', async () => {
        const { wrapper } = await mountPage();

        mocks.state.error = new ApiError('500', 'boom');
        await settle();
        expect(shown(wrapper)).toEqual(['canvas']);

        mocks.state.error = new ApiError('404', 'not found');
        await settle();
        expect(shown(wrapper)).toEqual(['off']);
    });

    it('names the topic and window when no lineage leads from it', async () => {
        mocks.state.graph = graph([ORDERS, EU_ORDERS, ORDERS_V1, INVOICES], [BILLING_LINEAGE]);

        const { wrapper } = await mountPage('/flows/lineage?topic=orders-v1&window=15m');

        expect(shown(wrapper)).toEqual(['empty']);
        expect(wrapper.get('[data-state="empty"]').text()).toContain('orders-v1');
        expect(wrapper.get('[data-state="empty"]').text()).toContain('15m');
    });

    it('draws 150 topics unasked, and more only on demand', async () => {
        mocks.state.graph = chain(150);
        expect(shown((await mountPage('/flows/lineage?topic=t0')).wrapper)).toEqual(['canvas']);

        mocks.state.graph = chain(151);
        const { wrapper } = await mountPage('/flows/lineage?topic=t0');
        expect(shown(wrapper)).toEqual(['large']);

        const draw = wrapper.get('button[data-draw]');
        expect(draw.text()).toBe('Draw anyway');
        await draw.trigger('click');
        await settle();
        expect(shown(wrapper)).toEqual(['canvas']);
    });

    it('shows each warning of the graph', async () => {
        mocks.state.graph = { ...WITH_INFERRED, warnings: ['records were skipped', 'the store is still loading'] };

        const { wrapper } = await mountPage();

        expect(wrapper.findAll('[data-warning]').map((warning) => warning.text()))
            .toEqual(['records were skipped', 'the store is still loading']);
    });

    it('marks lineage as the current view', async () => {
        const { wrapper } = await mountPage();

        expect(wrapper.findComponent({ name: 'FlowsNav' }).props('current')).toBe('lineage');
    });
});
