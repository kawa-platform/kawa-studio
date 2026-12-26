<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue';
import { ApiError } from '@/api/error';
import { useModuleState } from '@/pages/modules/queries';
import FlowSearch from './components/FlowSearch.vue';
import FlowSidePanel from './components/FlowSidePanel.vue';
import FlowSuggestions from './components/FlowSuggestions.vue';
import { around, nodesFor } from './lib/around';
import { chipOf, itemsOf, type Item } from './lib/chips';
import { downstream } from './lib/downstream';
import { LARGE_GRAPH, nodeDetails, nodeName, subgraph, toDrawnGraph, type DrawnGraph } from './lib/graph';
import { useFlowGraph, useFlowSummary } from './queries';
import { useFlowView, windowLabel, WINDOWS } from './useFlowView';

/// Loaded on demand: it carries the canvas and layout libraries.
const FlowCanvas = defineAsyncComponent(() => import('./components/FlowCanvas.vue'));

const ICONS: Record<Item['kind'], string> = { topic: 'ph-stack', application: 'ph-app-window', principal: 'ph-user' };

const { window: chosen, cluster, shown, following, add, remove, clear, follow, stopFollowing } = useFlowView();

const moduleState = useModuleState('data-flows');
const on = computed(() => moduleState.value === 'on');

const query = computed(() => ({ window: chosen.value, cluster: cluster.value || undefined }));
const graph = useFlowGraph(query, on);
const summary = useFlowSummary(query, on);

const drawn = computed<DrawnGraph>(() => (graph.data.value
    ? toDrawnGraph(graph.data.value, summary.data.value)
    : { nodes: [], edges: [] }));
/// Lineage says where to follow the data, but is never drawn.
const flows = computed<DrawnGraph>(() => ({ nodes: drawn.value.nodes, edges: drawn.value.edges.filter((e) => e.kind !== 'lineage') }));

const items = computed(() => itemsOf(drawn.value.nodes));
const addable = computed(() => items.value.filter((i) => !shown.value.includes(i.id)));
const chips = computed(() => shown.value.map((id) => chipOf(id, items.value)));
const labels = computed(() => Object.fromEntries(drawn.value.nodes.map((n) => [n.id, n.label])));
const period = computed(() => windowLabel(chosen.value).toLowerCase());

const followed = computed(() => (shown.value.length ? following.value : ''));
const walked = computed(() => (followed.value ? downstream(drawn.value, followed.value) : null));

const visible = computed<DrawnGraph>(() => {
    const near = around(drawn.value, shown.value);
    const onward = walked.value?.graph;
    if (!onward) return near;
    return subgraph(
        drawn.value,
        new Set([...near.nodes, ...onward.nodes].map((n) => n.id)),
        new Set([...near.edges, ...onward.edges].map((e) => e.key)),
    );
});

const marked = computed(() => new Set(shown.value.flatMap((id) => nodesFor(drawn.value.nodes, id))));
const faded = computed(() => {
    const onward = walked.value?.graph;
    if (!onward) return new Set<string>();
    const kept = new Set([...onward.nodes.map((n) => n.id), ...onward.edges.map((e) => e.key)]);
    const all = [...visible.value.nodes.map((n) => n.id), ...visible.value.edges.map((e) => e.key)];
    return new Set(all.filter((id) => !kept.has(id)));
});
const likely = computed(() => walked.value?.likely ?? new Set<string>());

/// Holds until the page is left.
const drawAll = ref(false);

/// A failed refresh keeps what is drawn; only a 404, the module being off, takes it away.
const state = computed(() => {
    const error = graph.error.value;
    if (moduleState.value === 'off' || (error instanceof ApiError && error.code === '404')) return 'off';
    if (!graph.data.value) return error ? 'error' : 'loading';
    if (!shown.value.length) return 'start';
    if (!visible.value.nodes.length) return 'missing';
    if (visible.value.nodes.length > LARGE_GRAPH && !drawAll.value) return 'large';
    return 'canvas';
});

const warnings = computed(() => (state.value === 'off' ? [] : [
    ...(graph.data.value?.warnings ?? []),
    ...(summary.error.value && !summary.data.value ? ['Some details could not be loaded.'] : []),
]));

const clusters = computed(() => [...new Set([
    ...(graph.data.value?.nodes.map((n) => n.virtualCluster) ?? []),
    ...(cluster.value ? [cluster.value] : []),
])].sort());

const selected = ref<string | null>(null);
const details = computed(() => (selected.value && (state.value === 'canvas' || state.value === 'large')
    ? nodeDetails(flows.value, selected.value)
    : null));

// The panel closes when its node leaves the graph, or stops being drawn. While data loads, nothing has left.
let drawnBefore = new Set<string>();
watch(visible, (next) => {
    if (!graph.data.value) return;
    const now = new Set(next.nodes.map((n) => n.id));
    const id = selected.value;
    if (id && (!drawn.value.nodes.some((n) => n.id === id) || (drawnBefore.has(id) && !now.has(id)))) selected.value = null;
    drawnBefore = now;
}, { immediate: true });

/// The panel closes, so that the whole path gets the width.
function followData(id: string): void {
    selected.value = null;
    follow(id);
}

const viewKey = computed(() => JSON.stringify([chosen.value, cluster.value, shown.value, following.value]));
</script>

