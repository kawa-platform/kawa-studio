<script setup lang="ts">
import { nodeName, type DrawnEdge, type NodeDetails } from '../lib/graph';
import { formatRate } from '../lib/rates';
import { formatSeen } from '../lib/time';

const props = defineProps<{ details: NodeDetails; labels?: Record<string, string> }>();
const emit = defineEmits<{ close: []; select: [id: string] }>();

const other = (edge: DrawnEdge): string => (edge.from === props.details.node.id ? edge.to : edge.from);

const relation = (edge: DrawnEdge): string => {
    const outgoing = edge.from === props.details.node.id;
    if (edge.kind === 'writes') return outgoing ? 'writes to' : 'written by';
    if (edge.kind === 'reads') return outgoing ? 'read by' : 'reads from';
    const basis = edge.basis === 'transaction' ? 'EOS' : 'inferred';
    return `${outgoing ? 'feeds' : 'fed by'} (${basis})`;
};

const rates = (rate: { recordsPerSec: number; bytesPerSec: number }): string =>
    `${formatRate(rate.recordsPerSec, 'records')} · ${formatRate(rate.bytesPerSec, 'bytes')}`;
</script>

<template>
    <aside class="panel" data-node-panel :aria-label="`Details of ${details.node.label}`">
        <header>
            <h2>{{ details.node.label }}</h2>
            <button type="button" class="btn btn-ghost btn-icon" aria-label="Close" @click="emit('close')">
                <i class="ph-duotone ph-x" />
            </button>
        </header>

        <dl>
            <template v-for="list in [
                { title: 'Principals', values: details.principals },
                { title: 'Client ids', values: details.clientIds },
                { title: 'Groups', values: details.groups },
            ]" :key="list.title">
                <dt>{{ list.title }}</dt>
                <dd>
                    <ul v-if="list.values.length"><li v-for="value in list.values" :key="value" class="mono">{{ value }}</li></ul>
                    <span v-else class="muted">none</span>
                </dd>
            </template>
            <dt>First seen</dt>
            <dd><time :datetime="details.firstSeen" :title="details.firstSeen">{{ formatSeen(details.firstSeen) }}</time></dd>
            <dt>Last seen</dt>
            <dd><time :datetime="details.lastSeen" :title="details.lastSeen">{{ formatSeen(details.lastSeen) }}</time></dd>
            <dt>Written</dt>
            <dd>{{ rates(details.written) }}</dd>
            <dt>Read</dt>
            <dd>{{ rates(details.read) }}</dd>
        </dl>

        <h3>Flows</h3>
        <ul class="edges">
            <li v-for="edge in details.edges" :key="edge.key" data-edge>
                <div>
                    <span class="muted">{{ relation(edge) }}</span>
                    <button type="button" class="other" @click="emit('select', other(edge))">{{ nodeName(other(edge), labels) }}</button>
                </div>
                <div v-if="edge.kind !== 'lineage'">{{ rates(edge) }}</div>
                <div v-if="edge.group">group <span class="mono">{{ edge.group }}</span></div>
                <div class="muted">
                    first <time :datetime="edge.firstSeen" :title="edge.firstSeen">{{ formatSeen(edge.firstSeen) }}</time>,
                    last <time :datetime="edge.lastSeen" :title="edge.lastSeen">{{ formatSeen(edge.lastSeen) }}</time>
                </div>
            </li>
        </ul>
    </aside>
</template>

<style scoped>
.panel {
    padding: 16px 18px;
    overflow: auto;
    font-size: 13px;
    background: var(--color-surface);
    border: 1px solid var(--panel-line);
    border-radius: var(--radius-lg);
}
header { display: flex; align-items: center; gap: 8px; }
h2 { font-size: 16px; margin: 0 auto 0 0; overflow-wrap: anywhere; }
h3 { font-size: 13px; margin: 16px 0 8px; }
dl { display: grid; grid-template-columns: 90px 1fr; gap: 6px 10px; margin: 12px 0 0; }
dt { color: var(--faint); }
dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
ul { list-style: none; margin: 0; padding: 0; }
.edges li { padding: 8px 0; border-top: 1px solid var(--chrome-line); overflow-wrap: anywhere; }
.other { margin-left: 6px; padding: 0; border: 0; background: none; font: inherit; font-weight: 600; color: var(--color-accent-700); cursor: pointer; }
.other:hover { text-decoration: underline; }
</style>
