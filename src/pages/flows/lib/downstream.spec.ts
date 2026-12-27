import { describe, expect, it } from 'vitest';
import type { FlowEdgeView, FlowNodeView } from '@/api/types';
import { downstream } from './downstream';
import { edgeKey, toDrawnGraph } from './graph';
import {
    ANALYTICS, ANALYTICS_READS_EU, ANALYTICS_READS_INVOICES, application, BILLING, BILLING_READS, BILLING_WRITES,
    edge, EMAIL, EMAIL_READS, EU_ORDERS, graph, INFERRED_LINEAGE, INVOICES, ORDERS, ORDERS_V1, SCENARIO, topic, UNKNOWN,
    UNKNOWN_READS,
} from './graph.fixtures';

const drawnOf = (nodes: FlowNodeView[], edges: FlowEdgeView[]) => toDrawnGraph(graph(nodes, edges));
const scenario = toDrawnGraph(SCENARIO);

function walk(ids: string | string[], drawn = scenario) {
    const result = downstream(drawn, [ids].flat());
    return {
        nodes: result.graph.nodes.map((node) => node.id).sort(),
        edges: result.graph.edges.map((e) => e.key).sort(),
        likely: [...result.likely].sort(),
    };
}

const expected = (nodes: FlowNodeView[], edges: FlowEdgeView[], likely: FlowEdgeView[] = []) => ({
    nodes: nodes.map((node) => node.id).sort(),
    edges: edges.map(edgeKey).sort(),
    likely: likely.map(edgeKey).sort(),
});

/// `first` and `second` are read by one application, which writes `out`.
const [FIRST, SECOND, OUT] = [topic('first'), topic('second'), topic('out')];
const JOIN = application('p', 'join');
const JOIN_READS_FIRST = edge('reads', FIRST.id, JOIN.id);
const JOIN_READS_SECOND = edge('reads', SECOND.id, JOIN.id);
const JOIN_WRITES = edge('writes', JOIN.id, OUT.id);

describe('downstream', () => {
    it('follows the data of a topic and its virtual topics through applications', () => {
        expect(walk(ORDERS.id)).toEqual(expected(
            [ORDERS, EU_ORDERS, BILLING, UNKNOWN, ANALYTICS, INVOICES, EMAIL],
            [BILLING_READS, UNKNOWN_READS, ANALYTICS_READS_EU, BILLING_WRITES, EMAIL_READS, ANALYTICS_READS_INVOICES],
        ));
    });

    it('takes only the own readers of a virtual topic it starts from, with its physical topic', () => {
        expect(walk(EU_ORDERS.id)).toEqual(expected([EU_ORDERS, ORDERS, ANALYTICS], [ANALYTICS_READS_EU]));
    });

    it('reaches the physical topic and its readers through a virtual topic that is written', () => {
        // given
        const source = topic('source');
        const copy = application('p', 'copy');
        const reads = edge('reads', source.id, copy.id);
        const writes = edge('writes', copy.id, EU_ORDERS.id);
        const drawn = drawnOf(
            [source, copy, EU_ORDERS, ORDERS, BILLING],
            [reads, writes, BILLING_READS, edge('lineage', source.id, EU_ORDERS.id, { basis: 'transaction', via: copy.id })],
        );

        // then
        expect(walk(source.id, drawn)).toEqual(
            expected([source, copy, EU_ORDERS, ORDERS, BILLING], [reads, writes, BILLING_READS]));
    });

    it('marks the writes that rest on inferred lineage only as likely', () => {
        const writes = edge('writes', ANALYTICS.id, ORDERS_V1.id);
        const drawn = drawnOf(SCENARIO.nodes, [...SCENARIO.edges, writes, INFERRED_LINEAGE]);

        expect(walk(INVOICES.id, drawn)).toEqual(expected(
            [INVOICES, EMAIL, ANALYTICS, ORDERS_V1], [EMAIL_READS, ANALYTICS_READS_INVOICES, writes], [writes]));
    });

    it('is certain of a write when any walked lineage for it is transactional', () => {
        const drawn = drawnOf([FIRST, SECOND, OUT, JOIN], [
            JOIN_READS_FIRST, JOIN_READS_SECOND, JOIN_WRITES,
            edge('lineage', FIRST.id, OUT.id, { basis: 'transaction', via: JOIN.id }),
            edge('lineage', SECOND.id, OUT.id, { basis: 'inferred', via: JOIN.id }),
            edge('lineage', FIRST.id, SECOND.id, { basis: 'transaction', via: JOIN.id }),
        ]);

        expect(walk(FIRST.id, drawn).likely).toEqual([]);
        // From the second topic the transactional lineage is never walked.
        expect(walk(SECOND.id, drawn).likely).toEqual([edgeKey(JOIN_WRITES)]);
    });

    it('ends at a cycle', () => {
        const back = application('p', 'back');
        const edges = [JOIN_READS_FIRST, JOIN_WRITES, edge('reads', OUT.id, back.id), edge('writes', back.id, FIRST.id)];
        const drawn = drawnOf([FIRST, OUT, JOIN, back], [
            ...edges,
            edge('lineage', FIRST.id, OUT.id, { basis: 'transaction', via: JOIN.id }),
            edge('lineage', OUT.id, FIRST.id, { basis: 'transaction', via: back.id }),
        ]);

        expect(walk(FIRST.id, drawn)).toEqual(expected([FIRST, OUT, JOIN, back], edges));
    });

    it('is the union of the paths of several topics', () => {
        expect(walk([EU_ORDERS.id, INVOICES.id])).toEqual(expected(
            [EU_ORDERS, ORDERS, ANALYTICS, INVOICES, EMAIL],
            [ANALYTICS_READS_EU, EMAIL_READS, ANALYTICS_READS_INVOICES],
        ));
    });

    it.each([
        ['certain first', [FIRST.id, SECOND.id]],
        ['inferred first', [SECOND.id, FIRST.id]],
    ])('is certain of a write that any of the paths reaches by certain lineage, %s', (_order, starts) => {
        const drawn = drawnOf([FIRST, SECOND, OUT, JOIN], [
            JOIN_READS_FIRST, JOIN_READS_SECOND, JOIN_WRITES,
            edge('lineage', FIRST.id, OUT.id, { basis: 'transaction', via: JOIN.id }),
            edge('lineage', SECOND.id, OUT.id, { basis: 'inferred', via: JOIN.id }),
        ]);

        expect(walk(SECOND.id, drawn).likely).toEqual([edgeKey(JOIN_WRITES)]);
        expect(walk(starts, drawn).likely).toEqual([]);
    });

    it('ignores ids that are unknown or not topics', () => {
        expect(walk(['topic:default:gone', BILLING.id, INVOICES.id])).toEqual(walk(INVOICES.id));
    });

    it.each([
        ['no ids', []],
        ['only an unknown id', ['topic:default:gone']],
        ['only an application', [BILLING.id]],
    ])('is empty for %s', (_case, starts) => {
        expect(walk(starts)).toEqual(expected([], []));
    });
});