<template>
    <div>
        <h1>Data flows</h1>
        <p class="lede">See who writes and reads your topics, and where the data goes.</p>

        <div class="controls">
            <FlowSearch class="search" :items="addable" @add="add" />
            <select v-model="chosen" class="input" aria-label="Time window">
                <option v-for="w in WINDOWS" :key="w.value" :value="w.value">{{ w.label }}</option>
            </select>
            <select v-if="clusters.length > 1 || cluster" v-model="cluster" class="input" aria-label="Virtual cluster">
                <option value="">All virtual clusters</option>
                <option v-for="name in clusters" :key="name" :value="name">{{ name }}</option>
            </select>
        </div>

        <div v-if="chips.length" class="chips">
            <ul>
                <li v-for="chip in chips" :key="chip.id" class="chip" data-chip>
                    <i class="ph-duotone" :class="ICONS[chip.kind]" aria-hidden="true" />
                    <span class="muted">{{ chip.kind }}</span>
                    <span class="chip-name">{{ chip.name }}</span>
                    <span v-if="chip.missing && graph.data.value" class="muted">no traffic in the {{ period }}</span>
                    <button type="button" class="chip-remove" :aria-label="`Remove ${chip.name}`" @click="remove(chip.id)">
                        <i class="ph-duotone ph-x" aria-hidden="true" />
                    </button>
                </li>
            </ul>
            <button type="button" class="btn btn-ghost" data-clear @click="clear()">Clear all</button>
        </div>

        <p v-for="(warning, i) in warnings" :key="i" class="warning" data-warning>
            <i class="ph-duotone ph-warning" />{{ warning }}
        </p>

        <div v-if="followed && state !== 'off'" class="following" data-following>
            <strong>Following the data from {{ nodeName(followed, labels) }}</strong>
            <button type="button" class="btn btn-secondary" data-stop @click="stopFollowing()">Stop following</button>
            <span class="muted" data-legend>Solid: certain. Dotted: likely, the application may not pass this data on.</span>
        </div>

        <div v-if="state === 'off'" class="empty" data-state="off">
            <i class="ph-duotone ph-power" />
            <h4>Data flows is off</h4>
            <p class="muted">Nothing is recorded or shown until the module is enabled.</p>
        </div>
        <div v-else-if="state === 'loading'" class="empty" data-state="loading" role="status">
            <p class="muted">Loading flows…</p>
        </div>
        <div v-else-if="state === 'error'" class="empty" data-state="error" role="alert">
            <i class="ph-duotone ph-warning-circle" />
            <h4>The flows could not be loaded</h4>
            <p class="muted">{{ graph.error.value?.message }}</p>
        </div>
        <div v-else-if="state === 'start'" class="empty" data-state="start">
            <h4 v-if="!drawn.nodes.length">No traffic in the {{ period }}</h4>
            <template v-else>
                <h4>Add a topic, application or principal to see what is around it</h4>
                <FlowSuggestions :summary="summary.data.value" :graph="drawn" @add="add" />
            </template>
        </div>
        <div v-else-if="state === 'missing'" class="empty" data-state="missing">
            <i class="ph-duotone ph-flow-arrow" />
            <h4>None of these had traffic in the {{ period }}</h4>
        </div>
        <div v-else class="body" :class="{ 'with-panel': details }">
            <div v-if="state === 'large'" class="empty" data-state="large">
                <i class="ph-duotone ph-flow-arrow" />
                <h4>{{ visible.nodes.length }} items to draw</h4>
                <button type="button" class="btn btn-secondary" data-draw @click="drawAll = true">Draw all {{ visible.nodes.length }} items</button>
            </div>
            <FlowCanvas
                v-else
                :graph="visible"
                :selected="selected"
                :view-key="viewKey"
                :path="followed"
                :marked="marked"
                :faded="faded"
                :likely="likely"
                @select="selected = $event"
            />
            <FlowSidePanel
                v-if="details"
                class="side"
                :details="details"
                :labels="labels"
                @close="selected = null"
                @select="selected = $event"
            >
                <template #actions>
                    <button v-if="!shown.includes(details.node.id)" type="button" class="btn btn-secondary" data-add @click="add(details.node.id)">
                        Add to canvas
                    </button>
                    <button
                        v-if="details.node.kind === 'topic' && details.node.id !== following"
                        type="button"
                        class="btn btn-secondary"
                        data-follow
                        @click="followData(details.node.id)"
                    >Follow the data</button>
                </template>
            </FlowSidePanel>
        </div>
    </div>
</template>

<style scoped>
.controls { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin: 14px 0 10px; }
.search { flex: 1 1 280px; }
.controls select { width: auto; }
.chips { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 0 0 12px; }
.chips ul { display: flex; flex-wrap: wrap; gap: 8px; min-width: 0; margin: 0; padding: 0; list-style: none; }
.chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    padding: 3px 4px 3px 10px;
    font-size: 13px;
    background: var(--color-surface);
    border: 1px solid var(--chrome-line);
    border-radius: 999px;
}
.chip-name { font-weight: 600; overflow-wrap: anywhere; }
.chip-remove {
    display: inline-flex;
    padding: 4px;
    color: var(--muted);
    background: none;
    border: 0;
    border-radius: 999px;
    cursor: pointer;
}
.chip-remove:hover { background: var(--row-hover); color: var(--color-text); }
.chip-remove:focus-visible { outline: 2px solid var(--color-accent); }
.warning { display: flex; align-items: center; gap: 8px; margin: 0 0 8px; font-size: 13px; color: color-mix(in srgb, var(--warning) 75%, var(--color-text)); }
.following { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; margin: 0 0 12px; font-size: 13px; overflow-wrap: anywhere; }
.following .muted { flex-basis: 100%; }
.body { display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; align-items: start; }
.body.with-panel { grid-template-columns: minmax(0, 1fr) 320px; }
.side { max-height: clamp(420px, calc(100vh - 340px), 760px); }

@media (max-width: 1000px) {
    .body.with-panel { grid-template-columns: minmax(0, 1fr); }
}
</style>
