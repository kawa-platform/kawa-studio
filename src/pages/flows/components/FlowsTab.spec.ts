import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/api/error';
import type { FlowGraphView, TopicFlowsView } from '@/api/types';
import FlowsTab from './FlowsTab.vue';
import type { DrawnGraph } from '../lib/graph';
import {
    ANALYTICS, ANALYTICS_READS_EU, application, BILLING, BILLING_READS, CHECKOUT, CHECKOUT_WRITES, edge, EMAIL, graph,
    INVOICES, LAST_SEEN, ORDERS, SCENARIO, topic, topicFlows, UNKNOWN, UNKNOWN_READS,
} from '../lib/graph.fixtures';

interface Call {
    args: () => unknown[];
}

const mocks = await vi.hoisted(async () => {
    const { reactive } = await import('vue');
    return {
        state: reactive({
            flows: undefined as TopicFlowsView | undefined,
            flowsError: null as Error | null,
            graph: undefined as FlowGraphView | undefined,
            graphError: null as Error | null,
        }),
        flowCalls: [] as Call[],
        graphCalls: [] as Call[],
    };
});

vi.mock('../queries', async () => {
    const { computed, toValue } = await import('vue');
    const result = (data: () => unknown, error: () => Error | null) => {
        const value = computed(data);
        const failure = computed(error);
        const pending = computed(() => !value.value && !failure.value);
        return {
            data: value,
            error: failure,
            isError: computed(() => !!failure.value),
            isSuccess: computed(() => !!value.value),
            isPending: pending,
            isLoading: pending,
            isFetching: pending,
        };
    };
    return {
        useTopicFlows: (...args: unknown[]) => {
            mocks.flowCalls.push({ args: () => args.map((arg) => toValue(arg)) });
            return result(() => mocks.state.flows, () => mocks.state.flowsError);
        },
        useFlowGraph: (...args: unknown[]) => {
            mocks.graphCalls.push({ args: () => args.map((arg) => toValue(arg)) });
            return result(() => mocks.state.graph, () => mocks.state.graphError);
        },
    };
});

vi.mock('./FlowCanvas.vue', () => ({
    __esModule: true,
    default: {
        name: 'FlowCanvas',
        props: ['graph', 'selected'],
        emits: ['select'],
        template: '<div data-canvas />',
    },
}));

async function settle() {
    await flushPromises();
    await vi.dynamicImportSettled();
    await flushPromises();
}

async function mountTab(topic = 'orders') {
    const wrapper = mount(FlowsTab, { props: { topic }, global: { stubs: { RouterLink: true } } });
    await settle();
    return wrapper;
}

type Tab = Awaited<ReturnType<typeof mountTab>>;

const shown = (wrapper: Tab) => ['loading', 'error', 'off', 'empty']
    .filter((state) => wrapper.find(`[data-state="${state}"]`).exists());
const canvas = (wrapper: Tab) => wrapper.findComponent({ name: 'FlowCanvas' });
const drawn = (wrapper: Tab) => canvas(wrapper).props('graph') as DrawnGraph;
const nodeIds = (wrapper: Tab) => drawn(wrapper).nodes.map((node) => node.id);
const texts = (wrapper: Tab, selector: string) => wrapper.findAll(selector).map((element) => element.text());
const expand = (wrapper: Tab) => wrapper.get('button[data-expand]');

async function click(wrapper: Tab, selector: string) {
    await wrapper.get(selector).trigger('click');
    await settle();
}

