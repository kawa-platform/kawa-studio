import type { FlowEdgeView, FlowGraphView, FlowNodeView, FlowSummaryView } from '@/api/types';

export type Badge = 'virtual' | 'unnamed' | 'no reader' | 'no writer';

export type DrawnNode = FlowNodeView & { badges: Badge[] };
export type DrawnEdge = FlowEdgeView & { key: string };
export type DrawnGraph = { nodes: DrawnNode[]; edges: DrawnEdge[] };

export type NodeDetails = {
    node: DrawnNode;
    principals: string[];
    clientIds: string[];
    groups: string[];
    firstSeen?: string;
    lastSeen?: string;
    edges: DrawnEdge[];
};

/// Above this many nodes the graph is only drawn on request.
export const LARGE_GRAPH = 150;

/// What an unnamed client is; the API calls it unidentified.
export const UNNAMED_HINT = 'Has no client.id of its own, so it is shown by its login (principal). It may be several applications. '
    + 'Set client.id in the application to give it a name.';

export function edgeKey(edge: FlowEdgeView): string {
    return JSON.stringify([edge.from, edge.to, edge.kind, edge.group ?? null, edge.via ?? null]);
}

/// The name to show for a node id: its label when known, else the id without its kind and virtual cluster.
export function nodeName(id: string, labels: Readonly<Record<string, string>> = {}): string {
    return labels[id] ?? id.replace(/^(topic|app|unidentified):[^:]*:/, '');
}

export const NO_GROUP = 'consumer group not known';

/// The consumer group of a read, in words. A write has none.
export function consumerGroup(edge: FlowEdgeView): string | undefined {
    if (edge.kind !== 'reads') return undefined;
    return edge.group ? `consumer group ${edge.group}` : NO_GROUP;
}

export function toDrawnGraph(current: FlowGraphView, summary?: FlowSummaryView): DrawnGraph {
    const noReader = new Set(summary?.topicsWithoutReader);
    const noWriter = new Set(summary?.topicsWithoutWriter);
    return {
        nodes: current.nodes.map((n) => {
            const badges: Badge[] = [];
            if (n.virtual) badges.push('virtual');
            if (n.unidentified) badges.push('unnamed');
            if (noReader.has(n.id)) badges.push('no reader');
            if (noWriter.has(n.id)) badges.push('no writer');
            return { ...n, badges };
        }),
        edges: current.edges.map((e) => ({ ...e, key: edgeKey(e) })),
    };
}

/// The part of a graph with these node ids and edge keys, in the graph's order.
export function subgraph(graph: DrawnGraph, nodes: ReadonlySet<string>, edges: ReadonlySet<string>): DrawnGraph {
    return { nodes: graph.nodes.filter((n) => nodes.has(n.id)), edges: graph.edges.filter((e) => edges.has(e.key)) };
}

/// Ids are `app:<virtual cluster>:<principal>:<label>` and `unidentified:<virtual cluster>:<principal>`. A
/// principal and a label may contain a `:`, so the label says where the principal ends.
export function principalOf(node: FlowNodeView): string {
    if (node.kind === 'topic') return '';
    const principal = node.id.slice(`${node.unidentified ? 'unidentified' : 'app'}:${node.virtualCluster}:`.length);
    return node.unidentified ? principal : principal.slice(0, -(node.label.length + 1));
}

/// A topic is asked for by name, but drawn and walked by id. A name in several virtual clusters gives the first.
export function topicId(nodes: readonly FlowNodeView[], name: string): string | undefined {
    return nodes.find((n) => n.kind === 'topic' && n.label === name)?.id;
}

const distinct = (values: (string | undefined)[]): string[] =>
    [...new Set(values.filter((v): v is string => !!v))].sort();

/// Oldest first.
export const byTime = (values: (string | undefined)[]): string[] =>
    values.filter((v): v is string => !!v).sort((a, b) => Date.parse(a) - Date.parse(b));

export function nodeDetails(graph: DrawnGraph, id: string): NodeDetails | null {
    const node = graph.nodes.find((n) => n.id === id);
    if (!node) return null;
    const edges = graph.edges.filter((e) => e.from === id || e.to === id);
    // An application speaks for itself; a topic for the applications writing or reading it.
    const applicationIds = new Set(node.kind === 'application'
        ? [id]
        : edges.filter((e) => e.kind !== 'lineage').map((e) => (e.from === id ? e.to : e.from)));
    const applications = graph.nodes.filter((n) => applicationIds.has(n.id));
    const identities = applications.flatMap((n) => n.identities ?? []);
    return {
        node,
        principals: distinct([...applications.map(principalOf), ...identities.map((i) => i.principal)]),
        clientIds: distinct(identities.map((i) => i.clientId)),
        groups: distinct(edges.map((e) => e.group)),
        firstSeen: byTime(edges.map((e) => e.firstSeen))[0],
        lastSeen: byTime(edges.map((e) => e.lastSeen)).at(-1),
        edges,
    };
}

/// A physical topic and its virtual topics are one step of a walk, so they share a family, named by the
/// physical topic's id.
export const familyOf = (node: FlowNodeView): string => node.physical ?? node.id;

export function topicFamilies(graph: DrawnGraph): Map<string, string[]> {
    const members = new Map<string, string[]>();
    for (const n of graph.nodes) {
        if (n.kind === 'topic') members.set(familyOf(n), [...(members.get(familyOf(n)) ?? []), n.id]);
    }
    return members;
}

/// Changes only when a node or an edge is added or removed, which is when the graph needs a new layout.
export function shapeKey(graph: DrawnGraph): string {
    return JSON.stringify([
        graph.nodes.map((n) => JSON.stringify([n.id, n.physical ?? null])).sort(),
        graph.edges.map((e) => e.key).sort(),
    ]);
}
