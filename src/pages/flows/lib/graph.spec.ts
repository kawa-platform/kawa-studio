import { describe, expect, it } from 'vitest';
import { edgeKey, filterGraph, LARGE_GRAPH, nodeDetails, principalOf, shapeKey, toDrawnGraph } from './graph';
import type { DrawnGraph } from './graph';
import {
    ANALYTICS, ANALYTICS_READS_EU, application, BILLING, BILLING_LINEAGE, BILLING_READS, BILLING_WRITES, CHECKOUT,
    CHECKOUT_WRITES, edge, EMAIL, EU_ORDERS, graph, INFERRED_LINEAGE, INVOICES, LAST_SEEN, ORDERS, SCENARIO, summary,
    topic, UNKNOWN, UNKNOWN_READS,
} from './graph.fixtures';

const ids = (drawn: DrawnGraph) => drawn.nodes.map((node) => node.id).sort();
const keysOf = (edges: Parameters<typeof edgeKey>[0][]) => edges.map(edgeKey).sort();
const badgesOf = (drawn: DrawnGraph, id: string) => drawn.nodes.find((node) => node.id === id)?.badges;

describe('edgeKey', () => {
    const base = edge('reads', 'topic:a', 'app:p:x', { group: 'g', via: 'app:p:y' });

    it('ignores rates and timestamps', () => {
        expect(edgeKey({ ...base, recordsPerSec: 5, bytesPerSec: 9, lastSeen: LAST_SEEN })).toBe(edgeKey(base));
    });

    it.each([
        ['from', { from: 'topic:b' }],
        ['to', { to: 'app:p:z' }],
        ['kind', { kind: 'writes' as const }],
        ['group', { group: 'h' }],
        ['via', { via: 'app:p:z' }],
    ])('tells edges apart by %s', (_field, change) => {
        expect(edgeKey({ ...base, ...change })).not.toBe(edgeKey(base));
    });
});

describe('toDrawnGraph', () => {
    it('draws every node and edge, badging virtual topics and unidentified applications', () => {
        const drawn = toDrawnGraph(SCENARIO);

        expect(ids(drawn)).toEqual(SCENARIO.nodes.map((node) => node.id).sort());
        expect(drawn.edges.map((e) => e.key)).toEqual(SCENARIO.edges.map(edgeKey));
        expect([...drawn.nodes, ...drawn.edges].filter((item) => item.idle)).toEqual([]);
        expect(badgesOf(drawn, EU_ORDERS.id)).toEqual(['virtual']);
        expect(badgesOf(drawn, UNKNOWN.id)).toEqual(['unidentified']);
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

    it('adds as idle only what the 30 day graph has beyond the current one', () => {
        // given
        const current = graph([CHECKOUT, ORDERS], [CHECKOUT_WRITES]);
        const month = graph(
            [CHECKOUT, ORDERS, BILLING],
            [{ ...CHECKOUT_WRITES, recordsPerSec: 1 }, BILLING_READS],
            { window: '30d' },
        );

        // when
        const drawn = toDrawnGraph(current, undefined, month);

        // then
        expect(drawn.nodes.map((node) => [node.id, node.idle]).sort()).toEqual(
            [[BILLING.id, true], [CHECKOUT.id, false], [ORDERS.id, false]]);
        expect(drawn.edges.map((e) => [e.key, e.idle, e.recordsPerSec])).toEqual([
            [edgeKey(CHECKOUT_WRITES), false, 2100],
            [edgeKey(BILLING_READS), true, 2000],
        ]);
    });
});

describe('principalOf', () => {
    it.each([
        [application('checkout', 'checkout-svc'), 'checkout'],
        [application('User:alice', 'billing:v2'), 'User:alice'],
        [{ ...UNKNOWN, id: 'unidentified:User:alice', label: 'User:alice' }, 'User:alice'],
        [ORDERS, ''],
    ])('reads the principal of $id', (node, principal) => {
        expect(principalOf(node)).toBe(principal);
    });
});

describe('filterGraph', () => {
    const all = toDrawnGraph(graph(SCENARIO.nodes, [...SCENARIO.edges, INFERRED_LINEAGE]));

    it('keeps all nodes without a filter, also those without an edge', () => {
        const lonely = toDrawnGraph(graph([...SCENARIO.nodes, topic('lonely')], SCENARIO.edges));

        expect(ids(filterGraph(lonely, { inferred: true }))).toEqual(ids(lonely));
    });

    it('drops only inferred lineage when inferred is off', () => {
        const filtered = filterGraph(all, { inferred: false });

        expect(keysOf(filtered.edges)).toEqual(keysOf(SCENARIO.edges));
        expect(ids(filtered)).toEqual(ids(all));
    });

    it('keeps the flows and lineage of the applications of exactly that principal', () => {
        const filtered = filterGraph(all, { principal: 'billing', inferred: true });

        expect(keysOf(filtered.edges)).toEqual(keysOf([BILLING_READS, BILLING_WRITES, BILLING_LINEAGE]));
        expect(ids(filtered)).toEqual([BILLING.id, INVOICES.id, ORDERS.id].sort());
        expect(filterGraph(all, { principal: 'bill', inferred: true }).nodes).toEqual([]);
    });

    it('keeps the edges of topics starting with the prefix, and the physical topic of a kept virtual one', () => {
        const filtered = filterGraph(all, { prefix: 'eu.', inferred: true });

        expect(keysOf(filtered.edges)).toEqual(keysOf([ANALYTICS_READS_EU]));
        expect(ids(filtered)).toEqual([ANALYTICS.id, EU_ORDERS.id, ORDERS.id].sort());
    });

    it('applies principal and prefix together', () => {
        const filtered = filterGraph(all, { principal: 'billing', prefix: 'inv', inferred: true });

        expect(keysOf(filtered.edges)).toEqual(keysOf([BILLING_WRITES, BILLING_LINEAGE]));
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
        expect(details.written).toEqual({ recordsPerSec: 2100, bytesPerSec: 530112 });
        expect(details.read).toEqual({ recordsPerSec: 2100, bytesPerSec: 530000 });
        expect(keysOf(details.edges)).toEqual(keysOf([CHECKOUT_WRITES, BILLING_READS, BILLING_LINEAGE, UNKNOWN_READS]));
    });

    it('sums up an application from its own identities and edges', () => {
        const details = nodeDetails(drawn, EMAIL.id)!;

        expect(details.principals).toEqual(['email']);
        expect(details.clientIds).toEqual(['email-svc']);
        expect(details.groups).toEqual(['email-svc']);
        expect(details.written).toEqual({ recordsPerSec: 0, bytesPerSec: 0 });
        expect(details.read).toEqual({ recordsPerSec: 800, bytesPerSec: 200000 });
    });

    it('is null for a node that is not in the graph', () => {
        expect(nodeDetails(drawn, 'topic:gone')).toBeNull();
    });
});

describe('shapeKey', () => {
    const drawn = toDrawnGraph(SCENARIO);

    it('ignores rates, timestamps, badges and order', () => {
        const refreshed = toDrawnGraph(graph(
            [...SCENARIO.nodes].reverse(),
            [...SCENARIO.edges].reverse().map((e) => ({ ...e, recordsPerSec: e.recordsPerSec + 1, lastSeen: '2026-12-26T00:00:00Z' })),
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
