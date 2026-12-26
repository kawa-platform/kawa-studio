<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue';
import { ApiError } from '@/api/error';
import type { FlowWindow } from '@/api/types';
import AppSwitch from '@/components/AppSwitch.vue';
import { useModuleState } from '@/pages/modules/queries';
import FlowsNav from './components/FlowsNav.vue';
import FlowLists from './components/FlowLists.vue';
import FlowSidePanel from './components/FlowSidePanel.vue';
import { filterGraph, LARGE_GRAPH, nodeDetails, nodeName, toDrawnGraph, type DrawnGraph } from './lib/graph';
import { neighbourhood } from './lib/neighbourhood';
import { useFlowGraph, useFlowSummary } from './queries';
import { useFlowView, WINDOWS } from './useFlowView';

/// Loaded on demand: it carries the canvas and layout libraries.
const FlowCanvas = defineAsyncComponent(() => import('./components/FlowCanvas.vue'));

const { window: chosen, unit, inferred, idle, principal, prefix, cluster, view, focus, hops, open, leave } = useFlowView();

const moduleState = useModuleState('data-flows');
const on = computed(() => moduleState.value === 'on');
const monthOn = computed(() => on.value && idle.value && chosen.value !== '30d');
const clusterFilter = computed(() => cluster.value || undefined);

const query = computed(() => ({ window: chosen.value, cluster: clusterFilter.value }));
const graph = useFlowGraph(query, on);
const month = useFlowGraph(computed(() => ({ window: '30d' as FlowWindow, cluster: clusterFilter.value })), monthOn);
const summary = useFlowSummary(query, on);

const drawn = computed<DrawnGraph>(() => (graph.data.value
    ? toDrawnGraph(graph.data.value, summary.data.value, monthOn.value ? month.data.value : undefined)
    : { nodes: [], edges: [] }));
const filtered = computed(() => filterGraph(drawn.value, {
    principal: principal.value || undefined,
    prefix: prefix.value || undefined,
    inferred: inferred.value,
}));

/// Lists when asked for, or unasked when the window's graph is too large to draw. A focus goes before either.
const lists = computed(() => !focus.value && (view.value === 'lists'
    || (view.value === '' && (graph.data.value?.nodes.length ?? 0) > LARGE_GRAPH)));

/// The focused node's surroundings, from the whole graph: the filters do not apply to them.
const near = computed(() => (focus.value ? neighbourhood(drawn.value, focus.value, hops.value) : null));
const shown = computed(() => near.value?.graph ?? filtered.value);

/// Holds until the page is left.
const drawAll = ref(false);

/// A failed refresh keeps what is drawn; only a 404, the module being off, takes it away.
const state = computed(() => {
    const error = graph.error.value;
    if (moduleState.value === 'off' || (error instanceof ApiError && error.code === '404')) return 'off';
    if (!graph.data.value) return error ? 'error' : 'loading';
    if (!drawn.value.nodes.length) return 'empty';
    if (lists.value) return 'lists';
    if (!shown.value.nodes.length) {
        if (!focus.value) return 'empty';
        // The focused node may be an idle one that is still on its way.
        return monthOn.value && !month.data.value && !month.error.value ? 'loading' : 'missing';
    }
    if (shown.value.nodes.length > LARGE_GRAPH && !drawAll.value) return 'large';
    return 'canvas';
});

const focused = computed(() => !!focus.value && ['missing', 'large', 'canvas'].includes(state.value));

const warnings = computed(() => (state.value === 'off' ? [] : [
    ...(graph.data.value?.warnings ?? []),
    ...(summary.error.value && !summary.data.value
        ? [lists.value ? 'The lists could not be loaded.' : 'Badges could not be loaded.']
        : []),
    ...(monthOn.value && month.error.value && !month.data.value ? ['Idle flows could not be loaded.'] : []),
]));

const clusters = computed(() => [...new Set([
    ...(graph.data.value?.nodes.map((n) => n.virtualCluster) ?? []),
    ...(cluster.value ? [cluster.value] : []),
])].sort());

const selected = ref<string | null>(null);
const details = computed(() => (selected.value && state.value !== 'off' && !lists.value
    ? nodeDetails(shown.value, selected.value)
    : null));
const labels = computed(() => Object.fromEntries(drawn.value.nodes.map((n) => [n.id, n.label])));

// A node that left the graph must not come back selected. While data loads, nothing has left.
watch(shown, (next) => {
    if (graph.data.value && !next.nodes.some((n) => n.id === selected.value)) selected.value = null;
});
watch([focus, lists], () => { selected.value = null; });

