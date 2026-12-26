import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';
import { ApiError } from '@/api/error';
import type { FlowGraphView, FlowSummaryView } from '@/api/types';
import FlowsPage from './FlowsPage.vue';
import type { DrawnGraph } from './lib/graph';
import {
    ANALYTICS, application, BILLING, CHECKOUT, CHECKOUT_WRITES, edge, EU_ORDERS, graph, INFERRED_LINEAGE, INVOICES, ORDERS, ORDERS_V1,
    SCENARIO, summary, topic,
} from './lib/graph.fixtures';

/// One `useFlowGraph` or `useFlowSummary` call, as the page made it.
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
            month: undefined as FlowGraphView | undefined,
            summary: undefined as FlowSummaryView | undefined,
            error: null as Error | null,
            summaryError: null as Error | null,
        }),
        graphCalls: [] as Call[],
        summaryCalls: [] as Call[],
    };
});

vi.mock('./queries', async () => {
    const { computed, toValue } = await import('vue');
    /// A query result that, like the real one, has no data and no error while disabled.
    const result = (enabled: () => boolean, data: () => unknown, error: () => Error | null) => {
        const value = computed(() => (enabled() ? data() : undefined));
        const failure = computed(() => (enabled() ? error() : null));
        const pending = computed(() => !value.value && !failure.value);
        return {
            data: value,
            error: failure,
            isError: computed(() => !!failure.value),
            isSuccess: computed(() => !!value.value),
            isPending: pending,
            isLoading: computed(() => pending.value && enabled()),
            isFetching: computed(() => pending.value && enabled()),
        };
    };
    return {
        useFlowGraph: (query: unknown, enabled: unknown) => {
            const call = { query: () => toValue(query), enabled: () => toValue(enabled) as boolean };
            const month = mocks.graphCalls.push(call) % 2 === 0;
            return result(call.enabled, () => (month ? mocks.state.month : mocks.state.graph),
                () => (month ? null : mocks.state.error));
        },
        useFlowSummary: (query: unknown, enabled: unknown) => {
            const call = { query: () => toValue(query), enabled: () => toValue(enabled) as boolean };
            mocks.summaryCalls.push(call);
            return result(call.enabled, () => mocks.state.summary, () => mocks.state.summaryError);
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
        props: ['graph', 'unit', 'selected'],
        emits: ['select'],
        template: '<div data-canvas />',
    },
}));

async function settle() {
    await flushPromises();
    await vi.dynamicImportSettled();
    await flushPromises();
}

async function mountPage(url = '/flows') {
    const page = { render: () => null };
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/flows', component: page }] });
    await router.push(url);
    const wrapper = mount(FlowsPage, { global: { plugins: [router], stubs: { RouterLink: true } } });
    await settle();
    return wrapper;
}

type Page = Awaited<ReturnType<typeof mountPage>>;

/// What the page shows in place of, or as, the canvas. There is always exactly one.
const shown = (wrapper: Page) => [
    ...['off', 'loading', 'error', 'empty', 'large'].filter((state) => wrapper.find(`[data-state="${state}"]`).exists()),
    ...wrapper.findAll('[data-canvas]').map(() => 'canvas'),
];

const canvas = (wrapper: Page) => wrapper.findComponent({ name: 'FlowCanvas' });
const drawn = (wrapper: Page) => canvas(wrapper).props('graph') as DrawnGraph;
const nodeIds = (wrapper: Page) => drawn(wrapper).nodes.map((node) => node.id).sort();

const control = (wrapper: Page, label: string) => wrapper.get(`[aria-label="${label}"]`);

async function choose(wrapper: Page, label: string, value: string) {
    await control(wrapper, label).setValue(value);
    await settle();
}

async function toggle(wrapper: Page, label: string) {
    await control(wrapper, label).trigger('click');
    await settle();
}

const main = () => mocks.graphCalls[0]!;
const month = () => mocks.graphCalls[1]!;

const topics = (count: number) => graph(Array.from({ length: count }, (_, i) => topic(`t${i}`)), []);

