import { describe, expect, it } from 'vitest';
import type { FlowEdgeView, FlowNodeView } from '@/api/types';
import { around } from './around';
import { edgeKey, toDrawnGraph, type DrawnGraph } from './graph';
import {
    ANALYTICS, ANALYTICS_READS_EU, ANALYTICS_READS_INVOICES, application, BILLING, BILLING_READS, BILLING_WRITES,
    CHECKOUT, CHECKOUT_WRITES, edge, EMAIL, EMAIL_READS, EU_ORDERS, graph, INVOICES, LEGACY, LEGACY_WRITES, ORDERS,
    ORDERS_V1, SCENARIO, topic, UNKNOWN, UNKNOWN_READS,
} from './graph.fixtures';

const scenario = toDrawnGraph(SCENARIO);

const contents = (drawn: DrawnGraph) => ({
    nodes: drawn.nodes.map((node) => node.id).sort(),
    edges: drawn.edges.map((e) => e.key).sort(),
});

const expected = (nodes: FlowNodeView[], edges: FlowEdgeView[]) => ({
    nodes: nodes.map((node) => node.id).sort(),
    edges: edges.map(edgeKey).sort(),
});

const ORDERS_NODES = [ORDERS, EU_ORDERS, CHECKOUT, BILLING, UNKNOWN, ANALYTICS];
const ORDERS_EDGES = [CHECKOUT_WRITES, BILLING_READS, UNKNOWN_READS, ANALYTICS_READS_EU];

describe('around', () => {
    it('is one hop around a topic, without lineage', () => {
        expect(contents(around(scenario, [ORDERS.id]))).toEqual(expected(ORDERS_NODES, ORDERS_EDGES));
    });

    it('unites the surroundings of several ids without duplicates', () => {
        expect(contents(around(scenario, [ORDERS.id, INVOICES.id, ORDERS.id]))).toEqual(expected(
            [...ORDERS_NODES, INVOICES, EMAIL],
            [...ORDERS_EDGES, BILLING_WRITES, EMAIL_READS, ANALYTICS_READS_INVOICES],
        ));
    });

    it('stands for all applications of exactly that principal', () => {
        expect(contents(around(scenario, ['principal:batch']))).toEqual(
            expected([LEGACY, ORDERS_V1, UNKNOWN, ORDERS], [LEGACY_WRITES, UNKNOWN_READS]));
        expect(contents(around(scenario, ['principal:bat']))).toEqual(expected([], []));
    });

    it('knows a principal with a colon', () => {
        const billing = application('User:alice', 'billing:v2');
        const reads = edge('reads', ORDERS.id, billing.id);
        const drawn = toDrawnGraph(graph([ORDERS, billing], [reads]));

        expect(contents(around(drawn, ['principal:User:alice']))).toEqual(expected([ORDERS, billing], [reads]));
    });

    it('keeps a node without any edge', () => {
        const lonely = topic('lonely');
        const drawn = toDrawnGraph(graph([...SCENARIO.nodes, lonely], SCENARIO.edges));

        expect(contents(around(drawn, [lonely.id]))).toEqual(expected([lonely], []));
    });

    it.each([[[]], [['topic:default:gone', 'principal:nobody']]])('is empty for %j', (ids) => {
        expect(contents(around(scenario, ids))).toEqual(expected([], []));
    });
});
