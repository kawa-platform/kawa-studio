<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue';
import { ApiError } from '@/api/error';
import { useModuleState } from '@/pages/modules/queries';
import FlowScope from './components/FlowScope.vue';
import FlowSearch from './components/FlowSearch.vue';
import FlowSidePanel from './components/FlowSidePanel.vue';
import FlowSuggestions from './components/FlowSuggestions.vue';
import { around, nodesFor } from './lib/around';
import { chipOf, itemsOf, type Item } from './lib/chips';
import { downstream } from './lib/downstream';
import { LARGE_GRAPH, nodeDetails, subgraph, toDrawnGraph, type DrawnGraph } from './lib/graph';
import { useFlowGraph, useFlowSummary } from './queries';
import { useFlowView, windowLabel, type ViewMode } from './useFlowView';

/// Loaded on demand: it carries the canvas and layout libraries.
const FlowCanvas = defineAsyncComponent(() => import('./components/FlowCanvas.vue'));

const ICONS: Record<Item['kind'], string> = { topic: 'ph-stack', application: 'ph-app-window', principal: 'ph-user' };
const VIEWS: { value: ViewMode; label: string }[] = [
    { value: 'direct', label: 'Direct connections' },
    { value: 'downstream', label: 'Everything downstream' },
];

const { window: chosen, cluster, shown, view, add, remove, clear, setView } = useFlowView();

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

/// The topic chips with traffic, whose data can be followed. Sorted, so that only another set is another path.
const topics = computed(() => drawn.value.nodes
    .filter((n) => n.kind === 'topic' && shown.value.includes(n.id))
    .map((n) => n.id)
    .sort());
const walked = computed(() => (view.value === 'downstream' && topics.value.length ? downstream(drawn.value, topics.value) : null));
const path = computed(() => (walked.value ? JSON.stringify(topics.value) : ''));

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

/// The start page with traffic is a table, which brings its own search and controls row.
const tabled = computed(() => state.value === 'start' && drawn.value.nodes.length > 0);

const warnings = computed(() => (state.value === 'off' ? [] : [
    ...(graph.data.value?.warnings ?? []),
    ...(summary.error.value && !summary.data.value ? ['Some details could not be loaded.'] : []),
]));

const clusters = computed(() => [...new Set([
    ...(graph.data.value?.nodes.map((n) => n.virtualCluster) ?? []),
    ...(cluster.value ? [cluster.value] : []),
])].sort());

const switchable = computed(() => !!topics.value.length && (state.value === 'canvas' || state.value === 'large'));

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

/// Going downstream closes the panel, so that the whole path gets the width.
function chooseView(mode: ViewMode): void {
    if (mode === 'downstream') selected.value = null;
    setView(mode);
}

const viewKey = computed(() => JSON.stringify([chosen.value, cluster.value, shown.value, view.value]));
</script>

<template>
    <div>
        <div class="head">
            <h1>Data flows</h1>
            <p class="lede">
                See who writes and reads your topics, and where the data goes.
                <template v-if="tabled">Choose a topic or application to see what is around it.</template>
            </p>
        </div>

        <div v-if="!tabled" class="controls">
            <FlowSearch :items="addable" @add="add" />
            <FlowScope v-model:window="chosen" v-model:cluster="cluster" :clusters="clusters" />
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

        <div v-if="switchable" class="view">
            <div class="seg" role="group" aria-label="What to show" data-view-switch>
                <button
                    v-for="o in VIEWS"
                    :key="o.value"
                    type="button"
                    class="seg-opt"
                    :data-view="o.value"
                    :aria-pressed="view === o.value"
                    :data-state="view === o.value ? 'active' : 'inactive'"
                    @click="chooseView(o.value)"
                >{{ o.label }}</button>
            </div>
            <span v-if="walked" class="muted" data-legend>Solid: certain. Dotted: likely, the application may not pass this data on.</span>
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
        <div v-else-if="tabled" data-state="start">
            <FlowSuggestions :graph="drawn" :now="graph.data.value!.generatedAt" @add="add">
                <FlowScope v-model:window="chosen" v-model:cluster="cluster" :clusters="clusters" />
            </FlowSuggestions>
        </div>
        <div v-else-if="state === 'start'" class="empty" data-state="start">
            <h4>No traffic in the {{ period }}</h4>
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
                :path="path"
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
                </template>
            </FlowSidePanel>
        </div>
    </div>
</template>

<style scoped>
.head { margin-bottom: 18px; }
.controls { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; margin-bottom: 20px; }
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
.view { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; margin: 0 0 12px; font-size: 13px; }
.body { display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; align-items: start; }
.body.with-panel { grid-template-columns: minmax(0, 1fr) 320px; }
.side { max-height: clamp(420px, calc(100vh - 340px), 760px); }

@media (max-width: 1000px) {
    .body.with-panel { grid-template-columns: minmax(0, 1fr); }
}
</style>
