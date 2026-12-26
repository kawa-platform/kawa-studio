<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useId, watch } from 'vue';
import { EdgeLabelRenderer, Handle, Position, useVueFlow, VueFlow, type Edge, type Node } from '@vue-flow/core';
import '@vue-flow/core/dist/style.css';
// elkjs is dual licensed; kawa-studio uses it under its GPL-3.0-or-later option.
import ELK, { type ElkNode } from 'elkjs/lib/elk-api.js';
import elkWorkerUrl from 'elkjs/lib/elk-worker.min.js?url';
import { nodeName, shapeKey, type DrawnEdge, type DrawnGraph } from '../lib/graph';
import { edgeLook, formatRate, type EdgeLook } from '../lib/rates';
import { formatSeen } from '../lib/time';

/// `viewKey` changes when the user changes what is shown; a new layout that follows is fitted to the view.
/// `labels` names ids that are not in the graph. `marked` nodes stand out, `faded` node ids and edge keys
/// step back, and `likely` edges are dotted. A new `path` is shown whole, however small that makes it.
const props = defineProps<{
    graph: DrawnGraph;
    selected: string | null;
    viewKey?: string;
    path?: string;
    labels?: Record<string, string>;
    marked?: ReadonlySet<string>;
    faded?: ReadonlySet<string>;
    likely?: ReadonlySet<string>;
}>();
const emit = defineEmits<{ select: [id: string | null] }>();

const NODE = { width: 160, height: 58 };
/// The automatic fit stops here, so that names stay readable.
const READABLE_ZOOM = 0.7;
const FIT_PADDING = 0.05;
const LABEL_MAX_WIDTH = 100;
/// How long after a change by the user a new layout still counts as caused by it; shorter than a refresh.
const USER_CHANGE_MS = 10_000;

type Point = { x: number; y: number };
type Layout = {
    nodes: Map<string, Point>;
    edges: Map<string, { points: Point[]; label: Point }>;
    width: number;
    height: number;
};

const flowId = useId();
const { fitBounds, zoomIn, zoomOut, setCenter, setViewport, viewport, dimensions } = useVueFlow(flowId);

const layout = shallowRef<Layout | null>(null);
const failed = ref(false);
const elk = new ELK({
    workerFactory: () => {
        const worker = new Worker(elkWorkerUrl);
        worker.addEventListener('error', () => { failed.value = true; });
        return worker;
    },
});

const names = computed<Record<string, string>>(() => ({
    ...props.labels,
    ...Object.fromEntries(props.graph.nodes.map((n) => [n.id, n.label])),
}));
const max = computed(() => Math.max(0, ...props.graph.edges.map((e) => e.bytesPerSec)));
/// By key: the layout and the canvas need unique ids.
const drawn = computed(() => new Map(props.graph.edges.map((e) => [e.key, e])));
/// The thin lines joining a virtual topic to its physical one.
const connectors = computed(() => {
    const ids = new Set(props.graph.nodes.map((n) => n.id));
    return props.graph.nodes.flatMap((n) => (n.physical && ids.has(n.physical)
        ? [{ id: `virtual:${n.id}`, source: n.physical, target: n.id }]
        : []));
});

/// A label as drawn: the rate and below it the group.
function labelLines(edge: DrawnEdge, look: EdgeLook): string[] {
    const suffix = ` · ${edge.group}`;
    if (edge.kind === 'reads' && edge.group && look.label.endsWith(suffix)) {
        return [look.label.slice(0, -suffix.length), edge.group];
    }
    return [look.label];
}

/// Room kept for a label. A short rate gets some to spare, as it changes without a new layout.
function labelSize(lines: string[]): { width: number; height: number } {
    const characters = Math.max(9, ...lines.map((line) => line.length));
    return { width: Math.min(LABEL_MAX_WIDTH, characters * 6.5 + 14), height: lines.length * 15 + 4 };
}

let run = 0;
let userChangedAt = 0;
let fitPending = true;
let arranged = '';
let pathPending = false;

