import { describe, expect, it } from 'vitest';
import { toDrawnGraph } from './graph';
import { searchNodes } from './search';
import { application, graph, SCENARIO } from './graph.fixtures';

const { nodes } = toDrawnGraph(SCENARIO);
const found = (query: string) => searchNodes(nodes, query).map((node) => node.label);

describe('searchNodes', () => {
    it('lists labels starting with the trimmed query first, ignoring case, each group by label', () => {
        expect(found('  ORD ')).toEqual(['orders', 'orders-v1', 'eu.orders']);
    });

    it('matches applications by their principal', () => {
        expect(found('batch')).toEqual(['batch', 'legacy-job']);
    });

    it('matches a principal with a colon, but not the virtual cluster before it', () => {
        const other = toDrawnGraph(graph([application('User:alice', 'billing', ['c'], 'eu')], [])).nodes;

        expect(searchNodes(other, 'user:alice').map((node) => node.label)).toEqual(['billing']);
        expect(searchNodes(other, 'eu:')).toEqual([]);
    });

    it.each(['', '   ', 'nothing'])('finds nothing for "%s"', (query) => {
        expect(found(query)).toEqual([]);
    });
});