describe('FlowsTab', () => {
    beforeEach(() => {
        Object.assign(mocks.state, { flows: topicFlows(), flowsError: null, graph: SCENARIO, graphError: null });
        mocks.flowCalls.length = 0;
        mocks.graphCalls.length = 0;
    });

    it('reads the topic and the graph for the chosen window, an hour by default', async () => {
        // when
        const wrapper = await mountTab();

        // then
        expect(mocks.flowCalls[0]!.args()).toEqual(['orders', '1h', true]);
        expect(mocks.graphCalls[0]!.args()).toEqual([{ window: '1h' }, true]);

        // and another window
        await wrapper.get('select[aria-label="Window"]').setValue('24h');
        expect(mocks.flowCalls[0]!.args()).toEqual(['orders', '24h', true]);
        expect(mocks.graphCalls[0]!.args()).toEqual([{ window: '24h' }, true]);
    });

    it('names the windows in words', async () => {
        const wrapper = await mountTab();

        expect(texts(wrapper, 'select[aria-label="Window"] option'))
            .toEqual(['Last 15 minutes', 'Last hour', 'Last 24 hours', 'Last 7 days', 'Last 30 days']);
    });

    it('lists writers and readers with their virtual topic and group', async () => {
        const wrapper = await mountTab();

        const writers = texts(wrapper, '[data-writer]');
        expect(writers).toHaveLength(1);
        expect(writers[0]).toContain('checkout-svc');

        const readers = texts(wrapper, '[data-reader]');
        expect(readers).toHaveLength(3);
        const [billing, analytics, unknown] = ['billing', 'analytics', 'batch']
            .map((label) => readers.find((row) => row.includes(label))!);
        expect(billing).not.toContain('via ');
        expect(analytics).toContain('via eu.orders');
        expect(billing).toContain('group: billing');
        expect(analytics).not.toContain('not known');
        expect(unknown).toContain('consumer group not known');
        expect(wrapper.text()).not.toMatch(/\/s\b/);
    });

    it('tells how long before the answer each writer and reader was last active', async () => {
        // given, in an order that is not the order of activity
        const ago = (ms: number) => new Date(Date.parse(LAST_SEEN) - ms).toISOString();
        const [written, analytics] = [ago(2 * 60_000), ago(3 * 3_600_000)];
        mocks.state.flows = topicFlows({
            generatedAt: LAST_SEEN,
            writers: [{ node: CHECKOUT, edge: { ...CHECKOUT_WRITES, lastSeen: written } }],
            readers: [
                { node: ANALYTICS, edge: { ...ANALYTICS_READS_EU, lastSeen: analytics } },
                { node: BILLING, edge: { ...BILLING_READS, lastSeen: LAST_SEEN } },
                { node: UNKNOWN, edge: { ...UNKNOWN_READS, lastSeen: undefined } },
            ],
        });

        // when
        const wrapper = await mountTab();

        // then
        const writer = wrapper.get('[data-writer] time[data-active]');
        expect(writer.text()).toBe('active 2 min ago');
        expect(writer.attributes('datetime')).toBe(written);
        expect(writer.attributes('title')).toBe(written);
        expect(wrapper.findAll('[data-writer] td')).toHaveLength(2);

        const readers = wrapper.findAll('[data-reader]');
        expect(readers.map((row) => row.get('td').text().split(' ')[0])).toEqual(['analytics', 'billing', 'batch']);
        expect(readers.map((row) => row.findAll('td').length)).toEqual([3, 3, 3]);
        expect(readers.map((row) => row.findAll('td')[2]!.text()))
            .toEqual(['active 3 h ago', 'active just now', '—']);
        expect(readers[2]!.find('time').exists()).toBe(false);
    });

    it('starts at the topic of that name in its virtual cluster, not at an application labelled so', async () => {
        // given
        const eu = { virtualCluster: 'eu' };
        const [payments, ledger] = [topic('payments', eu), topic('ledger', eu)];
        // Labelled like the topic, listed first, and writing somewhere else.
        const namesake = application('User:a', 'payments', ['c'], 'eu');
        const billing = application('User:b', 'billing', ['c'], 'eu');
        const reads = edge('reads', payments.id, billing.id, { group: 'billing' });
        mocks.state.graph = graph(
            [namesake, payments, ledger, billing], [edge('writes', namesake.id, ledger.id), reads]);
        mocks.state.flows = topicFlows({
            topic: 'payments',
            writers: [],
            readers: [{ node: billing, edge: reads }],
            impact: { readers: 1, writers: 0, downstream: [] },
        });

        // when
        const wrapper = await mountTab('payments');

        // then
        expect(nodeIds(wrapper).sort()).toEqual([payments.id, billing.id].sort());
        expect(texts(wrapper, '[data-breaks]')).toEqual(['billing']);
        expect(texts(wrapper, '[data-reader]')[0]).not.toContain('via ');
    });

    it('tells the impact and what deleting the topic breaks', async () => {
        const wrapper = await mountTab();

        expect(wrapper.get('[data-impact]').text()).toBe('3 readers, 1 writer');
        expect(texts(wrapper, '[data-breaks]')).toEqual([
            'billing → invoices → email-svc', 'billing → invoices → analytics', 'analytics', 'batch',
        ]);
        expect(wrapper.find('button[data-all]').exists()).toBe(false);
    });

    it('lists the first 10 broken lines until all are asked for', async () => {
        const downstream = Array.from({ length: 12 }, (_, i) => [BILLING.id, `topic:default:t${i}`]);
        mocks.state.flows = topicFlows({
            readers: topicFlows().readers.slice(0, 1),
            impact: { readers: 1, writers: 1, downstream },
        });
        const wrapper = await mountTab();
        expect(wrapper.findAll('[data-breaks]')).toHaveLength(10);
        expect(wrapper.get('button[data-all]').text()).toBe('Show all 12');

        await click(wrapper, 'button[data-all]');

        expect(wrapper.findAll('[data-breaks]')).toHaveLength(12);
    });

    it('says that nothing is known to break without readers', async () => {
        mocks.state.flows = topicFlows({ readers: [], impact: { readers: 0, writers: 1, downstream: [] } });

        const wrapper = await mountTab();

        expect(wrapper.find('[data-breaks]').exists()).toBe(false);
        expect(wrapper.text()).toContain('No known reader, so nothing is known to break.');
    });

    it('shows each warning of the topic flows', async () => {
        mocks.state.flows = topicFlows({ warnings: ['records were skipped', 'the store is still loading'] });

        const wrapper = await mountTab();

        expect(texts(wrapper, '[data-warning]')).toEqual(['records were skipped', 'the store is still loading']);
    });

    it('is loading until the topic flows arrive', async () => {
        mocks.state.flows = undefined;

        const wrapper = await mountTab();

        expect(shown(wrapper)).toEqual(['loading']);
        expect(wrapper.find('[data-impact]').exists()).toBe(false);
    });

    it.each([
        ['500', 'error'],
        ['404', 'off'],
    ])('shows a %s as %s', async (code, state) => {
        mocks.state.flows = undefined;
        mocks.state.flowsError = new ApiError(code, 'flow store unavailable');

        const wrapper = await mountTab();

        expect(shown(wrapper)).toEqual([state]);
        if (state === 'error') expect(wrapper.get('[data-state="error"]').text()).toContain('flow store unavailable');
    });

    it('names the topic and window when there are no flows', async () => {
        mocks.state.flows = topicFlows({ writers: [], readers: [], impact: { readers: 0, writers: 0, downstream: [] } });

        const wrapper = await mountTab();

        expect(shown(wrapper)).toEqual(['empty']);
        expect(wrapper.get('[data-state="empty"]').text()).toContain('orders');
        expect(wrapper.get('[data-state="empty"]').text()).toContain('1h');
    });

    it.each([
        ['loading', null, []],
        ['failed', new ApiError('500', 'boom'), ['The graph could not be loaded.']],
    ])('shows the content without canvas while the graph is %s', async (_state, error, warnings) => {
        mocks.state.graph = undefined;
        mocks.state.graphError = error;

        const wrapper = await mountTab();

        expect(shown(wrapper)).toEqual([]);
        expect(wrapper.find('[data-canvas]').exists()).toBe(false);
        expect(texts(wrapper, '[data-warning]')).toEqual(warnings);
        expect(texts(wrapper, '[data-breaks]')[0]).toBe('billing:billing → invoices → email:email-svc');
        // Without the graph's ids, the topic itself is still not named as a detour.
        expect(texts(wrapper, '[data-writer]')[0]).not.toContain('via ');
        expect(texts(wrapper, '[data-reader]').filter((row) => row.includes('via '))).toEqual(
            [expect.stringContaining('via eu.orders')]);
    });

    it('draws one hop without lineage and goes further until there is nothing more', async () => {
        // given
        const wrapper = await mountTab();
        expect(nodeIds(wrapper)).toEqual(expect.arrayContaining([ORDERS.id, CHECKOUT.id, BILLING.id, ANALYTICS.id]));
        expect(nodeIds(wrapper)).not.toContain(INVOICES.id);
        expect(expand(wrapper).text()).toBe('Show one step further');

        // when
        await click(wrapper, 'button[data-expand]');

        // then
        expect(nodeIds(wrapper)).toContain(INVOICES.id);
        expect(nodeIds(wrapper)).not.toContain(EMAIL.id);

        await click(wrapper, 'button[data-expand]');
        expect(nodeIds(wrapper)).toContain(EMAIL.id);
        expect(drawn(wrapper).edges.filter((e) => e.kind === 'lineage')).toEqual([]);
        expect(expand(wrapper).attributes('disabled')).toBeDefined();
    });

    it.each([
        ['window', async (wrapper: Tab) => wrapper.get('select[aria-label="Window"]').setValue('24h')],
        ['topic', async (wrapper: Tab) => {
            await wrapper.setProps({ topic: 'invoices' });
            await wrapper.setProps({ topic: 'orders' });
        }],
    ])('goes back to one hop when the %s changes', async (_what, change) => {
        const wrapper = await mountTab();
        await click(wrapper, 'button[data-expand]');

        await change(wrapper);
        await settle();

        expect(nodeIds(wrapper)).not.toContain(INVOICES.id);
    });

    it('draws a large neighbourhood only on demand, keeping the rest', async () => {
        const readers = Array.from({ length: 151 }, (_, i) => application('p', `reader-${i}`));
        mocks.state.graph = graph([ORDERS, ...readers], readers.map((reader) => edge('reads', ORDERS.id, reader.id)));
        const wrapper = await mountTab();
        expect(wrapper.find('[data-state="large"]').exists()).toBe(true);
        expect(wrapper.find('[data-canvas]').exists()).toBe(false);
        expect(wrapper.get('[data-impact]').text()).toBe('3 readers, 1 writer');
        expect(wrapper.get('button[data-draw]').text()).toBe('Draw all 152 items');

        await click(wrapper, 'button[data-draw]');

        expect(wrapper.find('[data-state="large"]').exists()).toBe(false);
        expect(nodeIds(wrapper)).toHaveLength(152);
    });

    it('shows the side panel of the selected node, follows it and closes', async () => {
        const wrapper = await mountTab();

        canvas(wrapper).vm.$emit('select', ORDERS.id);
        await settle();
        expect(wrapper.get('aside[data-node-panel]').text()).toContain('checkout');
        expect(canvas(wrapper).props('selected')).toBe(ORDERS.id);

        const toCheckout = wrapper.findAll('[data-node-panel] [data-edge] button')
            .find((button) => button.text().includes('checkout-svc'))!;
        await toCheckout.trigger('click');
        expect(canvas(wrapper).props('selected')).toBe(CHECKOUT.id);

        await click(wrapper, '[data-node-panel] button[aria-label="Close"]');
        expect(wrapper.find('[data-node-panel]').exists()).toBe(false);
        expect(canvas(wrapper).props('selected')).toBeNull();
    });
});