async function arrange(): Promise<void> {
    const current = ++run;
    const shape = shapeKey(props.graph);
    const ids = new Set(props.graph.nodes.map((n) => n.id));
    try {
        const input: ElkNode = {
            id: 'root',
            layoutOptions: {
                'elk.algorithm': 'layered',
                'elk.direction': 'RIGHT',
                'elk.edgeRouting': 'ORTHOGONAL',
                'elk.spacing.nodeNode': '24',
                'elk.spacing.edgeEdge': '18',
                'elk.spacing.edgeLabel': '4',
                'elk.layered.spacing.nodeNodeBetweenLayers': '24',
                'elk.layered.spacing.edgeEdgeBetweenLayers': '14',
                'elk.layered.spacing.edgeNodeBetweenLayers': '20',
            },
            children: [...ids].map((id) => ({ id, ...NODE })),
            edges: [
                ...[...drawn.value.values()].filter((e) => ids.has(e.from) && ids.has(e.to)).map((e) => {
                    const look = edgeLook(e, max.value);
                    return {
                        id: e.key,
                        sources: [e.from],
                        targets: [e.to],
                        labels: [{
                            text: look.label,
                            ...labelSize(labelLines(e, look)),
                            layoutOptions: { 'elk.edgeLabels.inline': 'true' },
                        }],
                    };
                }),
                ...connectors.value.map((c) => ({
                    id: c.id,
                    sources: [c.source],
                    targets: [c.target],
                    layoutOptions: { 'elk.layered.priority.direction': '10' },
                })),
            ],
        };
        const result = await elk.layout(input);
        if (current !== run) return;
        failed.value = false;
        arranged = shape;
        layout.value = {
            nodes: new Map(result.children?.map((n) => [n.id, { x: n.x ?? 0, y: n.y ?? 0 }])),
            edges: new Map(result.edges?.map((e) => {
                const points = (e.sections ?? []).flatMap((s) => [s.startPoint, ...(s.bendPoints ?? []), s.endPoint]);
                const label = e.labels?.[0];
                return [e.id, {
                    points,
                    label: { x: (label?.x ?? 0) + (label?.width ?? 0) / 2, y: (label?.y ?? 0) + (label?.height ?? 0) / 2 },
                }];
            })),
            width: result.width ?? 0,
            height: result.height ?? 0,
        };
        if (Date.now() - userChangedAt < USER_CHANGE_MS) fitPending = true;
    } catch {
        if (current === run) failed.value = true;
    }
}

watch(() => props.viewKey, () => { userChangedAt = Date.now(); });
watch(() => shapeKey(props.graph), () => { void arrange(); }, { immediate: true });

/// Shows the whole graph.
function fit(): void {
    if (!layout.value) return;
    void fitBounds({ x: 0, y: 0, width: layout.value.width, height: layout.value.height }, { padding: FIT_PADDING });
}

/// Fits unasked: a graph too large to stay readable starts at its left edge instead, to be panned.
function autoFit(): void {
    if (!layout.value) return;
    const { width, height } = dimensions.value;
    const whole = Math.min(width / layout.value.width, height / layout.value.height) / (1 + FIT_PADDING);
    if (whole >= READABLE_ZOOM) fit();
    else void setViewport({ x: 16, y: (height - layout.value.height * READABLE_ZOOM) / 2, zoom: READABLE_ZOOM });
}

// Fitting needs both the layout and a measured canvas, whichever comes last.
watch([layout, () => dimensions.value.width], async () => {
    if (!fitPending || !layout.value || !dimensions.value.width) return;
    fitPending = false;
    await nextTick();
    autoFit();
});

/// Waits for the path's own layout, and two frames for the canvas to be measured at its new width.
async function fitPath(): Promise<void> {
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    if (!pathPending || arranged !== shapeKey(props.graph)) return;
    pathPending = false;
    fit();
}
watch(() => props.path, (path) => {
    pathPending = !!path;
    void fitPath();
}, { flush: 'post' });
watch(layout, () => { void fitPath(); });

