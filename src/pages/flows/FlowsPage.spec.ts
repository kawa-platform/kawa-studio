import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';
import { ApiError } from '@/api/error';
import type { FlowGraphView, FlowSummaryView } from '@/api/types';
import FlowSearch from './components/FlowSearch.vue';
import FlowSuggestions from './components/FlowSuggestions.vue';
import FlowsPage from './FlowsPage.vue';
import type { Item } from './lib/chips';
import { edgeKey, type DrawnGraph } from './lib/graph';
import {
    ANALYTICS, ANALYTICS_READS_EU, ANALYTICS_READS_INVOICES, application, BILLING, BILLING_READS, BILLING_WRITES,
    CHECKOUT, CHECKOUT_WRITES, edge, EMAIL, EMAIL_READS, EU_ORDERS, graph, INFERRED_LINEAGE, INVOICES, LEGACY, ORDERS,
    ORDERS_V1, SCENARIO, summary, topic, UNKNOWN, UNKNOWN_READS,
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
            mocks.graphCalls.push(call);
            return result(call.enabled, () => mocks.state.graph, () => mocks.state.error);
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
        props: ['graph', 'selected', 'viewKey', 'path', 'labels', 'marked', 'faded', 'likely'],
        emits: ['select'],
        template: '<div data-canvas />',
    },
}));

beforeEach(() => {
    Object.assign(mocks.state, { module: 'on', graph: SCENARIO, summary: summary(), error: null, summaryError: null });
    mocks.graphCalls.length = 0;
    mocks.summaryCalls.length = 0;
});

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

const showing = (...ids: string[]) => `/flows?${ids.map((id) => `show=${id}`).join('&')}`;

/// What the page shows in place of, or as, the canvas. There is always exactly one.
const shown = (wrapper: Page) => [
    ...['off', 'loading', 'error', 'start', 'missing', 'large']
        .filter((state) => wrapper.find(`[data-state="${state}"]`).exists()),
    ...wrapper.findAll('[data-canvas]').map(() => 'canvas'),
];

const canvas = (wrapper: Page) => wrapper.findComponent({ name: 'FlowCanvas' });
const drawn = (wrapper: Page) => canvas(wrapper).props('graph') as DrawnGraph;
const nodeIds = (wrapper: Page) => drawn(wrapper).nodes.map((node) => node.id).sort();
const edgeKeys = (wrapper: Page) => drawn(wrapper).edges.map((e) => e.key).sort();
const setOf = (wrapper: Page, prop: 'marked' | 'faded' | 'likely') =>
    [...((canvas(wrapper).props(prop) as ReadonlySet<string> | undefined) ?? [])].sort();
const ids = (...nodes: { id: string }[]) => nodes.map((node) => node.id).sort();

const chips = (wrapper: Page) => wrapper.findAll('[data-chip]').map((chip) => chip.text());
const warnings = (wrapper: Page) => wrapper.findAll('[data-warning]').map((warning) => warning.text());
const panel = (wrapper: Page) => wrapper.find('aside[data-node-panel]');
const searchable = (wrapper: Page) => (wrapper.findComponent(FlowSearch).props('items') as Item[]).map((item) => item.id);

async function click(wrapper: Page, selector: string) {
    await wrapper.get(selector).trigger('click');
    await settle();
}

async function choose(wrapper: Page, label: string, value: string) {
    await wrapper.get(`[aria-label="${label}"]`).setValue(value);
    await settle();
}

async function select(wrapper: Page, id: string) {
    canvas(wrapper).vm.$emit('select', id);
    await settle();
}

/// `orders` with that many readers, so one node more than that.
const readBy = (count: number) => {
    const readers = Array.from({ length: count }, (_, i) => application('p', `reader-${i}`));
    return graph([ORDERS, ...readers], readers.map((reader) => edge('reads', ORDERS.id, reader.id)));
};

