import { principalOf, type DrawnNode } from './graph';

/// Nodes whose label or principal contains the query; labels starting with it come first.
export function searchNodes(nodes: DrawnNode[], query: string): DrawnNode[] {
    const needle = query.trim().toLowerCase();
    if (!needle) return [];
    const rank = (node: DrawnNode): number => (node.label.toLowerCase().startsWith(needle) ? 0 : 1);
    return nodes
        .filter((n) => n.label.toLowerCase().includes(needle) || principalOf(n).toLowerCase().includes(needle))
        .sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label));
}
