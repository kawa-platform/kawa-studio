<script setup lang="ts">
import { computed, defineAsyncComponent, ref, useId } from 'vue';
import { ApiError } from '@/api/error';
import AppSwitch from '@/components/AppSwitch.vue';
import { useModuleState } from '@/pages/modules/queries';
import FlowsNav from './components/FlowsNav.vue';
import { LARGE_GRAPH, toDrawnGraph, topicId } from './lib/graph';
import { lineageFrom } from './lib/lineage';
import { useFlowGraph } from './queries';
import { useFlowView, WINDOWS } from './useFlowView';

/// Loaded on demand: it carries the canvas and layout libraries.
const FlowCanvas = defineAsyncComponent(() => import('./components/FlowCanvas.vue'));

const { window: chosen, inferred, topic } = useFlowView();

const moduleState = useModuleState('data-flows');
const graph = useFlowGraph(computed(() => ({ window: chosen.value })), computed(() => moduleState.value === 'on'));

const drawn = computed(() => (graph.data.value ? toDrawnGraph(graph.data.value) : { nodes: [], edges: [] }));
const lineage = computed(() => lineageFrom(drawn.value, topic.value, { inferred: inferred.value }));
const labels = computed(() => Object.fromEntries(drawn.value.nodes.map((n) => [n.id, n.label])));
const topics = computed(() => [...new Set(drawn.value.nodes.filter((n) => n.kind === 'topic').map((n) => n.label))].sort());

/// Holds until the page is left.
const drawAll = ref(false);

const state = computed(() => {
    const error = graph.error.value;
    if (moduleState.value === 'off' || (error instanceof ApiError && error.code === '404')) return 'off';
    if (!graph.data.value) return error ? 'error' : 'loading';
    if (!topic.value) return 'choose';
    if (!lineage.value.edges.length) return 'empty';
    if (lineage.value.nodes.length > LARGE_GRAPH && !drawAll.value) return 'large';
    return 'canvas';
});

const warnings = computed(() => (state.value === 'off' ? [] : graph.data.value?.warnings ?? []));

const start = (event: Event): void => {
    topic.value = (event.target as HTMLInputElement).value.trim();
};

const select = (id: string | null): void => {
    const node = drawn.value.nodes.find((n) => n.id === id && n.kind === 'topic');
    if (node) topic.value = node.label;
};

const listId = useId();
const viewKey = computed(() => JSON.stringify([chosen.value, topic.value, inferred.value]));
</script>

<template>
    <div>
        <h1>Lineage</h1>
        <p class="lede">Where the data of a topic ends up.</p>
        <FlowsNav current="lineage" />

        <div class="controls">
            <label>Topic
                <input class="input" aria-label="Topic" :list="listId" :value="topic" @change="start">
            </label>
            <datalist :id="listId">
                <option v-for="name in topics" :key="name" :value="name" />
            </datalist>
            <label>Window
                <select v-model="chosen" class="input" aria-label="Window">
                    <option v-for="w in WINDOWS" :key="w" :value="w">{{ w }}</option>
                </select>
            </label>
            <span class="toggle"><AppSwitch v-model="inferred" aria-label="Show inferred" />Show inferred</span>
        </div>

        <p v-for="(warning, i) in warnings" :key="i" class="warning" data-warning>
            <i class="ph-duotone ph-warning" />{{ warning }}
        </p>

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
        <div v-else-if="state === 'choose'" class="empty" data-state="choose">
            <i class="ph-duotone ph-flow-arrow" />
            <h4>Choose a starting topic</h4>
            <p class="muted">Its lineage is followed downstream.</p>
        </div>
        <div v-else-if="state === 'empty'" class="empty" data-state="empty">
            <i class="ph-duotone ph-flow-arrow" />
            <h4>No lineage from {{ topic }} in the last {{ chosen }}</h4>
        </div>
        <div v-else-if="state === 'large'" class="empty" data-state="large">
            <i class="ph-duotone ph-flow-arrow" />
            <h4>{{ lineage.nodes.length }} topics are too many to draw unasked</h4>
            <button type="button" class="btn btn-secondary" data-draw @click="drawAll = true">Draw anyway</button>
        </div>
        <FlowCanvas
            v-else
            :graph="lineage"
            unit="bytes"
            :selected="topicId(drawn.nodes, topic) ?? null"
            :view-key="viewKey"
            :labels="labels"
            show-via
            @select="select"
        />
    </div>
</template>

<style scoped src="./flows.css"></style>
