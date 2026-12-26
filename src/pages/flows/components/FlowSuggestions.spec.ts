import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import type { FlowSummaryView } from '@/api/types';
import FlowSuggestions from './FlowSuggestions.vue';
import { toDrawnGraph } from '../lib/graph';
import {
    BILLING_LINEAGE, BILLING_READS, BILLING_WRITES, CHECKOUT, CHECKOUT_WRITES, edge, graph, INVOICES, ORDERS, ORDERS_V1,
    SCENARIO, summary, topic, UNKNOWN,
} from '../lib/graph.fixtures';

const mountSuggestions = (given?: FlowSummaryView, drawn = SCENARIO) =>
    mount(FlowSuggestions, { props: { summary: given, graph: toDrawnGraph(drawn) } });

type Suggestions = ReturnType<typeof mountSuggestions>;

const lists = (wrapper: Suggestions) => wrapper.findAll('section[data-list]').map((s) => s.attributes('data-list'));
const section = (wrapper: Suggestions, list: string) => wrapper.get(`section[data-list="${list}"]`);
const items = (wrapper: Suggestions, list: string) => section(wrapper, list).findAll('button[data-item]');
const names = (wrapper: Suggestions, list: string) => items(wrapper, list).map((item) => item.text());

describe('FlowSuggestions', () => {
    it('suggests the busiest topics once each, unidentified clients and lonely topics', async () => {
        const wrapper = mountSuggestions(summary({
            topFlows: [BILLING_WRITES, CHECKOUT_WRITES, BILLING_READS],
            topicsWithoutWriter: [INVOICES.id],
        }));

        expect(lists(wrapper)).toEqual(['busiest', 'unidentified', 'no-reader', 'no-writer']);
        for (const [list, heading] of [
            ['busiest', 'Busiest topics'], ['unidentified', 'Unidentified clients'],
            ['no-reader', 'Topics nobody reads'], ['no-writer', 'Topics nobody writes'],
        ] as const) {
            expect(section(wrapper, list).text()).toContain(heading);
        }
        expect(names(wrapper, 'busiest')).toEqual(['invoices', 'orders']);
        expect(names(wrapper, 'unidentified')).toEqual(['batch']);
        expect(names(wrapper, 'no-reader')).toEqual(['orders-v1']);
        expect(names(wrapper, 'no-writer')).toEqual(['invoices']);

        await items(wrapper, 'busiest')[1]!.trigger('click');
        await items(wrapper, 'unidentified')[0]!.trigger('click');
        await items(wrapper, 'no-reader')[0]!.trigger('click');
        expect(wrapper.emitted('add')).toEqual([[ORDERS.id], [UNKNOWN.id], [ORDERS_V1.id]]);
    });

    it('leaves lineage and flows without a rate out of the busiest topics', () => {
        const idle = edge('writes', CHECKOUT.id, ORDERS_V1.id);
        const wrapper = mountSuggestions(summary({ topFlows: [BILLING_LINEAGE, idle, CHECKOUT_WRITES] }));

        expect(names(wrapper, 'busiest')).toEqual(['orders']);
    });

    it('leaves out a section without rows', () => {
        const wrapper = mountSuggestions(summary({ topFlows: [], unidentifiedClients: [] }));

        expect(lists(wrapper)).toEqual(['no-reader']);
    });

    it('shows nothing without a summary', () => {
        expect(lists(mountSuggestions())).toEqual([]);
    });

    it('shows 5 rows until all are asked for', async () => {
        const topics = Array.from({ length: 7 }, (_, i) => topic(`t${i}`));
        const wrapper = mountSuggestions(
            summary({ topFlows: [], unidentifiedClients: [], topicsWithoutReader: topics.map((t) => t.id) }),
            graph(topics, []),
        );
        expect(items(wrapper, 'no-reader')).toHaveLength(5);
        const all = section(wrapper, 'no-reader').get('button[data-all]');
        expect(all.text()).toBe('Show all 7');

        await all.trigger('click');

        expect(items(wrapper, 'no-reader')).toHaveLength(7);
    });

    it('offers no "Show all" for 5 rows', () => {
        const topics = Array.from({ length: 5 }, (_, i) => topic(`t${i}`));
        const wrapper = mountSuggestions(
            summary({ topFlows: [], unidentifiedClients: [], topicsWithoutReader: topics.map((t) => t.id) }),
            graph(topics, []),
        );

        expect(items(wrapper, 'no-reader')).toHaveLength(5);
        expect(wrapper.find('button[data-all]').exists()).toBe(false);
    });
});
