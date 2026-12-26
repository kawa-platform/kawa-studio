import type { FlowEdgeView, FlowGraphView, FlowNodeView, FlowSummaryView } from '@/api/types';

export type Badge = 'virtual' | 'unidentified' | 'no reader' | 'no writer';

/// `idle` marks what was only seen outside the chosen window.
export type DrawnNode = FlowNodeView & { idle: boolean; badges: Badge[] };
export type DrawnEdge = FlowEdgeView & { key: string; idle: boolean };
export type DrawnGraph = { nodes: DrawnNode[]; edges: DrawnEdge[] };

export type NodeDetails = {
    node: DrawnNode;
    principals: string[];
    clientIds: string[];
    groups: string[];
    firstSeen?: string;
    lastSeen?: string;
    written: { recordsPerSec: number; bytesPerSec: number };
    read: { recordsPerSec: number; bytesPerSec: number };
    edges: DrawnEdge[];
};

/// Above this many nodes the graph is only drawn on request. Provisional until gateway #218.
export const LARGE_GRAPH = 150;

export function edgeKey(edge: FlowEdgeView): string {
    return JSON.stringify([edge.from, edge.to, edge.kind, edge.group ?? null, edge.via ?? null]);
}

/// The name to show for a node id: its label when known, else the id without its kind and virtual cluster.
export function nodeName(id: string, labels: Readonly<Record<string, string>> = {}): string {
    return labels[id] ?? id.replace(/^(topic|app|unidentified):[^:]*:/, '');
}

export function toDrawnGraph(current: FlowGraphView, summary?: FlowSummaryView, month?: FlowGraphView): DrawnGraph {
    const noReader = new Set(summary?.topicsWithoutReader);
    const noWriter = new Set(summary?.topicsWithoutWriter);
    const node = (view: FlowNodeView, idle: boolean): DrawnNode => {
        const badges: Badge[] = [];
        if (view.virtual) badges.push('virtual');
        if (view.unidentified) badges.push('unidentified');
        if (noReader.has(view.id)) badges.push('no reader');
        if (noWriter.has(view.id)) badges.push('no writer');
        return { ...view, idle, badges };
    };
    const edge = (view: FlowEdgeView, idle: boolean): DrawnEdge => ({ ...view, key: edgeKey(view), idle });

    const ids = new Set(current.nodes.map((n) => n.id));
    const keys = new Set(current.edges.map(edgeKey));
    return {
        nodes: [
            ...current.nodes.map((n) => node(n, false)),
            ...(month?.nodes ?? []).filter((n) => !ids.has(n.id)).map((n) => node(n, true)),
        ],
        edges: [
            ...current.edges.map((e) => edge(e, false)),
            ...(month?.edges ?? []).filter((e) => !keys.has(edgeKey(e))).map((e) => edge(e, true)),
        ],
    };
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

export function filterGraph(
    graph: DrawnGraph,
    { principal, prefix, inferred }: { principal?: string; prefix?: string; inferred: boolean },
): DrawnGraph {
    const applications = new Set(graph.nodes.filter((n) => principal && principalOf(n) === principal).map((n) => n.id));
    const topics = new Set(graph.nodes.filter((n) => prefix && n.kind === 'topic' && n.label.startsWith(prefix)).map((n) => n.id));

    const edges = graph.edges.filter((e) => {
        if (!inferred && e.basis === 'inferred') return false;
        const carrier = e.kind === 'writes' ? e.from : e.kind === 'reads' ? e.to : e.via;
        if (principal && !(carrier && applications.has(carrier))) return false;
        return !prefix || topics.has(e.from) || topics.has(e.to);
    });
    if (!principal && !prefix) return { nodes: graph.nodes, edges };

    const used = new Set(edges.flatMap((e) => [e.from, e.to]));
    for (const n of graph.nodes) {
        if (n.physical && used.has(n.id)) used.add(n.physical);
    }
    return { nodes: graph.nodes.filter((n) => used.has(n.id)), edges };
}

const distinct = (values: (string | undefined)[]): string[] =>
    [...new Set(values.filter((v): v is string => !!v))].sort();

const byTime = (values: (string | undefined)[]): string[] =>
    values.filter((v): v is string => !!v).sort((a, b) => Date.parse(a) - Date.parse(b));

const total = (edges: DrawnEdge[]) => ({
    recordsPerSec: edges.reduce((sum, e) => sum + e.recordsPerSec, 0),
    bytesPerSec: edges.reduce((sum, e) => sum + e.bytesPerSec, 0),
});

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
        written: total(edges.filter((e) => e.kind === 'writes')),
        read: total(edges.filter((e) => e.kind === 'reads')),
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
