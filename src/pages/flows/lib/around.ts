import { PRINCIPAL } from './chips';
import { principalOf, subgraph, type DrawnGraph, type DrawnNode } from './graph';
import { neighbourhood } from './neighbourhood';

/// The node ids a chip stands for.
export function nodesFor(nodes: readonly DrawnNode[], id: string): string[] {
    if (!id.startsWith(PRINCIPAL)) return [id];
    const principal = id.slice(PRINCIPAL.length);
    return nodes.filter((n) => n.kind === 'application' && principalOf(n) === principal).map((n) => n.id);
}

/// What is directly around each of the chips, together.
export function around(graph: DrawnGraph, ids: readonly string[]): DrawnGraph {
    const nodes = new Set<string>();
    const edges = new Set<string>();
    for (const id of ids.flatMap((chip) => nodesFor(graph.nodes, chip))) {
        const near = neighbourhood(graph, id, 1).graph;
        near.nodes.forEach((n) => nodes.add(n.id));
        near.edges.forEach((e) => edges.add(e.key));
    }
    return subgraph(graph, nodes, edges);
}
