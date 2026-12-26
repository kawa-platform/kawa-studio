import { familyOf, topicFamilies, type DrawnEdge, type DrawnGraph, type DrawnNode } from './graph';

type Direction = 'downstream' | 'upstream';

/// What lies within `hops` of a node, following the data one way at a time: what it flows into, and where
/// it comes from. `more` says whether another hop would add anything.
export function neighbourhood(graph: DrawnGraph, id: string, hops: number): { graph: DrawnGraph; more: boolean } {
    const byId = new Map(graph.nodes.map((n) => [n.id, n]));
    const start = byId.get(id);
    if (!start) return { graph: { nodes: [], edges: [] }, more: false };

    const near = walk(graph, byId, start, hops);
    const further = walk(graph, byId, start, hops + 1);
    return {
        graph: near,
        more: further.nodes.length > near.nodes.length || further.edges.length > near.edges.length,
    };
}

function walk(graph: DrawnGraph, byId: Map<string, DrawnNode>, start: DrawnNode, hops: number): DrawnGraph {
    const members = topicFamilies(graph);

    const walked = new Set<DrawnEdge>();
    const reached = new Set([start.id]);

    const follow = (direction: Direction): void => {
        // Data flows from `from` to `to` on every edge, so only the direction of the walk decides the ends.
        const [near, far] = direction === 'downstream' ? ['from', 'to'] as const : ['to', 'from'] as const;
        const expanded = new Set([familyOf(start)]);
        let frontier = [start];
        for (let hop = 1; hop <= hops && frontier.length; hop++) {
            const next: DrawnNode[] = [];
            for (const node of frontier) {
                // Asked about a virtual topic, the gateway counts only its own writers and readers.
                const own = node.kind !== 'topic' || (node === start && !!node.physical);
                const from = new Set(own ? [node.id] : members.get(familyOf(node)));
                // Downstream a topic is read and an application writes; upstream the other way round.
                const kind = (node.kind === 'topic') === (direction === 'downstream') ? 'reads' : 'writes';
                for (const edge of graph.edges) {
                    if (edge.kind !== kind || !from.has(edge[near])) continue;
                    const other = byId.get(edge[far]);
                    if (!other) continue;
                    walked.add(edge);
                    reached.add(edge[near]);
                    reached.add(other.id);
                    if (!expanded.has(familyOf(other))) {
                        expanded.add(familyOf(other));
                        next.push(other);
                    }
                }
            }
            frontier = next;
        }
    };
    follow('downstream');
    follow('upstream');

    for (const nodeId of [...reached]) {
        const physical = byId.get(nodeId)?.physical;
        if (physical) reached.add(physical);
    }
    return {
        nodes: graph.nodes.filter((n) => reached.has(n.id)),
        edges: graph.edges.filter((e) => walked.has(e)),
    };
}
