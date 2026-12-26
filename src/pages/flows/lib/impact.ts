import type { FlowImpactView, TopicFlowsView } from '@/api/types';
import { nodeName } from './graph';

const counted = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;

export function impactCounts({ readers, writers }: FlowImpactView): string {
    return `${counted(readers, 'reader')}, ${counted(writers, 'writer')}`;
}

/// What deleting the topic breaks: each downstream chain, then each reader no chain starts from.
export function brokenBy(flows: TopicFlowsView, labels: Record<string, string>): string[] {
    const chains = flows.impact.downstream;
    const chained = new Set(chains.map((chain) => chain[0]));
    const alone = [...new Set(flows.readers.map((r) => r.node.id))].filter((id) => !chained.has(id));
    return [...chains, ...alone.map((id) => [id])]
        .map((chain) => chain.map((id) => nodeName(id, labels)).join(' → '));
}
