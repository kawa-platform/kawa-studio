import { describe, expect, it } from 'vitest';
import type { FlowEdgeView, FlowNodeView } from '@/api/types';
import { edgeKey, toDrawnGraph } from './graph';
import { neighbourhood } from './neighbourhood';
import {
    ANALYTICS, ANALYTICS_READS_EU, ANALYTICS_READS_INVOICES, application, BILLING, BILLING_READS, BILLING_WRITES,
    CHECKOUT, CHECKOUT_WRITES, edge, EMAIL, EMAIL_READS, EU_ORDERS, graph, INVOICES, ORDERS, SCENARIO, topic, UNKNOWN,
    UNKNOWN_READS,
} from './graph.fixtures';

const scenario = toDrawnGraph(SCENARIO);

function walk(id: string, hops: number, drawn = scenario) {
    const result = neighbourhood(drawn, id, hops);
    return {
        nodes: result.graph.nodes.map((node) => node.id).sort(),
        edges: result.graph.edges.map(edgeKey).sort(),
        more: result.more,
    };
}

const expected = (nodes: FlowNodeView[], edges: FlowEdgeView[], more: boolean) => ({
    nodes: nodes.map((node) => node.id).sort(),
    edges: edges.map(edgeKey).sort(),
    more,
});

describe('neighbourhood', () => {
    const ONE_HOP = [CHECKOUT_WRITES, BILLING_READS, UNKNOWN_READS, ANALYTICS_READS_EU];

    it('takes the writers and readers of a topic and of its virtual topics, without lineage', () => {
        expect(walk(ORDERS.id, 1)).toEqual(
            expected([ORDERS, EU_ORDERS, CHECKOUT, BILLING, UNKNOWN, ANALYTICS], ONE_HOP, true));
    });

    it('goes one edge further per hop until there is nothing more', () => {
        expect(walk(ORDERS.id, 2)).toEqual(expected(
            [ORDERS, EU_ORDERS, CHECKOUT, BILLING, UNKNOWN, ANALYTICS, INVOICES], [...ONE_HOP, BILLING_WRITES], true));
        expect(walk(ORDERS.id, 3)).toEqual(expected(
            [ORDERS, EU_ORDERS, CHECKOUT, BILLING, UNKNOWN, ANALYTICS, INVOICES, EMAIL],
            [...ONE_HOP, BILLING_WRITES, EMAIL_READS, ANALYTICS_READS_INVOICES],
            false,
        ));
    });

    it('never turns around towards other readers or inputs', () => {
        expect(walk(INVOICES.id, 10)).toEqual(expected(
            [INVOICES, EMAIL, ANALYTICS, BILLING, ORDERS, CHECKOUT],
            [EMAIL_READS, ANALYTICS_READS_INVOICES, BILLING_WRITES, BILLING_READS, CHECKOUT_WRITES],
            false,
        ));
    });

    it('starts at an application with the topics it reads and writes', () => {
        expect(walk(BILLING.id, 1)).toEqual(
            expected([BILLING, ORDERS, INVOICES], [BILLING_READS, BILLING_WRITES], true));
    });

    it('uses only the own edges of a virtual topic it starts from', () => {
        const { nodes, edges } = expected([EU_ORDERS, ORDERS, ANALYTICS], [ANALYTICS_READS_EU], false);

        expect(walk(EU_ORDERS.id, 1)).toMatchObject({ nodes, edges });
    });

    it('reaches the readers of the physical topic through a virtual one', () => {
        // given
        const producer = application('p', 'producer');
        const writes = edge('writes', producer.id, EU_ORDERS.id);
        const drawn = toDrawnGraph(graph([producer, EU_ORDERS, ORDERS, BILLING], [writes, BILLING_READS]));

        // then
        expect(walk(producer.id, 2, drawn)).toEqual(
            expected([producer, EU_ORDERS, ORDERS, BILLING], [writes, BILLING_READS], false));
    });

    it('ends at a cycle', () => {
        // given
        const [first, second] = [topic('first'), topic('second')];
        const [there, back] = [application('p', 'there'), application('p', 'back')];
        const edges = [
            edge('reads', first.id, there.id), edge('writes', there.id, second.id),
            edge('reads', second.id, back.id), edge('writes', back.id, first.id),
        ];
        const drawn = toDrawnGraph(graph([first, second, there, back], edges));

        // then
        expect(walk(first.id, 10, drawn)).toEqual(expected([first, second, there, back], edges, false));
    });

    it('is empty for an unknown id', () => {
        expect(walk('topic:default:gone', 3)).toEqual({ nodes: [], edges: [], more: false });
    });
});
