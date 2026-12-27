import { nodeName, principalOf, type DrawnNode } from './graph';

/// What can be put on the canvas. A principal stands for all of its applications.
export type Item = { id: string; kind: 'topic' | 'application' | 'principal'; name: string; principal?: string };

export const PRINCIPAL = 'principal:';

const KINDS: Item['kind'][] = ['topic', 'application', 'principal'];

export function itemsOf(nodes: readonly DrawnNode[]): Item[] {
    const items: Item[] = nodes.map((n) => (n.kind === 'topic'
        ? { id: n.id, kind: 'topic', name: n.label }
        : { id: n.id, kind: 'application', name: n.label, principal: principalOf(n) }));
    const principals = new Set(items.flatMap((i) => (i.principal ? [i.principal] : [])));
    return [...items, ...[...principals].map((p): Item => ({ id: PRINCIPAL + p, kind: 'principal', name: p }))];
}

/// Whether the name or principal contains the needle, which is lower case.
export function mentions(item: { name: string; principal?: string }, needle: string): boolean {
    return [item.name, item.principal].some((text) => text?.toLowerCase().includes(needle));
}

/// Items whose name or principal contains the query; names starting with it come first.
export function searchItems(items: readonly Item[], query: string): Item[] {
    const needle = query.trim().toLowerCase();
    if (!needle) return [];
    const rank = (item: Item): number => (item.name.toLowerCase().startsWith(needle) ? 0 : 1);
    return items
        .filter((i) => mentions(i, needle))
        .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name) || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
}

/// The item behind a chip. One without traffic in the window is read from its id.
export function chipOf(id: string, items: readonly Item[]): Item & { missing: boolean } {
    const item = items.find((i) => i.id === id);
    if (item) return { ...item, missing: false };
    if (id.startsWith(PRINCIPAL)) return { id, kind: 'principal', name: id.slice(PRINCIPAL.length), missing: true };
    return { id, kind: id.startsWith('topic:') ? 'topic' : 'application', name: nodeName(id), missing: true };
}
