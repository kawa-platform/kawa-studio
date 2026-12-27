<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue';
import { ApiError } from '@/api/error';
import type { FlowNodeEdgeView, FlowWindow } from '@/api/types';
import { LARGE_GRAPH, NO_GROUP, nodeDetails, nodeName, toDrawnGraph, topicId } from '../lib/graph';
import { brokenBy, impactCounts } from '../lib/impact';
import { neighbourhood } from '../lib/neighbourhood';
import { formatAgo } from '../lib/time';
import { useFlowGraph, useTopicFlows } from '../queries';
import { WINDOWS } from '../useFlowView';
import FlowSidePanel from './FlowSidePanel.vue';

/// Loaded on demand: it carries the canvas and layout libraries.
const FlowCanvas = defineAsyncComponent(() => import('./FlowCanvas.vue'));

const SHOWN_BREAKS = 10;

const props = defineProps<{ topic: string }>();

const chosen = ref<FlowWindow>('1h');
const flows = useTopicFlows(() => props.topic, chosen, true);
const graph = useFlowGraph(computed(() => ({ window: chosen.value })), true);

const state = computed(() => {
    const error = flows.error.value;
    if (error instanceof ApiError && error.code === '404') return 'off';
    const data = flows.data.value;
    if (!data) return error ? 'error' : 'loading';
    return data.readers.length || data.writers.length ? 'content' : 'empty';
});

const warnings = computed(() => (state.value === 'off' ? [] : [
    ...(flows.data.value?.warnings ?? []),
    ...(graph.error.value && !graph.data.value ? ['The graph could not be loaded.'] : []),
]));

const drawn = computed(() => (graph.data.value ? toDrawnGraph(graph.data.value) : null));
const labels = computed(() => Object.fromEntries((drawn.value?.nodes ?? []).map((n) => [n.id, n.label])));

const hops = ref(1);
const near = computed(() => (drawn.value
    ? neighbourhood(drawn.value, topicId(drawn.value.nodes, props.topic) ?? '', hops.value)
    : null));

const breaks = computed(() => (flows.data.value ? brokenBy(flows.data.value, labels.value) : []));
const showAll = ref(false);
const drawAll = ref(false);

const selected = ref<string | null>(null);
const details = computed(() => (selected.value && near.value ? nodeDetails(near.value.graph, selected.value) : null));

watch(() => [props.topic, chosen.value], () => { hops.value = 1; });
watch(() => props.topic, () => {
    showAll.value = false;
    drawAll.value = false;
    selected.value = null;
});
// A node that left the graph must not come back selected. While data loads, nothing has left.
watch(near, (next) => {
    if (next && !next.graph.nodes.some((n) => n.id === selected.value)) selected.value = null;
});

const viewKey = computed(() => JSON.stringify([props.topic, chosen.value, hops.value]));

const tables = computed(() => [
    { role: 'writer', title: 'Writers', rows: flows.data.value?.writers ?? [] },
    { role: 'reader', title: 'Readers', rows: flows.data.value?.readers ?? [] },
] as const);

/// The topic a row's flow goes through, when that is not this one: a virtual topic on it.
const via = ({ edge }: FlowNodeEdgeView): string | null => {
    const name = nodeName(edge.kind === 'writes' ? edge.to : edge.from, labels.value);
    return name === props.topic ? null : name;
};
</script>