describe('FlowsPage', () => {
    beforeEach(() => {
        Object.assign(mocks.state, {
            module: 'on', graph: SCENARIO, month: undefined, summary: summary(), error: null, summaryError: null,
        });
        mocks.graphCalls.length = 0;
        mocks.summaryCalls.length = 0;
    });

    it('draws the graph of the last hour in bytes, with the badges of the summary', async () => {
        // when
        const wrapper = await mountPage();

        // then
        expect(shown(wrapper)).toEqual(['canvas']);
        expect(nodeIds(wrapper)).toEqual(SCENARIO.nodes.map((node) => node.id).sort());
        expect(drawn(wrapper).nodes.find((node) => node.id === ORDERS_V1.id)?.badges).toEqual(['no reader']);
        expect(canvas(wrapper).props('unit')).toBe('bytes');
        expect(main().query()).toMatchObject({ window: '1h' });
        expect(main().enabled()).toBe(true);
        expect(month().enabled()).toBe(false);
        expect(mocks.summaryCalls[0]!.query()).toEqual({ window: '1h' });
        expect(mocks.summaryCalls[0]!.enabled()).toBe(true);
    });

    it('offers the switch between the data flows views', async () => {
        expect((await mountPage()).find('nav[aria-label="Data flows views"]').exists()).toBe(true);
    });

    it('asks for the chosen window and hands the chosen unit to the canvas', async () => {
        const wrapper = await mountPage();

        await choose(wrapper, 'Window', '24h');
        await choose(wrapper, 'Unit', 'records');

        expect(main().query()).toMatchObject({ window: '24h' });
        expect(mocks.summaryCalls[0]!.query()).toEqual({ window: '24h' });
        expect(canvas(wrapper).props('unit')).toBe('records');
    });

    it('filters by principal and topic prefix', async () => {
        const wrapper = await mountPage();

        await choose(wrapper, 'Principal', 'billing');
        expect(nodeIds(wrapper)).toEqual([BILLING.id, INVOICES.id, ORDERS.id].sort());

        await choose(wrapper, 'Principal', '');
        await choose(wrapper, 'Topic prefix', 'eu.');
        expect(nodeIds(wrapper)).toEqual([ANALYTICS.id, EU_ORDERS.id, ORDERS.id].sort());
    });

    it('shows inferred lineage until it is switched off', async () => {
        mocks.state.graph = graph(SCENARIO.nodes, [...SCENARIO.edges, INFERRED_LINEAGE]);
        const wrapper = await mountPage();
        expect(control(wrapper, 'Show inferred').attributes('aria-checked')).toBe('true');
        expect(drawn(wrapper).edges).toHaveLength(SCENARIO.edges.length + 1);

        await toggle(wrapper, 'Show inferred');

        expect(drawn(wrapper).edges).toHaveLength(SCENARIO.edges.length);
    });

    it('offers the virtual cluster only when there is more than one, and asks the gateway for it', async () => {
        expect((await mountPage()).find('[aria-label="Virtual cluster"]').exists()).toBe(false);

        mocks.graphCalls.length = 0;
        mocks.summaryCalls.length = 0;
        mocks.state.graph = graph([ORDERS, topic('payments', { virtualCluster: 'eu' })], []);
        const wrapper = await mountPage();
        await choose(wrapper, 'Virtual cluster', 'eu');

        expect(main().query()).toMatchObject({ window: '1h', cluster: 'eu' });
        expect(mocks.summaryCalls[0]!.query()).toEqual({ window: '1h', cluster: 'eu' });
    });

    it.each(['topology', 'lists'])('asks for the summary of the cluster in the URL on the %s', async (view) => {
        await mountPage(`/flows?view=${view}&cluster=eu`);

        expect(mocks.summaryCalls[0]!.query()).toEqual({ window: '1h', cluster: 'eu' });
    });

    it('keeps the virtual cluster control while a cluster is chosen', async () => {
        const wrapper = await mountPage('/flows?cluster=default');

        expect((control(wrapper, 'Virtual cluster').element as HTMLSelectElement).value).toBe('default');
    });

    it('adds what was idle in the last 30 days when asked to', async () => {
        // given
        mocks.state.graph = graph([CHECKOUT, ORDERS], [CHECKOUT_WRITES]);
        mocks.state.month = SCENARIO;
        const wrapper = await mountPage();
        expect(control(wrapper, 'Show idle').attributes('aria-checked')).toBe('false');
        expect(wrapper.find('[data-idle-note]').exists()).toBe(false);

        // when
        await toggle(wrapper, 'Show idle');

        // then
        expect(month().enabled()).toBe(true);
        expect(month().query()).toMatchObject({ window: '30d' });
        expect(nodeIds(wrapper)).toHaveLength(SCENARIO.nodes.length);
        expect(drawn(wrapper).nodes.find((node) => node.id === BILLING.id)?.idle).toBe(true);
        expect(drawn(wrapper).nodes.find((node) => node.id === ORDERS.id)?.idle).toBe(false);
        expect(wrapper.get('[data-idle-note]').text()).toBe('Flows older than 30 days are not shown.');
    });

    it('has nothing idle to add at the 30 day window', async () => {
        const wrapper = await mountPage('/flows?window=30d&idle=true');

        expect(control(wrapper, 'Show idle').attributes('disabled')).toBeDefined();
        expect(month().enabled()).toBe(false);
    });

    it.each(['off', 'loading'] as const)('sends no request while the module state is %s', async (state) => {
        mocks.state.module = state;

        const wrapper = await mountPage('/flows?idle=true');

        expect(shown(wrapper)).toEqual([state]);
        expect(mocks.graphCalls.map((call) => call.enabled())).toEqual([false, false]);
        expect(mocks.summaryCalls[0]!.enabled()).toBe(false);
    });

    it('is loading until the graph arrives', async () => {
        mocks.state.graph = undefined;

        expect(shown(await mountPage())).toEqual(['loading']);
    });

    it('treats a 404 as the module being off', async () => {
        mocks.state.graph = undefined;
        mocks.state.error = new ApiError('404', 'not found');

        expect(shown(await mountPage())).toEqual(['off']);
    });

    it('shows why the graph could not be read', async () => {
        mocks.state.graph = undefined;
        mocks.state.error = new ApiError('500', 'flow store unavailable');

        const wrapper = await mountPage();

        expect(shown(wrapper)).toEqual(['error']);
        expect(wrapper.get('[data-state="error"]').text()).toContain('flow store unavailable');
    });

    it('names the window when there are no flows in it', async () => {
        mocks.state.graph = graph([], []);

        const wrapper = await mountPage('/flows?window=15m');

        expect(shown(wrapper)).toEqual(['empty']);
        expect(wrapper.get('[data-state="empty"]').text()).toContain('15m');
    });

    it('draws 150 nodes unasked, and more only on demand', async () => {
        mocks.state.graph = topics(150);
        expect(shown(await mountPage())).toEqual(['canvas']);

        mocks.state.graph = topics(151);
        const wrapper = await mountPage('/flows?view=topology');
        expect(shown(wrapper)).toEqual(['large']);

        const draw = wrapper.get('button[data-draw]');
        expect(draw.text()).toBe('Draw anyway');
        await draw.trigger('click');
        await settle();
        expect(shown(wrapper)).toEqual(['canvas']);
    });

    it('counts only the nodes left after the filters against the limit', async () => {
        mocks.state.graph = graph([...SCENARIO.nodes, ...topics(150).nodes], SCENARIO.edges);

        const wrapper = await mountPage('/flows?view=topology&principal=billing');

        expect(shown(wrapper)).toEqual(['canvas']);
    });

    it('shows each warning of the graph', async () => {
        mocks.state.graph = { ...SCENARIO, warnings: ['records were skipped', 'the store is still loading'] };

        const wrapper = await mountPage();

        expect(wrapper.findAll('[data-warning]').map((warning) => warning.text()))
            .toEqual(['records were skipped', 'the store is still loading']);
    });

    it('shows the side panel of the selected node until it is closed', async () => {
        const wrapper = await mountPage();
        expect(wrapper.find('[data-node-panel]').exists()).toBe(false);

        canvas(wrapper).vm.$emit('select', ORDERS.id);
        await settle();

        expect(wrapper.get('aside[data-node-panel]').text()).toContain('checkout');
        expect(canvas(wrapper).props('selected')).toBe(ORDERS.id);

        await wrapper.get('[data-node-panel] button[aria-label="Close"]').trigger('click');
        expect(wrapper.find('[data-node-panel]').exists()).toBe(false);
        expect(canvas(wrapper).props('selected')).toBeNull();
    });

    it('removes the side panel when its node leaves the graph', async () => {
        const wrapper = await mountPage();
        canvas(wrapper).vm.$emit('select', ORDERS_V1.id);
        await settle();

        mocks.state.graph = graph([CHECKOUT, ORDERS], [CHECKOUT_WRITES]);
        await settle();

        expect(wrapper.find('[data-node-panel]').exists()).toBe(false);
    });
});

