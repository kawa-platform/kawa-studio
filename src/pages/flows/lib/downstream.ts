import { familyOf, subgraph, topicFamilies, type DrawnEdge, type DrawnGraph, type DrawnNode } from './graph';

/// Where the data of these topics ends up, through the applications that read it and write on. `likely` holds
/// the writes edges that are only reached by inferred lineage.
export function downstream(graph: DrawnGraph, ids: readonly string[]): { graph: DrawnGraph; likely: Set<string> } {
    const byId = new Map(graph.nodes.map((n) => [n.id, n]));
    const members = topicFamilies(graph);
    const nodes = new Set<string>();
    const edges = new Set<string>();
    const written = new Set<string>();
    const certain = new Set<string>();

    // The queue grows while it is read; each topic enters it once, so cycles end.
    const queued = new Set<string>();
    const queue: string[] = [];
    const reach = (ids: string[]): void => {
        for (const topic of ids) {
            if (queued.has(topic)) continue;
            queued.add(topic);
            queue.push(topic);
        }
    };
    const family = (topic: DrawnNode): string[] => members.get(familyOf(topic)) ?? [topic.id];
    const walk = (edge: DrawnEdge): void => {
        edges.add(edge.key);
        nodes.add(edge.from).add(edge.to);
    };

    for (const id of ids) {
        const start = byId.get(id);
        if (start?.kind !== 'topic') continue;
        nodes.add(id);
        // A virtual start stands for itself only.
        reach(start.physical ? [id] : family(start));
    }
    for (const topic of queue) {
        for (const edge of graph.edges) {
            if (edge.from !== topic) continue;
            if (edge.kind === 'reads' && byId.has(edge.to)) walk(edge);
            const target = edge.kind === 'lineage' ? byId.get(edge.to) : undefined;
            if (!target) continue;
            nodes.add(target.id);
            reach(family(target));
            for (const write of graph.edges) {
                if (write.kind !== 'writes' || write.from !== edge.via || write.to !== target.id || !byId.has(write.from)) continue;
                walk(write);
                written.add(write.key);
                if (edge.basis !== 'inferred') certain.add(write.key);
            }
        }
    }

    for (const node of [...nodes]) {
        const physical = byId.get(node)?.physical;
        if (physical) nodes.add(physical);
    }
    return { graph: subgraph(graph, nodes, edges), likely: new Set([...written].filter((key) => !certain.has(key))) };
}
