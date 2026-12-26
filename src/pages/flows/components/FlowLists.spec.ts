import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import type { FlowSummaryView } from '@/api/types';
import FlowLists from './FlowLists.vue';
import { toDrawnGraph } from '../lib/graph';
import {
    BILLING_LINEAGE, BILLING_READS, CHECKOUT, CHECKOUT_WRITES, edge, graph, ORDERS, ORDERS_V1, SCENARIO, summary, topic,
    UNKNOWN,
} from '../lib/graph.fixtures';

function mountLists(props: { summary?: FlowSummaryView; graph?: typeof SCENARIO; unit?: 'records' | 'bytes' } = {}) {
    return mount(FlowLists, {
        props: {
            summary: 'summary' in props ? props.summary : summary(),
            graph: toDrawnGraph(props.graph ?? SCENARIO),
            unit: props.unit ?? 'records',
        },
    });
}

type Lists = ReturnType<typeof mountLists>;

const section = (wrapper: Lists, list: string) => wrapper.get(`section[data-list="${list}"]`);
const items = (wrapper: Lists, list: string) => section(wrapper, list).findAll('button[data-item]');
const search = (wrapper: Lists, query: string) => wrapper.get('input[aria-label="Search"]').setValue(query);
const results = (wrapper: Lists) => wrapper.findAll('button[data-result]');

describe('FlowLists', () => {
    it('ranks the top flows that have a rate, without lineage, and opens their topic', async () => {
        const idle = edge('writes', CHECKOUT.id, ORDERS_V1.id);
        const wrapper = mountLists({
            summary: summary({ topFlows: [BILLING_READS, BILLING_LINEAGE, idle, CHECKOUT_WRITES] }),
        });

        const rows = items(wrapper, 'top');
        expect(section(wrapper, 'top').text()).toContain('Top flows');
        expect(rows).toHaveLength(2);
        expect(rows[0]!.text()).toContain('orders → billing');
        expect(rows[0]!.text()).toContain('2k/s');
        expect(rows[1]!.text()).toContain('checkout-svc → orders');
        expect(rows[1]!.text()).toContain('2.1k/s');

        await rows[0]!.trigger('click');
        await rows[1]!.trigger('click');
        expect(wrapper.emitted('open')).toEqual([[ORDERS.id], [ORDERS.id]]);
    });

    it('shows the top rates in the chosen unit', () => {
        expect(items(mountLists({ unit: 'bytes' }), 'top')[0]!.text()).toContain('530 kB/s');
    });

    it('lists unidentified clients and topics without a reader or writer', async () => {
        const wrapper = mountLists();

        expect(section(wrapper, 'unidentified').text()).toContain('Unidentified clients');
        expect(items(wrapper, 'unidentified')[0]!.text()).toContain('batch');
        expect(items(wrapper, 'unidentified')[0]!.text()).toContain('rdkafka');
        expect(section(wrapper, 'no-reader').text()).toContain('Topics with no reader');
        expect(items(wrapper, 'no-reader').map((row) => row.text())).toEqual(['orders-v1']);
        expect(section(wrapper, 'no-writer').text()).toContain('Topics with no writer');
        expect(section(wrapper, 'no-writer').text()).toContain('None');
        expect(items(wrapper, 'no-writer')).toEqual([]);

        await items(wrapper, 'unidentified')[0]!.trigger('click');
        await items(wrapper, 'no-reader')[0]!.trigger('click');
        expect(wrapper.emitted('open')).toEqual([[UNKNOWN.id], [ORDERS_V1.id]]);
    });

    it('searches topics and applications and opens a result, also without a summary', async () => {
        const wrapper = mountLists({ summary: undefined });
        expect(wrapper.find('section[data-list]').exists()).toBe(false);

        await search(wrapper, 'checkout');
        expect(results(wrapper)).toHaveLength(1);
        for (const part of ['checkout-svc', 'application', 'checkout']) {
            expect(results(wrapper)[0]!.text()).toContain(part);
        }
        await results(wrapper)[0]!.trigger('click');

        await search(wrapper, 'eu.');
        expect(results(wrapper)[0]!.text()).toContain('topic');
        expect(wrapper.emitted('open')).toEqual([[CHECKOUT.id]]);
    });

    it('shows 20 results and says how many more there are', async () => {
        const many = graph(Array.from({ length: 25 }, (_, i) => topic(`t${i}`)), []);
        const wrapper = mountLists({ graph: many });

        await search(wrapper, 't');

        expect(results(wrapper)).toHaveLength(20);
        expect(wrapper.get('[data-more]').text()).toBe('5 more, type more to narrow it down');
    });

    it('says when nothing matches', async () => {
        const wrapper = mountLists();
        expect(wrapper.find('[data-no-result]').exists()).toBe(false);

        await search(wrapper, 'nothing');

        expect(wrapper.get('[data-no-result]').text()).toBe('Nothing matches');
        expect(results(wrapper)).toEqual([]);
    });
});
