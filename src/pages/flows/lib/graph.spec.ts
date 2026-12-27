import { describe, expect, it } from 'vitest';
import {
    consumerGroup, edgeKey, LARGE_GRAPH, nodeDetails, nodeName, principalOf, shapeKey, toDrawnGraph, topicId,
} from './graph';
import type { DrawnGraph } from './graph';
import {
    application, BILLING_LINEAGE, BILLING_READS, CHECKOUT_WRITES, edge, EMAIL, EU_ORDERS, graph, INVOICES, LAST_SEEN,
    ORDERS, SCENARIO, summary, topic, UNKNOWN, UNKNOWN_READS,
} from './graph.fixtures';

const ids = (drawn: DrawnGraph) => drawn.nodes.map((node) => node.id).sort();
const keysOf = (edges: Parameters<typeof edgeKey>[0][]) => edges.map(edgeKey).sort();
const badgesOf = (drawn: DrawnGraph, id: string) => drawn.nodes.find((node) => node.id === id)?.badges;

describe('edgeKey', () => {
    const base = edge('reads', 'topic:default:a', 'app:default:p:x', { group: 'g', via: 'app:default:p:y' });

    it('ignores timestamps', () => {
        expect(edgeKey({ ...base, lastSeen: LAST_SEEN })).toBe(edgeKey(base));
    });

    it.each([
        ['from', { from: 'topic:default:b' }],
        ['to', { to: 'app:default:p:z' }],
        ['kind', { kind: 'writes' as const }],
        ['group', { group: 'h' }],
        ['via', { via: 'app:default:p:z' }],
    ])('tells edges apart by %s', (_field, change) => {
        expect(edgeKey({ ...base, ...change })).not.toBe(edgeKey(base));
    });
});

describe('consumerGroup', () => {
    it('names the group of a read, says when it is not known, and has none for a write', () => {
        expect(consumerGroup(BILLING_READS)).toBe('consumer group billing');
        expect(consumerGroup({ ...BILLING_READS, group: undefined })).toBe('consumer group not known');
        expect(consumerGroup(CHECKOUT_WRITES)).toBeUndefined();
    });
});

describe('toDrawnGraph', () => {
    it('draws every node and edge, badging virtual topics and unnamed applications', () => {
        const drawn = toDrawnGraph(SCENARIO);

        expect(ids(drawn)).toEqual(SCENARIO.nodes.map((node) => node.id).sort());
        expect(drawn.edges.map((e) => e.key)).toEqual(SCENARIO.edges.map(edgeKey));
        expect(badgesOf(drawn, EU_ORDERS.id)).toEqual(['virtual']);
        expect(badgesOf(drawn, UNKNOWN.id)).toEqual(['unnamed']);
        expect(badgesOf(drawn, ORDERS.id)).toEqual([]);
    });

    it('badges topics without reader or writer as the summary lists them', () => {
        const drawn = toDrawnGraph(SCENARIO, summary({
            topicsWithoutReader: [EU_ORDERS.id],
            topicsWithoutWriter: [EU_ORDERS.id, INVOICES.id],
        }));

        expect(badgesOf(drawn, EU_ORDERS.id)).toEqual(['virtual', 'no reader', 'no writer']);
        expect(badgesOf(drawn, INVOICES.id)).toEqual(['no writer']);
    });
});

describe('nodeName', () => {
    it('is the label of a known id', () => {
        expect(nodeName(ORDERS.id, { [ORDERS.id]: 'Orders' })).toBe('Orders');
    });

    it.each([
        ['topic:default:orders', 'orders'],
        ['topic:eu:orders', 'orders'],
        ['app:default:User:a:billing', 'User:a:billing'],
        ['app:eu:User:alice:billing:v2', 'User:alice:billing:v2'],
        ['unidentified:eu:User:alice', 'User:alice'],
    ])('drops the kind and virtual cluster of the unknown id %s', (id, name) => {
        expect(nodeName(id, { [ORDERS.id + '.other']: 'other' })).toBe(name);
        expect(nodeName(id)).toBe(name);
    });
});