// Opening the side panel narrows the canvas, which can leave the selected node outside it.
watch([() => props.selected, () => dimensions.value.width, () => dimensions.value.height], () => {
    const at = props.selected ? layout.value?.nodes.get(props.selected) : undefined;
    if (!at) return;
    const { x, y, zoom } = viewport.value;
    const left = at.x * zoom + x;
    const top = at.y * zoom + y;
    const visible = left >= 0 && top >= 0
        && left + NODE.width * zoom <= dimensions.value.width && top + NODE.height * zoom <= dimensions.value.height;
    if (!visible) void setCenter(at.x + NODE.width / 2, at.y + NODE.height / 2, { zoom });
}, { flush: 'post' });

/// Escape closes the tooltip only, not also a dialog around the canvas; hence ahead of its handler.
function closeTip(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || !tip.value) return;
    event.stopPropagation();
    tip.value = null;
}
onMounted(() => window.addEventListener('keydown', closeTip, true));

onBeforeUnmount(() => {
    window.removeEventListener('keydown', closeTip, true);
    run++;
    elk.terminateWorker();
});

const nodes = computed<Node[]>(() => props.graph.nodes.flatMap((n) => {
    const position = layout.value?.nodes.get(n.id);
    return position
        ? [{ id: n.id, type: 'flow', position, data: n, width: NODE.width, height: NODE.height }]
        : [];
}));

type EdgeData = {
    points: Point[];
    label: Point;
    look: EdgeLook | null;
    edge: DrawnEdge | null;
    lines: string[];
    stroke: number;
    line: Point[];
    arrow: string;
};

const edges = computed<Edge<EdgeData>[]>(() => {
    const placed = layout.value;
    if (!placed) return [];
    const shown = new Set(nodes.value.map((n) => n.id));
    const all = [
        ...[...drawn.value.values()].map((e) => ({ id: e.key, source: e.from, target: e.to, edge: e })),
        ...connectors.value.map((c) => ({ ...c, edge: null })),
    ];
    return all.flatMap(({ id, source, target, edge }) => {
        const route = placed.edges.get(id);
        if (!route || !shown.has(source) || !shown.has(target)) return [];
        const look = edge ? edgeLook(edge, max.value) : null;
        const stroke = look?.width ?? 0;
        const lines = edge && look ? labelLines(edge, look) : [];
        const data = { ...route, look, edge, lines, stroke, ...withArrow(route.points, stroke) };
        return [{ id, source, target, type: 'flow', data }];
    });
});

/// An arrowhead wider than its line, and the line cut back to the arrow's base so that it ends inside it.
function withArrow(points: Point[], stroke: number): { line: Point[]; arrow: string } {
    const length = stroke + 7;
    const half = stroke / 2 + 4;
    const tip = points.at(-1);
    const line = [...points];
    let left = length;
    while (tip && line.length > 1) {
        const end = line.pop()!;
        const before = line.at(-1)!;
        const segment = Math.hypot(end.x - before.x, end.y - before.y);
        if (segment > left) {
            const dx = (end.x - before.x) / segment;
            const dy = (end.y - before.y) / segment;
            const base = { x: end.x - dx * left, y: end.y - dy * left };
            line.push(base);
            // The tip stays on the node; its direction is that of the segment the line now ends on.
            const back = { x: tip.x - dx * length, y: tip.y - dy * length };
            return {
                line,
                arrow: `${tip.x},${tip.y} ${back.x - dy * half},${back.y + dx * half} ${back.x + dy * half},${back.y - dx * half}`,
            };
        }
        left -= segment;
    }
    return { line: points, arrow: '' };
}

const path = (points: Point[]): string => points.map((p, i) => `${i ? 'L' : 'M'} ${p.x} ${p.y}`).join(' ');

const container = ref<HTMLElement | null>(null);
const tip = ref<{ key: string; x: number; y: number } | null>(null);
const tipEdge = computed(() => (tip.value ? drawn.value.get(tip.value.key) : undefined));
const tipId = useId();

function showTip(key: string, event: MouseEvent | FocusEvent): void {
    const box = container.value?.getBoundingClientRect();
    if (!box) return;
    const target = (event.currentTarget as Element).getBoundingClientRect();
    const x = 'clientX' in event ? event.clientX : target.left;
    const y = 'clientY' in event ? event.clientY : target.bottom;
    tip.value = { key, x: Math.max(8, Math.min(x - box.left + 12, box.width - 290)), y: y - box.top + 12 };
}