const viewKey = computed(() => JSON.stringify(
    [chosen.value, principal.value, prefix.value, inferred.value, idle.value, cluster.value, focus.value, hops.value],
));
</script>

<template>
    <div>
        <h1>Data flows</h1>
        <p class="lede">Which applications write to and read from which topics.</p>
        <FlowsNav :current="lists ? 'lists' : 'topology'" />

        <div class="controls">
            <label>Window
                <select v-model="chosen" class="input" aria-label="Window">
                    <option v-for="w in WINDOWS" :key="w" :value="w">{{ w }}</option>
                </select>
            </label>
            <label>Unit
                <select v-model="unit" class="input" aria-label="Unit">
                    <option value="records">records</option>
                    <option value="bytes">bytes</option>
                </select>
            </label>
            <label v-if="!lists && !focus">Principal
                <input v-model="principal" class="input" aria-label="Principal">
            </label>
            <label v-if="!lists && !focus">Topic prefix
                <input v-model="prefix" class="input" aria-label="Topic prefix">
            </label>
            <label v-if="clusters.length > 1 || cluster">Virtual cluster
                <select v-model="cluster" class="input" aria-label="Virtual cluster">
                    <option value="">All</option>
                    <option v-for="name in clusters" :key="name" :value="name">{{ name }}</option>
                </select>
            </label>
            <span v-if="!lists && !focus" class="toggle"><AppSwitch v-model="inferred" aria-label="Show inferred" />Show inferred</span>
            <span v-if="!lists" class="toggle"><AppSwitch v-model="idle" aria-label="Show idle" :disabled="chosen === '30d'" />Show idle</span>
        </div>

        <p v-if="idle && !lists" class="muted note" data-idle-note>Flows older than 30 days are not shown.</p>
        <p v-for="(warning, i) in warnings" :key="i" class="warning" data-warning>
            <i class="ph-duotone ph-warning" />{{ warning }}
        </p>

        <div v-if="focused" class="focus">
            <strong data-focus>{{ nodeName(focus, labels) }}</strong>
            <button type="button" class="btn btn-secondary" data-expand :disabled="!near?.more" @click="hops++">Expand</button>
            <button type="button" class="btn btn-secondary" data-unfocus @click="leave()">Show everything</button>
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
        <div v-else-if="state === 'empty'" class="empty" data-state="empty">
            <i class="ph-duotone ph-flow-arrow" />
            <h4 v-if="drawn.nodes.length">No flow matches the filters in the last {{ chosen }}</h4>
            <h4 v-else>No flows in the last {{ chosen }}</h4>
        </div>
        <div v-else-if="state === 'missing'" class="empty" data-state="missing">
            <i class="ph-duotone ph-flow-arrow" />
            <h4>{{ nodeName(focus) }} has no flows in the last {{ chosen }}</h4>
        </div>
        <div v-else-if="state === 'lists'" data-view="lists">
            <FlowLists :summary="summary.data.value" :graph="drawn" :unit="unit" @open="open" />
        </div>
        <div v-else class="body" :class="{ 'with-panel': details }">
            <div v-if="state === 'large'" class="empty" data-state="large">
                <i class="ph-duotone ph-flow-arrow" />
                <h4>{{ shown.nodes.length }} nodes are too many to draw unasked</h4>
                <p v-if="!focus" class="muted">Narrow the view with the filters, or draw it all.</p>
                <button type="button" class="btn btn-secondary" data-draw @click="drawAll = true">Draw anyway</button>
            </div>
            <FlowCanvas
                v-else
                :graph="shown"
                :unit="unit"
                :selected="selected"
                :view-key="viewKey"
                @select="selected = $event"
            />
            <FlowSidePanel
                v-if="details"
                class="side"
                :details="details"
                :labels="labels"
                @close="selected = null"
                @select="selected = $event"
            />
        </div>
    </div>
</template>

<style scoped src="./flows.css"></style>

<style scoped>
.note { margin: 0 0 10px; font-size: 13px; }
.focus { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 12px; }
.focus strong { margin-right: auto; overflow-wrap: anywhere; }
.body { display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; align-items: start; }
.body.with-panel { grid-template-columns: minmax(0, 1fr) 320px; }
.side { max-height: clamp(420px, calc(100vh - 340px), 760px); }

@media (max-width: 1000px) {
    .body.with-panel { grid-template-columns: minmax(0, 1fr); }
}
</style>