describe('topicId', () => {
    const namesake = application('p', 'payments', ['payments'], 'eu');
    const payments = topic('payments', { virtualCluster: 'eu' });

    it('is the id of the topic with that name, not of an application labelled so', () => {
        expect(topicId([namesake, payments], 'payments')).toBe('topic:eu:payments');
    });

    it('takes the first of the topics with that name', () => {
        expect(topicId([payments, topic('payments')], 'payments')).toBe(payments.id);
    });

    it('is undefined without such a topic', () => {
        expect(topicId([namesake, ORDERS], 'payments')).toBeUndefined();
    });
});

describe('principalOf', () => {
    it.each([
        [application('checkout', 'checkout-svc'), 'checkout'],
        [application('User:alice', 'billing:v2'), 'User:alice'],
        [application('User:alice', 'billing:v2', ['c'], 'eu'), 'User:alice'],
        [{ ...UNKNOWN, id: 'unidentified:default:User:alice', label: 'User:alice' }, 'User:alice'],
        [{ ...UNKNOWN, id: 'unidentified:eu:User:alice', label: 'User:alice', virtualCluster: 'eu' }, 'User:alice'],
        [topic('payments', { virtualCluster: 'eu' }), ''],
        [ORDERS, ''],
    ])('reads the principal of $id', (node, principal) => {
        expect(principalOf(node)).toBe(principal);
    });
});

describe('nodeDetails', () => {
    const drawn = toDrawnGraph(SCENARIO);

    it('sums up a topic from the applications writing and reading it', () => {
        const details = nodeDetails(drawn, ORDERS.id)!;

        expect(details.node.id).toBe(ORDERS.id);
        expect(details.principals).toEqual(['batch', 'billing', 'checkout']);
        expect(details.clientIds).toEqual(['billing', 'checkout-svc-1', 'checkout-svc-2', 'rdkafka']);
        expect(details.groups).toEqual(['billing']);
        expect(details.firstSeen).toBe(CHECKOUT_WRITES.firstSeen);
        expect(details.lastSeen).toBe(UNKNOWN_READS.lastSeen);
        expect(details).not.toHaveProperty('written');
        expect(details).not.toHaveProperty('read');
        expect(keysOf(details.edges)).toEqual(keysOf([CHECKOUT_WRITES, BILLING_READS, BILLING_LINEAGE, UNKNOWN_READS]));
    });

    it('sums up an application from its own identities and edges', () => {
        const details = nodeDetails(drawn, EMAIL.id)!;

        expect(details.principals).toEqual(['email']);
        expect(details.clientIds).toEqual(['email-svc']);
        expect(details.groups).toEqual(['email-svc']);
    });

    it('is null for a node that is not in the graph', () => {
        expect(nodeDetails(drawn, 'topic:default:gone')).toBeNull();
    });
});

describe('shapeKey', () => {
    const drawn = toDrawnGraph(SCENARIO);

    it('ignores timestamps, badges and order', () => {
        const refreshed = toDrawnGraph(graph(
            [...SCENARIO.nodes].reverse(),
            [...SCENARIO.edges].reverse().map((e) => ({ ...e, lastSeen: '2026-12-26T00:00:00Z' })),
        ), summary());

        expect(shapeKey(refreshed)).toBe(shapeKey(drawn));
    });

    it('changes when a node or an edge comes or goes', () => {
        expect(shapeKey({ ...drawn, nodes: drawn.nodes.slice(1) })).not.toBe(shapeKey(drawn));
        expect(shapeKey({ ...drawn, edges: drawn.edges.slice(1) })).not.toBe(shapeKey(drawn));
    });
});

it('draws up to 150 nodes unasked', () => {
    expect(LARGE_GRAPH).toBe(150);
});
