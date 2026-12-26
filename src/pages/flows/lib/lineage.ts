import { familyOf, topicFamilies, topicId, type DrawnEdge, type DrawnGraph } from './graph';

/// The topics a topic's records end up in: its lineage edges, followed downstream.
export function lineageFrom(graph: DrawnGraph, topic: string, { inferred }: { inferred: boolean }): DrawnGraph {
    const byId = new Map(graph.nodes.map((n) => [n.id, n]));
    const start = byId.get(topicId(graph.nodes, topic) ?? '');
    if (!start) return { nodes: [], edges: [] };

    const lineage = graph.edges.filter((e) => e.kind === 'lineage' && (inferred || e.basis !== 'inferred'));
    const members = topicFamilies(graph);
    const walked = new Set<DrawnEdge>();
    const reached = new Set([start.id]);
    const expanded = new Set([familyOf(start)]);
    const queue = [start];

    // The queue grows while it is read; each family enters it once, so cycles end.
    for (const node of queue) {
        // Starting at a virtual topic, only its own edges count.
        const from = new Set(node === start && node.physical ? [node.id] : members.get(familyOf(node)));
        for (const edge of lineage) {
            const next = byId.get(edge.to);
            if (!from.has(edge.from) || !next) continue;
            walked.add(edge);
            reached.add(edge.from).add(next.id);
            if (!expanded.has(familyOf(next))) {
                expanded.add(familyOf(next));
                queue.push(next);
            }
        }
    }

    for (const id of [...reached]) {
        const physical = byId.get(id)?.physical;
        if (physical) reached.add(physical);
    }
    return {
        nodes: graph.nodes.filter((n) => reached.has(n.id)),
        edges: graph.edges.filter((e) => walked.has(e)),
    };
}
