import { byTime, principalOf, type DrawnEdge, type DrawnGraph, type DrawnNode } from './graph';

export type Finding = 'no-reader' | 'no-writer' | 'unidentified';
export type What = 'physical topic' | 'virtual topic' | 'application' | 'unnamed client';
export type OverviewRow = {
    id: string; name: string; principal?: string; what: What; connections: string; lastSeen?: string; findings: Finding[];
};

function whatIs(node: DrawnNode): What {
    if (node.kind === 'topic') return node.virtual ? 'virtual topic' : 'physical topic';
    return node.unidentified ? 'unnamed client' : 'application';
}

const counted = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;

/// Every node of the graph with what it is connected to, the most recently active first. Lineage does not count.
export function overviewRows(graph: DrawnGraph): OverviewRow[] {
    // Grouped once: filtering all edges for every node is too slow for a large graph.
    const flows = new Map<string, DrawnEdge[]>();
    for (const edge of graph.edges) {
        if (edge.kind === 'lineage') continue;
        for (const id of [edge.from, edge.to]) {
            const own = flows.get(id);
            if (own) own.push(edge);
            else flows.set(id, [edge]);
        }
    }
    const rows = graph.nodes.map((node): OverviewRow => {
        const edges = flows.get(node.id) ?? [];
        const writes = edges.filter((e) => e.kind === 'writes');
        const reads = edges.filter((e) => e.kind === 'reads');
        const noReader = node.badges.includes('no reader');
        const noWriter = node.badges.includes('no writer');

        let parts: string[];
        if (node.kind === 'topic') {
            const writers = new Set(writes.map((e) => e.from)).size;
            const readers = new Set(reads.map((e) => e.to)).size;
            parts = [
                writers ? counted(writers, 'writer') : noWriter ? 'nobody writes' : '',
                readers ? counted(readers, 'reader') : noReader ? 'nobody reads' : '',
            ];
        } else {
            const read = new Set(reads.map((e) => e.from)).size;
            const written = new Set(writes.map((e) => e.to)).size;
            parts = [read ? `reads ${counted(read, 'topic')}` : '', written ? `writes ${counted(written, 'topic')}` : ''];
        }

        const findings: Finding[] = [];
        if (noReader) findings.push('no-reader');
        if (noWriter) findings.push('no-writer');
        if (node.badges.includes('unnamed')) findings.push('unidentified');

        return {
            id: node.id,
            name: node.label,
            principal: principalOf(node) || undefined,
            what: whatIs(node),
            connections: parts.filter(Boolean).join(' · '),
            lastSeen: byTime(edges.map((e) => e.lastSeen)).at(-1),
            findings,
        };
    });
    const seen = (row: OverviewRow): number => (row.lastSeen ? Date.parse(row.lastSeen) : 0);
    return rows.sort((a, b) => seen(b) - seen(a) || a.name.localeCompare(b.name));
}