describe('FlowsPage', () => {
    it('is one page about the last hour, without tabs', async () => {
        const wrapper = await mountPage();

        expect(wrapper.get('h1').text()).toBe('Data flows');
        expect(wrapper.get('.lede').text()).toBe('See who writes and reads your topics, and where the data goes. '
            + 'Choose a topic or application to see what is around it.');
        expect(wrapper.find('nav').exists()).toBe(false);
        const window = wrapper.get('select[aria-label="Time window"]');
        expect((window.element as HTMLSelectElement).value).toBe('1h');
        expect(window.findAll('option').map((option) => option.text()))
            .toEqual(['Last 15 minutes', 'Last hour', 'Last 24 hours', 'Last 7 days', 'Last 30 days']);
    });

    it('makes one graph and one summary call, for the chosen window', async () => {
        const wrapper = await mountPage();
        expect(mocks.graphCalls).toHaveLength(1);
        expect(mocks.summaryCalls).toHaveLength(1);
        expect(mocks.graphCalls[0]!.query()).toMatchObject({ window: '1h' });
        expect(mocks.graphCalls[0]!.enabled()).toBe(true);
        expect(mocks.summaryCalls[0]!.query()).toEqual({ window: '1h' });

        await choose(wrapper, 'Time window', '24h');

        expect(mocks.graphCalls[0]!.query()).toMatchObject({ window: '24h' });
        expect(mocks.summaryCalls[0]!.query()).toEqual({ window: '24h' });
    });

    it('offers the virtual cluster only when there is more than one, and asks the gateway for it', async () => {
        expect((await mountPage()).find('[aria-label="Virtual cluster"]').exists()).toBe(false);

        mocks.graphCalls.length = 0;
        mocks.summaryCalls.length = 0;
        mocks.state.graph = graph([ORDERS, topic('payments', { virtualCluster: 'eu' })], []);
        const wrapper = await mountPage();
        await choose(wrapper, 'Virtual cluster', 'eu');

        expect(mocks.graphCalls[0]!.query()).toMatchObject({ window: '1h', cluster: 'eu' });
        expect(mocks.summaryCalls[0]!.query()).toEqual({ window: '1h', cluster: 'eu' });
    });

    it('keeps the virtual cluster control while a cluster is chosen', async () => {
        const wrapper = await mountPage('/flows?cluster=default');

        const control = wrapper.get('select[aria-label="Virtual cluster"]');
        expect((control.element as HTMLSelectElement).value).toBe('default');
    });

    it.each(['off', 'loading'] as const)('sends no request while the module state is %s', async (state) => {
        mocks.state.module = state;

        const wrapper = await mountPage(showing(ORDERS.id));

        expect(shown(wrapper)).toEqual([state]);
        expect(mocks.graphCalls.map((call) => call.enabled())).toEqual([false]);
        expect(mocks.summaryCalls[0]!.enabled()).toBe(false);
    });

    it('is loading until the graph arrives, without judging the chips yet', async () => {
        mocks.state.graph = undefined;

        const wrapper = await mountPage(showing('topic:default:gone'));

        expect(shown(wrapper)).toEqual(['loading']);
        expect(chips(wrapper)).toHaveLength(1);
        expect(chips(wrapper)[0]).not.toContain('no traffic');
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

    it('keeps what is drawn when a refetch fails, except on a 404', async () => {
        const wrapper = await mountPage(showing(ORDERS.id));

        mocks.state.error = new ApiError('500', 'boom');
        await settle();
        expect(shown(wrapper)).toEqual(['canvas']);

        mocks.state.error = new ApiError('404', 'not found');
        await settle();
        expect(shown(wrapper)).toEqual(['off']);
    });

    it('shows each warning of the graph, and one for a failed summary', async () => {
        mocks.state.graph = { ...SCENARIO, warnings: ['records were skipped', 'the store is still loading'] };
        expect(warnings(await mountPage())).toEqual(['records were skipped', 'the store is still loading']);

        mocks.state.graph = SCENARIO;
        mocks.state.summary = undefined;
        mocks.state.summaryError = new ApiError('500', 'boom');
        expect(warnings(await mountPage())).toEqual(['Some details could not be loaded.']);
    });
});

describe('FlowsPage canvas', () => {
    it('starts blank, with suggestions that add to the canvas', async () => {
        mocks.state.graph = { ...SCENARIO, generatedAt: '2026-12-25T12:00:00Z' };
        const wrapper = await mountPage();

        expect(shown(wrapper)).toEqual(['start']);
        expect(wrapper.findComponent(FlowSearch).exists()).toBe(false);
        expect(wrapper.find('input[aria-label="Filter by name"]').exists()).toBe(true);
        expect(wrapper.findAll('select[aria-label="Time window"]')).toHaveLength(1);
        expect(chips(wrapper)).toEqual([]);
        expect(wrapper.find('button[data-clear]').exists()).toBe(false);
        const suggestions = wrapper.findComponent(FlowSuggestions);
        expect(suggestions.props('now')).toBe('2026-12-25T12:00:00Z');
        expect((suggestions.props('graph') as DrawnGraph).nodes).toHaveLength(SCENARIO.nodes.length);

        suggestions.vm.$emit('add', ORDERS.id);
        await settle();

        expect(shown(wrapper)).toEqual(['canvas']);
        expect(chips(wrapper)).toHaveLength(1);
        expect(wrapper.get('.lede').text()).toBe('See who writes and reads your topics, and where the data goes.');
        expect(wrapper.findComponent(FlowSearch).exists()).toBe(true);
        expect(wrapper.findAll('select[aria-label="Time window"]')).toHaveLength(1);
    });

    it('names the window when it has no traffic at all, without suggestions', async () => {
        mocks.state.graph = graph([], []);

        const wrapper = await mountPage('/flows?window=15m');

        expect(shown(wrapper)).toEqual(['start']);
        expect(wrapper.get('[data-state="start"]').text()).toContain('No traffic in the last 15 minutes');
        expect(wrapper.findComponent(FlowSuggestions).exists()).toBe(false);
        expect(wrapper.findComponent(FlowSearch).exists()).toBe(true);
    });

    it('adds what is searched for, and no longer offers it', async () => {
        const wrapper = await mountPage(showing(CHECKOUT.id));
        expect(searchable(wrapper)).toContain(ORDERS.id);

        await wrapper.get('input[aria-label="Add to canvas"]').setValue('orders');
        await click(wrapper, 'button[data-result]');

        expect(wrapper.vm.$router.currentRoute.value.fullPath).toContain('show=');
        expect(chips(wrapper)).toHaveLength(2);
        expect(chips(wrapper)[1]).toContain('orders');
        expect(searchable(wrapper)).not.toContain(ORDERS.id);
        expect(searchable(wrapper)).toContain(INVOICES.id);
    });

    it('draws what is around the chips, marked, in bytes, with badges and without lineage', async () => {
        const wrapper = await mountPage(showing(ORDERS.id, ORDERS_V1.id));

        expect(shown(wrapper)).toEqual(['canvas']);
        expect(nodeIds(wrapper)).toEqual(
            ids(ORDERS, EU_ORDERS, CHECKOUT, BILLING, UNKNOWN, ANALYTICS, ORDERS_V1, LEGACY));
        expect(drawn(wrapper).edges.filter((e) => e.kind === 'lineage')).toEqual([]);
        expect(drawn(wrapper).nodes.find((node) => node.id === ORDERS_V1.id)?.badges).toEqual(['no reader']);
        expect(setOf(wrapper, 'marked')).toEqual(ids(ORDERS, ORDERS_V1));
        expect(setOf(wrapper, 'faded')).toEqual([]);
        expect(setOf(wrapper, 'likely')).toEqual([]);
        expect(canvas(wrapper).props('path')).toBeFalsy();
        expect(wrapper.find('[data-legend]').exists()).toBe(false);
    });

    it('marks every application of a principal chip', async () => {
        const wrapper = await mountPage(showing('principal:batch'));

        expect(chips(wrapper)[0]).toContain('principal');
        expect(chips(wrapper)[0]).toContain('batch');
        expect(setOf(wrapper, 'marked')).toEqual(ids(LEGACY, UNKNOWN));
        expect(nodeIds(wrapper)).toEqual(ids(LEGACY, UNKNOWN, ORDERS, ORDERS_V1));
    });

    it('removes one chip, or all of them', async () => {
        const wrapper = await mountPage(showing(ORDERS.id, CHECKOUT.id, INVOICES.id));
        expect(chips(wrapper)).toHaveLength(3);
        expect(chips(wrapper)[1]).toContain('application');
        expect(chips(wrapper)[1]).toContain('checkout-svc');

        await click(wrapper, 'button[aria-label="Remove checkout-svc"]');
        expect(chips(wrapper)).toHaveLength(2);
        expect(setOf(wrapper, 'marked')).toEqual(ids(ORDERS, INVOICES));

        const clear = wrapper.get('button[data-clear]');
        expect(clear.text()).toBe('Clear all');
        await click(wrapper, 'button[data-clear]');
        expect(chips(wrapper)).toEqual([]);
        expect(shown(wrapper)).toEqual(['start']);
    });

    it('says which chip had no traffic in the window', async () => {
        const wrapper = await mountPage(showing(ORDERS.id, 'app:eu:User:a:billing'));

        expect(chips(wrapper)[0]).not.toContain('no traffic');
        expect(chips(wrapper)[1]).toContain('User:a:billing');
        expect(chips(wrapper)[1]).toContain('no traffic in the last hour');
        expect(chips(wrapper)[1]).not.toContain('app:');
        expect(shown(wrapper)).toEqual(['canvas']);
    });

    it('says that none of the chips had traffic', async () => {
        const wrapper = await mountPage(`${showing('topic:default:gone')}&window=15m`);

        expect(shown(wrapper)).toEqual(['missing']);
        expect(wrapper.get('[data-state="missing"]').text()).toContain('None of these had traffic in the last 15 minutes');
        expect(wrapper.find('button[aria-label="Remove gone"]').exists()).toBe(true);
    });

    it('draws 150 nodes unasked, and more only on demand until the page is left', async () => {
        mocks.state.graph = readBy(149);
        expect(shown(await mountPage(showing(ORDERS.id)))).toEqual(['canvas']);

        mocks.state.graph = readBy(150);
        const wrapper = await mountPage(showing(ORDERS.id));
        expect(shown(wrapper)).toEqual(['large']);
        expect(wrapper.get('[data-state="large"]').text()).toContain('151 items to draw');
        expect(wrapper.get('button[data-draw]').text()).toBe('Draw all 151 items');

        await click(wrapper, 'button[data-draw]');
        expect(shown(wrapper)).toEqual(['canvas']);

        await choose(wrapper, 'Time window', '24h');
        expect(shown(wrapper)).toEqual(['canvas']);
    });

    it('limits what is drawn, not the whole graph', async () => {
        const others = Array.from({ length: 151 }, (_, i) => topic(`t${i}`));
        mocks.state.graph = graph([...SCENARIO.nodes, ...others], SCENARIO.edges);

        expect(shown(await mountPage(showing(ORDERS.id)))).toEqual(['canvas']);
    });
});

const downstreamOf = (...ids: string[]) => `${showing(...ids)}&view=downstream`;
const viewSwitch = (wrapper: Page) => wrapper.find('[data-view-switch]');
const pressed = (wrapper: Page) => viewSwitch(wrapper).findAll('button[aria-pressed="true"]')
    .map((button) => button.attributes('data-view'));

describe('FlowsPage view switch', () => {
    it('offers direct connections and everything downstream for a topic chip', async () => {
        const wrapper = await mountPage(showing(ORDERS.id));

        expect(viewSwitch(wrapper).attributes()).toMatchObject({ role: 'group', 'aria-label': 'What to show' });
        expect(viewSwitch(wrapper).findAll('button').map((b) => [b.attributes('data-view'), b.text()]))
            .toEqual([['direct', 'Direct connections'], ['downstream', 'Everything downstream']]);
        expect(pressed(wrapper)).toEqual(['direct']);
    });

    it.each([
        ['no chip', '/flows'],
        ['an application chip', showing(CHECKOUT.id)],
        ['a principal chip', showing('principal:batch')],
        ['a topic chip without traffic', showing('topic:default:gone', CHECKOUT.id)],
        ['only missing chips', showing('topic:default:gone')],
    ])('has no switch for %s', async (_case, url) => {
        expect(viewSwitch(await mountPage(url)).exists()).toBe(false);
    });

    it('adds where the data goes and fades the rest, and goes back', async () => {
        const wrapper = await mountPage(showing(ORDERS.id));

        await click(wrapper, 'button[data-view="downstream"]');

        expect(wrapper.vm.$router.currentRoute.value.query.view).toBe('downstream');
        expect(pressed(wrapper)).toEqual(['downstream']);
        expect(wrapper.get('[data-legend]').text()).toBe(
            'Solid: certain. Dotted: likely, the application may not pass this data on.');
        expect(nodeIds(wrapper)).toEqual(ids(ORDERS, EU_ORDERS, CHECKOUT, BILLING, UNKNOWN, ANALYTICS, INVOICES, EMAIL));
        expect(edgeKeys(wrapper)).toEqual([
            CHECKOUT_WRITES, BILLING_READS, UNKNOWN_READS, ANALYTICS_READS_EU, BILLING_WRITES, EMAIL_READS,
            ANALYTICS_READS_INVOICES,
        ].map(edgeKey).sort());
        expect(setOf(wrapper, 'faded')).toEqual([CHECKOUT.id, edgeKey(CHECKOUT_WRITES)].sort());
        expect(setOf(wrapper, 'likely')).toEqual([]);
        expect(canvas(wrapper).props('path')).toBeTruthy();

        await click(wrapper, 'button[data-view="direct"]');

        expect(pressed(wrapper)).toEqual(['direct']);
        expect(wrapper.find('[data-legend]').exists()).toBe(false);
        expect(nodeIds(wrapper)).not.toContain(INVOICES.id);
        expect(setOf(wrapper, 'faded')).toEqual([]);
        expect(canvas(wrapper).props('path')).toBeFalsy();
    });

    it('follows every topic chip, and changes the path with them', async () => {
        const wrapper = await mountPage(downstreamOf(EU_ORDERS.id));
        const before = canvas(wrapper).props('path');

        await wrapper.vm.$router.push(downstreamOf(EU_ORDERS.id, INVOICES.id));
        await settle();

        expect(canvas(wrapper).props('path')).toBeTruthy();
        expect(canvas(wrapper).props('path')).not.toEqual(before);
        expect(nodeIds(wrapper)).toEqual(expect.arrayContaining(ids(EU_ORDERS, ANALYTICS, INVOICES, EMAIL, BILLING)));
        const faded = setOf(wrapper, 'faded');
        expect(faded).toEqual(expect.arrayContaining([BILLING.id, edgeKey(BILLING_WRITES)]));
        for (const onPath of [ANALYTICS.id, EMAIL.id, edgeKey(ANALYTICS_READS_EU), edgeKey(EMAIL_READS)]) {
            expect(faded).not.toContain(onPath);
        }
    });

    it('hands the canvas what is only likely', async () => {
        const writes = edge('writes', ANALYTICS.id, ORDERS_V1.id);
        mocks.state.graph = graph(SCENARIO.nodes, [...SCENARIO.edges, writes, INFERRED_LINEAGE]);

        const wrapper = await mountPage(downstreamOf(INVOICES.id));

        expect(setOf(wrapper, 'likely')).toEqual([edgeKey(writes)]);
    });

    it('is direct when the chosen view has no topic to follow', async () => {
        const wrapper = await mountPage(downstreamOf(CHECKOUT.id));

        expect(viewSwitch(wrapper).exists()).toBe(false);
        expect(wrapper.find('[data-legend]').exists()).toBe(false);
        expect(nodeIds(wrapper)).toEqual(ids(CHECKOUT, ORDERS));
        expect(setOf(wrapper, 'faded')).toEqual([]);
        expect(setOf(wrapper, 'likely')).toEqual([]);
        expect(canvas(wrapper).props('path')).toBeFalsy();
    });

    it('is offered while the graph is too large to draw unasked', async () => {
        mocks.state.graph = readBy(150);

        const wrapper = await mountPage(showing(ORDERS.id));

        expect(shown(wrapper)).toEqual(['large']);
        expect(viewSwitch(wrapper).exists()).toBe(true);
    });

    it('closes the side panel when everything downstream is chosen', async () => {
        const wrapper = await mountPage(showing(ORDERS.id));
        await select(wrapper, ORDERS.id);

        await click(wrapper, 'button[data-view="downstream"]');

        expect(panel(wrapper).exists()).toBe(false);
        expect(canvas(wrapper).props('selected')).toBeNull();
    });

    it('has no following banner or button', async () => {
        const wrapper = await mountPage(downstreamOf(ORDERS.id));
        await select(wrapper, INVOICES.id);

        expect(wrapper.find('[data-following]').exists()).toBe(false);
        expect(wrapper.find('[data-stop]').exists()).toBe(false);
        expect(panel(wrapper).find('button[data-add]').exists()).toBe(true);
        expect(wrapper.find('[data-follow]').exists()).toBe(false);
    });
});

describe('FlowsPage side panel', () => {
    it('shows the selected node, without lineage, until it is closed', async () => {
        const wrapper = await mountPage(showing(ORDERS.id));
        expect(panel(wrapper).exists()).toBe(false);

        await select(wrapper, ORDERS.id);

        expect(panel(wrapper).text()).toContain('checkout');
        expect(panel(wrapper).findAll('[data-edge]')).toHaveLength(3);
        expect(canvas(wrapper).props('selected')).toBe(ORDERS.id);

        await click(wrapper, '[data-node-panel] button[aria-label="Close"]');
        expect(panel(wrapper).exists()).toBe(false);
        expect(canvas(wrapper).props('selected')).toBeNull();
    });

    it('is removed when its node leaves the graph', async () => {
        const wrapper = await mountPage(showing(ORDERS_V1.id));
        await select(wrapper, ORDERS_V1.id);

        mocks.state.graph = graph([CHECKOUT, ORDERS], [CHECKOUT_WRITES]);
        await settle();

        expect(panel(wrapper).exists()).toBe(false);
    });

    it('adds the selected node to the canvas, unless it is there', async () => {
        const wrapper = await mountPage(showing(ORDERS.id));
        await select(wrapper, ORDERS.id);
        expect(panel(wrapper).find('button[data-add]').exists()).toBe(false);

        await select(wrapper, CHECKOUT.id);
        expect(panel(wrapper).get('button[data-add]').text()).toBe('Add to canvas');
        expect(panel(wrapper).find('button[data-follow]').exists()).toBe(false);
        await click(wrapper, '[data-node-panel] button[data-add]');

        expect(chips(wrapper)).toHaveLength(2);
        expect(setOf(wrapper, 'marked')).toEqual(ids(ORDERS, CHECKOUT));
    });

    it('shows the details of an item that is not drawn, from the whole graph', async () => {
        const wrapper = await mountPage(showing(CHECKOUT.id));
        expect(nodeIds(wrapper)).toEqual(ids(CHECKOUT, ORDERS));
        await select(wrapper, ORDERS.id);

        await panel(wrapper).findAll('[data-edge] button').find((button) => button.text() === 'billing')!.trigger('click');
        await settle();

        expect(panel(wrapper).get('h2').text()).toBe('billing');
        expect(panel(wrapper).find('button[data-add]').exists()).toBe(true);
        expect(nodeIds(wrapper)).toEqual(ids(CHECKOUT, ORDERS));
    });
});