/// Brings a focused node or label into view; the browser would otherwise scroll the canvas itself.
function reveal(event: FocusEvent, at: Point): void {
    const box = container.value?.getBoundingClientRect();
    const target = (event.target as Element).getBoundingClientRect();
    container.value?.querySelectorAll('.vue-flow').forEach((el) => el.scrollTo(0, 0));
    if (!box) return;
    if (target.left < box.left || target.right > box.right || target.top < box.top || target.bottom > box.bottom) {
        void setCenter(at.x, at.y, { zoom: viewport.value.zoom });
    }
}

function focusEdge(event: FocusEvent, key: string, at: Point): void {
    reveal(event, at);
    void nextTick(() => {
        const element = event.target as HTMLElement;
        showTip(key, { currentTarget: element } as unknown as FocusEvent);
    });
}
</script>

<template>
    <div ref="container" class="canvas">
        <p v-if="failed" class="failed" role="alert">The graph could not be laid out. Reload the page to try again.</p>
        <template v-else>
            <VueFlow
                :id="flowId"
                :nodes="nodes"
                :edges="edges"
                :min-zoom="0.1"
                :max-zoom="1.5"
                :nodes-draggable="false"
                :nodes-connectable="false"
                :nodes-focusable="false"
                :edges-focusable="false"
                :elements-selectable="false"
                :delete-key-code="null"
                @node-click="emit('select', $event.node.id)"
                @pane-click="emit('select', null)"
                @move-start="tip = null"
            >
                <template #node-flow="{ data, position }">
                    <Handle type="target" :position="Position.Left" :connectable="false" />
                    <button
                        type="button"
                        class="node"
                        :class="[data.kind, {
                            unidentified: data.unidentified,
                            marked: marked?.has(data.id),
                            faded: faded?.has(data.id),
                            selected: data.id === selected,
                        }]"
                        :aria-pressed="data.id === selected"
                        :title="data.label"
                        @focus="reveal($event, { x: position.x + NODE.width / 2, y: position.y + NODE.height / 2 })"
                    >
                        <span class="name">{{ data.label }}</span>
                        <span v-if="data.badges.length" class="badges">
                            <span v-for="badge in data.badges" :key="badge" class="badge">{{ badge }}</span>
                        </span>
                    </button>
                    <Handle type="source" :position="Position.Right" :connectable="false" />
                </template>

                <template #edge-flow="{ id, data, source, target }">
                    <path
                        v-if="!data.edge"
                        class="connector"
                        :class="{ faded: faded?.has(source) || faded?.has(target) }"
                        :d="path(data.points)"
                    />
                    <g
                        v-else
                        class="edge"
                        :class="{ faded: faded?.has(id) }"
                        @mouseenter="showTip(id, $event)"
                        @mouseleave="tip = null"
                    >
                        <path class="line" :class="{ likely: likely?.has(id) }" :d="path(data.line)" :stroke-width="data.stroke" />
                        <polygon class="arrow" :points="data.arrow" />
                        <path class="hit" :d="path(data.points)" />
                    </g>
                    <EdgeLabelRenderer v-if="data.edge">
                        <button
                            type="button"
                            class="edge-label nodrag nopan"
                            :class="{ faded: faded?.has(id) }"
                            :style="{ transform: `translate(-50%, -50%) translate(${data.label.x}px, ${data.label.y}px)` }"
                            :aria-label="`Flow from ${nodeName(data.edge.from, names)} to ${nodeName(data.edge.to, names)} ${data.lines.join(' · ')}${likely?.has(id) ? ', likely' : ''}`"
                            :aria-describedby="tip?.key === id ? tipId : undefined"
                            @mouseenter="showTip(id, $event)"
                            @mouseleave="tip = null"
                            @focus="focusEdge($event, id, data.label)"
                            @blur="tip = null"
                        >
                            <span v-for="(line, i) in data.lines" :key="i" class="label-line">{{ line }}</span>
                        </button>
                    </EdgeLabelRenderer>
                </template>
            </VueFlow>

            <div class="tools">
                <button type="button" class="btn btn-secondary btn-icon" aria-label="Zoom in" @click="zoomIn()"><i class="ph-duotone ph-plus" /></button>
                <button type="button" class="btn btn-secondary btn-icon" aria-label="Zoom out" @click="zoomOut()"><i class="ph-duotone ph-minus" /></button>
                <button type="button" class="btn btn-secondary" @click="fit">Fit view</button>
            </div>

            <div v-if="tip && tipEdge" :id="tipId" class="tip" role="tooltip" :style="{ left: `${tip.x}px`, top: `${tip.y}px` }">
                <strong>{{ nodeName(tipEdge.from, names) }} → {{ nodeName(tipEdge.to, names) }}</strong>
                <div v-if="likely?.has(tipEdge.key)">likely, not certain</div>
                <div>{{ formatRate(tipEdge.recordsPerSec, 'records') }} · {{ formatRate(tipEdge.bytesPerSec, 'bytes') }}</div>
                <div v-if="tipEdge.group">group {{ tipEdge.group }}</div>
                <div>first seen {{ formatSeen(tipEdge.firstSeen) }}</div>
                <div>last seen {{ formatSeen(tipEdge.lastSeen) }}</div>
            </div>
        </template>
    </div>
