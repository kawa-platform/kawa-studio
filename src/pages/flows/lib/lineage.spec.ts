import { describe, expect, it } from 'vitest';
import type { FlowEdgeView, FlowNodeView } from '@/api/types';
import { edgeKey, toDrawnGraph } from './graph';
import { lineageFrom } from './lineage';
import {
    application, BILLING, BILLING_LINEAGE, edge, EU_ORDERS, graph, INFERRED_LINEAGE, INVOICES, ORDERS, ORDERS_V1, SCENARIO, topic,
} from './graph.fixtures';

const lineage = (from: string, to: string) =>
    edge('lineage', topic(from).id, topic(to).id, { basis: 'transaction', via: BILLING.id });

const scenario = toDrawnGraph(graph(SCENARIO.nodes, [...SCENARIO.edges, INFERRED_LINEAGE]));

function walk(name: string, drawn = scenario, inferred = true) {
    const result = lineageFrom(drawn, name, { inferred });
    return { nodes: result.nodes.map((node) => node.id).sort(), edges: result.edges.map(edgeKey).sort() };
}

const expected = (nodes: FlowNodeView[], edges: FlowEdgeView[]) =>
    ({ nodes: nodes.map((node) => node.id).sort(), edges: edges.map(edgeKey).sort() });

describe('lineageFrom', () => {
    it('follows lineage edges downstream only, without applications or their flows', () => {
        expect(walk('orders')).toEqual(expected([ORDERS, INVOICES, ORDERS_V1], [BILLING_LINEAGE, INFERRED_LINEAGE]));
        expect(walk('invoices')).toEqual(expected([INVOICES, ORDERS_V1], [INFERRED_LINEAGE]));
    });

    it('neither draws nor walks past inferred edges when they are off', () => {
        const beyond = lineage('orders-v1', 'archive');
        const drawn = toDrawnGraph(graph(
            [...SCENARIO.nodes, topic('archive')], [BILLING_LINEAGE, INFERRED_LINEAGE, beyond]));

        expect(walk('orders', drawn, false)).toEqual(expected([ORDERS, INVOICES], [BILLING_LINEAGE]));
    });

    it('ends at a cycle, keeping the edge back', () => {
        const edges = [lineage('a', 'b'), lineage('b', 'a')];
        const drawn = toDrawnGraph(graph([topic('a'), topic('b')], edges));

        expect(walk('a', drawn)).toEqual(expected([topic('a'), topic('b')], edges));
    });

    it.each(['orders', 'eu.orders'])('follows the physical and virtual topics once %s is reached', (reached) => {
        // given
        const fromPhysical = lineage('orders', 'x');
        const fromVirtual = lineage('eu.orders', 'y');
        const into = lineage('source', reached);
        const nodes = [topic('source'), ORDERS, EU_ORDERS, topic('x'), topic('y')];
        const drawn = toDrawnGraph(graph(nodes, [into, fromPhysical, fromVirtual]));

        // then
        expect(walk('source', drawn)).toEqual(expected(nodes, [into, fromPhysical, fromVirtual]));
    });

    it('starts at a physical topic with the edges of its virtual topics too', () => {
        const edges = [lineage('orders', 'x'), lineage('eu.orders', 'y')];
        const nodes = [ORDERS, EU_ORDERS, topic('x'), topic('y')];

        expect(walk('orders', toDrawnGraph(graph(nodes, edges)))).toEqual(expected(nodes, edges));
    });

    it('starts at a virtual topic with its own edges only', () => {
        const own = lineage('eu.orders', 'y');
        const drawn = toDrawnGraph(graph(
            [ORDERS, EU_ORDERS, topic('x'), topic('y')], [lineage('orders', 'x'), own]));

        expect(walk('eu.orders', drawn)).toEqual(expected([EU_ORDERS, ORDERS, topic('y')], [own]));
    });

    it('starts at the topic of that name in its virtual cluster, not at an application labelled so', () => {
        // given
        const eu = { virtualCluster: 'eu' };
        const [payments, ledger] = [topic('payments', eu), topic('ledger', eu)];
        const namesake = application('User:alice', 'payments', ['c'], 'eu');
        const carried = edge('lineage', payments.id, ledger.id, { basis: 'transaction', via: namesake.id });
        const drawn = toDrawnGraph(graph([namesake, payments, ledger], [carried]));

        // then
        expect(walk('payments', drawn)).toEqual(expected([payments, ledger], [carried]));
    });

    it('holds only the start topic without lineage, and nothing for an unknown topic', () => {
        expect(walk('orders-v1', toDrawnGraph(SCENARIO))).toEqual(expected([ORDERS_V1], []));
        expect(walk('gone')).toEqual(expected([], []));
    });
});
