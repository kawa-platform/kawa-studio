import { describe, expect, it } from 'vitest';
import type { FlowEdgeView, FlowNodeView, FlowSummaryView } from '@/api/types';
import { toDrawnGraph } from './graph';
import {
    ANALYTICS, application, BILLING, CHECKOUT, edge, EMAIL, EU_ORDERS, FIRST_SEEN, graph, INVOICES, LAST_SEEN, LEGACY,
    ORDERS, ORDERS_V1, SCENARIO, summary, topic, UNKNOWN,
} from './graph.fixtures';
import { overviewRows } from './overview';

const rowsOf = (nodes: FlowNodeView[], edges: FlowEdgeView[], extra: Partial<FlowSummaryView> = {}) =>
    overviewRows(toDrawnGraph(
        graph(nodes, edges),
        summary({ topicsWithoutReader: [], ...extra }),
    ));

const rowOf = (rows: ReturnType<typeof overviewRows>, node: FlowNodeView) => rows.find((row) => row.id === node.id)!;

const apps = (count: number) => Array.from({ length: count }, (_, i) => application('p', `app-${i}`));
const topics = (count: number) => Array.from({ length: count }, (_, i) => topic(`t${i}`));

describe('overviewRows', () => {
    it('has a row per node, newest first and then by name', () => {
        const rows = overviewRows(toDrawnGraph(SCENARIO, summary()));

        expect(rows.map((row) => row.id)).toEqual([
            UNKNOWN, ORDERS, ANALYTICS, BILLING, CHECKOUT, EMAIL, EU_ORDERS, INVOICES, LEGACY, ORDERS_V1,
        ].map((node) => node.id));
        expect(rows.map((row) => [row.name, row.what, row.connections, row.findings])).toEqual([
            ['batch', 'unnamed client', 'reads 1 topic', ['unidentified']],
            ['orders', 'physical topic', '1 writer · 2 readers', []],
            ['analytics', 'application', 'reads 2 topics', []],
            ['billing', 'application', 'reads 1 topic · writes 1 topic', []],
            ['checkout-svc', 'application', 'writes 1 topic', []],
            ['email-svc', 'application', 'reads 1 topic', []],
            ['eu.orders', 'virtual topic', '1 reader', []],
            ['invoices', 'physical topic', '1 writer · 2 readers', []],
            ['legacy-job', 'application', 'writes 1 topic', []],
            ['orders-v1', 'physical topic', '1 writer · nobody reads', ['no-reader']],
        ]);
        expect(rows[0]!.lastSeen).toBe('2026-12-25T11:00:00Z');
        expect(rows[2]!.lastSeen).toBe(LAST_SEEN);
    });

    it('has the principal of an application or client, not of a topic', () => {
        const rows = overviewRows(toDrawnGraph(SCENARIO, summary()));

        expect(rowOf(rows, UNKNOWN).principal).toBe('batch');
        expect(rowOf(rows, LEGACY).principal).toBe('batch');
        expect(rowOf(rows, ORDERS).principal).toBeUndefined();
    });

    it('counts the distinct applications of a topic', () => {
        const [first, second, ...readers] = apps(7);
        const target = topic('target');
        const rows = rowsOf([target, first!, second!, ...readers], [
            edge('writes', first!.id, target.id),
            edge('writes', second!.id, target.id),
            ...readers.map((reader) => edge('reads', target.id, reader.id)),
            edge('reads', target.id, readers[0]!.id, { group: 'again' }),
        ]);

        expect(rowOf(rows, target).connections).toBe('2 writers · 5 readers');
    });

    it('counts the distinct topics of an application', () => {
        const [a, b, c] = topics(3);
        const app = application('p', 'busy');
        const rows = rowsOf([a!, b!, c!, app], [
            ...[a!, b!, c!].map((source) => edge('reads', source.id, app.id)),
            edge('reads', a!.id, app.id, { group: 'again' }),
            edge('writes', app.id, a!.id),
            edge('writes', app.id, b!.id),
        ]);

        expect(rowOf(rows, app).connections).toBe('reads 3 topics · writes 2 topics');
    });

    it('says that nobody writes or reads only with the badge for it', () => {
        const [flagged, plain] = topics(2);
        const rows = rowsOf([flagged!, plain!], [], {
            topicsWithoutReader: [flagged!.id],
            topicsWithoutWriter: [flagged!.id],
        });

        expect(rowOf(rows, flagged!)).toMatchObject({
            connections: 'nobody writes · nobody reads', findings: ['no-reader', 'no-writer'],
        });
        expect(rowOf(rows, plain!)).toMatchObject({ connections: '', findings: [] });
    });

    it('ignores lineage, also for when a node was last seen', () => {
        const [source, target] = topics(2);
        const app = application('p', 'copy');
        const rows = rowsOf([source!, target!, app], [
            edge('lineage', source!.id, target!.id, { via: app.id, lastSeen: '2026-12-26T00:00:00Z' }),
            edge('reads', source!.id, app.id, { lastSeen: FIRST_SEEN }),
        ]);

        expect(rowOf(rows, source!)).toMatchObject({ connections: '1 reader', lastSeen: FIRST_SEEN });
        expect(rowOf(rows, target!).connections).toBe('');
        expect(rowOf(rows, target!).lastSeen).toBeUndefined();
        expect(rowOf(rows, app)).toMatchObject({ connections: 'reads 1 topic', lastSeen: FIRST_SEEN });
    });

    it('takes the newest of the edges, and puts rows never seen last, by name', () => {
        const [idle, quiet, old, fresh] = [topic('a-idle'), topic('b-quiet'), topic('c-old'), topic('d-fresh')];
        const app = application('p', 'writer');
        const rows = rowsOf([quiet!, old!, idle!, fresh!, app], [
            edge('writes', app.id, old!.id, { lastSeen: FIRST_SEEN }),
            edge('writes', app.id, fresh!.id, { lastSeen: FIRST_SEEN }),
            edge('writes', app.id, fresh!.id, { lastSeen: LAST_SEEN, group: 'later' }),
            edge('writes', app.id, quiet!.id, { lastSeen: undefined }),
        ]);

        expect(rows.map((row) => row.name)).toEqual(['d-fresh', 'writer', 'c-old', 'a-idle', 'b-quiet']);
        expect(rowOf(rows, fresh!).lastSeen).toBe(LAST_SEEN);
        expect(rowOf(rows, quiet!).lastSeen).toBeUndefined();
    });
});