<template>
    <div class="flows">
        <label class="window">Window
            <select v-model="chosen" class="input" aria-label="Window">
                <option v-for="w in WINDOWS" :key="w.value" :value="w.value">{{ w.label }}</option>
            </select>
        </label>

        <p v-for="(warning, i) in warnings" :key="i" class="warning" data-warning>
            <i class="ph-duotone ph-warning" />{{ warning }}
        </p>

        <p v-if="state === 'off'" class="muted" data-state="off">
            Data flows is off. Nothing is recorded or shown until the module is enabled.
        </p>
        <p v-else-if="state === 'loading'" class="muted" data-state="loading" role="status">Loading flows…</p>
        <p v-else-if="state === 'error'" class="failed" data-state="error" role="alert">{{ flows.error.value?.message }}</p>
        <p v-else-if="state === 'empty'" class="muted" data-state="empty">
            No flows for {{ topic }} in the last {{ chosen }}.
        </p>
        <template v-else-if="flows.data.value">
            <section>
                <p class="counts" data-impact>{{ impactCounts(flows.data.value.impact) }}</p>
                <p v-if="!flows.data.value.readers.length" class="muted">No known reader, so nothing is known to break.</p>
                <template v-else>
                    <p class="muted">Deleting this topic breaks:</p>
                    <ul>
                        <li v-for="(line, i) in showAll ? breaks : breaks.slice(0, SHOWN_BREAKS)" :key="i" class="mono" data-breaks>
                            {{ line }}
                        </li>
                    </ul>
                    <button
                        v-if="breaks.length > SHOWN_BREAKS && !showAll"
                        type="button"
                        class="btn btn-ghost"
                        data-all
                        @click="showAll = true"
                    >Show all {{ breaks.length }}</button>
                </template>
            </section>

            <section v-if="near?.graph.nodes.length" class="graph">
                <button type="button" class="btn btn-secondary" data-expand :disabled="!near.more" @click="hops++">Show one step further</button>
                <div v-if="near.graph.nodes.length > LARGE_GRAPH && !drawAll" class="empty" data-state="large">
                    <h4>{{ near.graph.nodes.length }} nodes are too many to draw unasked</h4>
                    <button type="button" class="btn btn-secondary" data-draw @click="drawAll = true">Draw all {{ near.graph.nodes.length }} items</button>
                </div>
                <FlowCanvas
                    v-else
                    class="low"
                    :graph="near.graph"
                    :selected="selected"
                    :view-key="viewKey"
                    @select="selected = $event"
                />
                <FlowSidePanel
                    v-if="details"
                    :details="details"
                    :labels="labels"
                    @close="selected = null"
                    @select="selected = $event"
                />
            </section>

            <section v-for="table in tables" :key="table.role">
                <h6>{{ table.title }}</h6>
                <p v-if="!table.rows.length" class="muted">none</p>
                <table v-else class="table">
                    <tbody>
                        <tr
                            v-for="(row, i) in table.rows"
                            :key="i"
                            :data-writer="table.role === 'writer' ? '' : undefined"
                            :data-reader="table.role === 'reader' ? '' : undefined"
                        >
                            <td class="application">
                                {{ row.node.label }}
                                <span v-if="via(row)" class="muted">via {{ via(row) }}</span>
                            </td>
                            <td v-if="table.role === 'reader'" class="mono">{{ row.edge.group ? `group: ${row.edge.group}` : NO_GROUP }}</td>
                            <td class="activity">
                                <time v-if="row.edge.lastSeen" data-active :datetime="row.edge.lastSeen" :title="row.edge.lastSeen">
                                    active {{ formatAgo(row.edge.lastSeen, flows.data.value.generatedAt) }}
                                </time>
                                <template v-else>—</template>
                            </td>
                        </tr>
                    </tbody>
                </table>
            </section>
        </template>
    </div>
</template>

<style scoped>
.flows { display: flex; flex-direction: column; gap: 18px; font-size: 13px; }
.flows p { margin: 0; }
.window { display: flex; align-items: center; gap: 8px; color: var(--muted); }
.window select { width: auto; }
.warning { display: flex; align-items: center; gap: 8px; color: color-mix(in srgb, var(--warning) 75%, var(--color-text)); }
.failed { color: var(--error); }
.counts { font-size: 16px; font-weight: 600; }
ul { list-style: none; margin: 6px 0 0; padding: 0; }
li { padding: 2px 0; overflow-wrap: anywhere; }
h6 { margin: 0 0 6px; color: var(--brand-text); }
.graph { display: flex; flex-direction: column; gap: 10px; }
.graph > button { align-self: flex-end; }
/* Lower than on the flows page, so that the impact above stays near. */
.graph > .low { height: 340px; }
.application { padding-left: 0; overflow-wrap: anywhere; }
.activity { white-space: nowrap; text-align: right; }
</style>