describe('FlowsPage views and focus', () => {
    beforeEach(() => {
        Object.assign(mocks.state, {
            module: 'on', graph: SCENARIO, month: undefined, summary: summary(), error: null, summaryError: null,
        });
        mocks.graphCalls.length = 0;
        mocks.summaryCalls.length = 0;
    });

    const query = (wrapper: Page) => wrapper.vm.$router.currentRoute.value.query;
    const lists = (wrapper: Page) => wrapper.findComponent({ name: 'FlowLists' });
    const current = (wrapper: Page) => wrapper.findComponent({ name: 'FlowsNav' }).props('current');
    const has = (wrapper: Page, selector: string) => wrapper.find(selector).exists();

    async function click(wrapper: Page, selector: string) {
        await wrapper.get(selector).trigger('click');
        await settle();
    }

    it('shows the lists of the whole graph when asked, with only their controls', async () => {
        const wrapper = await mountPage('/flows?view=lists&unit=records');

        expect(has(wrapper, '[data-view="lists"]')).toBe(true);
        expect(shown(wrapper)).toEqual([]);
        expect(current(wrapper)).toBe('lists');
        expect(lists(wrapper).props('unit')).toBe('records');
        expect(lists(wrapper).props('summary')).toEqual(summary());
        expect((lists(wrapper).props('graph') as DrawnGraph).nodes).toHaveLength(SCENARIO.nodes.length);
        expect(['Window', 'Unit'].map((label) => has(wrapper, `[aria-label="${label}"]`))).toEqual([true, true]);
        for (const label of ['Principal', 'Topic prefix', 'Show inferred', 'Show idle', 'Virtual cluster']) {
            expect(has(wrapper, `[aria-label="${label}"]`)).toBe(false);
        }
    });

    it('opens on the topology up to 150 nodes and on the lists above', async () => {
        mocks.state.graph = topics(150);
        const small = await mountPage();
        expect(shown(small)).toEqual(['canvas']);
        expect(current(small)).toBe('topology');

        mocks.state.graph = topics(151);
        const large = await mountPage();
        expect(has(large, '[data-view="lists"]')).toBe(true);
        expect(shown(large)).toEqual([]);
    });

    it('does not count idle nodes when choosing what to open on', async () => {
        mocks.state.month = topics(151);

        const wrapper = await mountPage('/flows?idle=true');

        expect(has(wrapper, '[data-view="lists"]')).toBe(false);
    });

    it('is empty before it is a list or a focus', async () => {
        mocks.state.graph = graph([], []);

        expect(shown(await mountPage('/flows?view=lists'))).toEqual(['empty']);
        expect(shown(await mountPage(`/flows?focus=${ORDERS.id}`))).toEqual(['empty']);
    });

    it('opens the neighbourhood of what is picked in the lists', async () => {
        const wrapper = await mountPage('/flows?view=lists');

        lists(wrapper).vm.$emit('open', ORDERS.id);
        await settle();

        expect(query(wrapper)).toEqual({ view: 'lists', focus: ORDERS.id });
        expect(shown(wrapper)).toEqual(['canvas']);
        expect(has(wrapper, '[data-view="lists"]')).toBe(false);
        expect(current(wrapper)).toBe('topology');
    });

    it('draws the focused neighbourhood, unfiltered, one more hop at a time', async () => {
        // given
        const wrapper = await mountPage(`/flows?focus=${ORDERS.id}&principal=billing&prefix=eu.`);
        expect(wrapper.get('[data-focus]').text()).toContain('orders');
        expect(nodeIds(wrapper)).toContain(CHECKOUT.id);
        expect(nodeIds(wrapper)).not.toContain(INVOICES.id);
        expect(['Principal', 'Topic prefix', 'Show inferred'].filter((label) => has(wrapper, `[aria-label="${label}"]`)))
            .toEqual([]);
        expect(wrapper.get('button[data-expand]').text()).toBe('Expand');

        // when
        await click(wrapper, 'button[data-expand]');

        // then
        expect(query(wrapper).hops).toBe('2');
        expect(nodeIds(wrapper)).toContain(INVOICES.id);

        await click(wrapper, 'button[data-expand]');
        expect(wrapper.get('button[data-expand]').attributes('disabled')).toBeDefined();
    });

    it('shows everything again, keeping the window', async () => {
        const wrapper = await mountPage(`/flows?window=7d&focus=${ORDERS.id}&hops=2`);
        const unfocus = wrapper.get('button[data-unfocus]');
        expect(unfocus.text()).toBe('Show everything');

        await unfocus.trigger('click');
        await settle();

        expect(query(wrapper)).toEqual({ window: '7d' });
        expect(nodeIds(wrapper)).toHaveLength(SCENARIO.nodes.length);
        expect(has(wrapper, '[data-focus]')).toBe(false);
    });

    it('includes idle flows in the neighbourhood when they are shown', async () => {
        mocks.state.graph = graph([CHECKOUT, ORDERS], [CHECKOUT_WRITES]);
        mocks.state.month = SCENARIO;

        const wrapper = await mountPage(`/flows?focus=${ORDERS.id}&idle=true`);

        expect(nodeIds(wrapper)).toContain(BILLING.id);
    });

    it('says that the focused node is not in the window', async () => {
        const wrapper = await mountPage('/flows?focus=topic:default:gone&window=15m');

        const missing = wrapper.get('[data-state="missing"]').text();
        expect(missing).toContain('gone');
        expect(missing).not.toContain('topic:');
        expect(missing).not.toContain('default');
        expect(missing).toContain('15m');
        expect(shown(wrapper)).toEqual([]);
        expect(has(wrapper, 'button[data-unfocus]')).toBe(true);
    });

    it('names a missing application of another virtual cluster by principal and label', async () => {
        const wrapper = await mountPage('/flows?focus=app:eu:User:a:billing');

        const missing = wrapper.get('[data-state="missing"]').text();
        expect(missing).toContain('User:a:billing');
        expect(missing).not.toContain('app:');
        expect(missing).not.toContain('eu:');
    });

    it('limits the neighbourhood, not the whole graph, to what is drawn unasked', async () => {
        mocks.state.graph = graph([...SCENARIO.nodes, ...topics(150).nodes], SCENARIO.edges);
        expect(shown(await mountPage(`/flows?focus=${ORDERS.id}`))).toEqual(['canvas']);

        const readers = Array.from({ length: 151 }, (_, i) => application('p', `reader-${i}`));
        mocks.state.graph = graph([ORDERS, ...readers], readers.map((reader) => edge('reads', ORDERS.id, reader.id)));
        const wrapper = await mountPage(`/flows?focus=${ORDERS.id}`);
        expect(shown(wrapper)).toEqual(['large']);

        await click(wrapper, 'button[data-draw]');
        expect(shown(wrapper)).toEqual(['canvas']);
    });

    it('warns about a failed summary as lists there and as badges on the topology', async () => {
        mocks.state.summary = undefined;
        mocks.state.summaryError = new ApiError('500', 'boom');
        const warnings = (wrapper: Page) => wrapper.findAll('[data-warning]').map((warning) => warning.text());

        const listed = await mountPage('/flows?view=lists');
        expect(warnings(listed)).toEqual(['The lists could not be loaded.']);
        expect(has(listed, 'input[aria-label="Search"]')).toBe(true);

        expect(warnings(await mountPage())).toEqual(['Badges could not be loaded.']);
    });
});