</template>

<style scoped>
.canvas {
    position: relative;
    height: clamp(420px, calc(100vh - 340px), 760px);
    min-width: 0;
    overflow: hidden;
    background: var(--color-surface);
    border: 1px solid var(--panel-line);
    border-radius: var(--radius-lg);
}
.failed { margin: 0; padding: 24px; color: var(--error); }
.arrow { fill: var(--muted); }

.node {
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    gap: 3px;
    width: 160px;
    height: 58px;
    padding: 2px 10px;
    font: inherit;
    color: var(--color-text);
    cursor: pointer;
    border: 1.5px solid var(--chrome-line);
    background: var(--color-surface);
    box-shadow: var(--shadow-sm);
}
.node.application { border-radius: 20px; background: var(--color-accent-100); border-color: var(--color-accent-400); color: var(--color-accent-800); }
.node.topic { border-radius: var(--radius-sm); border-color: var(--muted); }
.node.unidentified { border-style: dashed; }
.node.marked { border-color: var(--brand); box-shadow: 0 0 0 2px color-mix(in srgb, var(--ring) 50%, transparent); }
.node.selected { border-color: var(--brand); box-shadow: 0 0 0 3px var(--ring); }
.node:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }
.name { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; font-weight: 600; }
.badges { display: flex; flex-wrap: wrap; justify-content: center; gap: 2px 4px; max-width: 100%; }
.badge {
    padding: 0 5px;
    font-size: 9.5px;
    line-height: 1.4;
    white-space: nowrap;
    border-radius: 999px;
    color: var(--color-text);
    background: color-mix(in srgb, var(--color-text) 9%, var(--color-surface));
}

.line, .connector { fill: none; stroke-linejoin: round; }
.line { stroke: var(--muted); }
.line.likely { stroke-dasharray: 2 4; }
.connector { stroke: var(--faint); stroke-width: 1; stroke-dasharray: 7 5; }
.hit { fill: none; stroke: transparent; stroke-width: 14; pointer-events: stroke; }

.edge-label {
    position: absolute;
    pointer-events: all;
    display: flex;
    flex-direction: column;
    align-items: center;
    max-width: 100px;
    padding: 1px 6px;
    font: inherit;
    font-size: 11px;
    line-height: 15px;
    color: var(--color-text);
    background: var(--color-surface);
    border: 1px solid var(--chrome-line);
    border-radius: var(--radius-md);
    cursor: default;
}
.label-line { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.edge-label:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 1px; }
.faded { opacity: 0.45; }

.tools { position: absolute; left: 10px; bottom: 10px; display: flex; gap: 6px; z-index: 5; }
.tip {
    position: absolute;
    z-index: 10;
    width: 280px;
    padding: 8px 10px;
    font-size: 12px;
    line-height: 1.6;
    overflow-wrap: anywhere;
    pointer-events: none;
    color: var(--color-text);
    background: var(--color-elevated);
    border: 1px solid var(--panel-line);
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-lg);
}
</style>
