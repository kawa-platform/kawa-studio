<script setup lang="ts">
import { computed, ref } from 'vue';
import type { FlowSummaryView } from '@/api/types';
import { nodeName, type DrawnGraph } from '../lib/graph';

const SHOWN_ROWS = 5;

const props = defineProps<{ summary?: FlowSummaryView; graph: DrawnGraph }>();
const emit = defineEmits<{ add: [id: string] }>();

const labels = computed(() => Object.fromEntries(props.graph.nodes.map((n) => [n.id, n.label])));

const sections = computed(() => {
    const summary = props.summary;
    if (!summary) return [];
    const rows = (ids: string[]) => ids.map((id) => ({ id, name: nodeName(id, labels.value) }));
    const busiest = summary.topFlows
        .filter((e) => e.kind !== 'lineage' && (e.recordsPerSec !== 0 || e.bytesPerSec !== 0))
        .map((e) => (e.kind === 'writes' ? e.to : e.from));
    return [
        { list: 'busiest', title: 'Busiest topics', rows: rows([...new Set(busiest)]) },
        {
            list: 'unidentified',
            title: 'Unidentified clients',
            rows: summary.unidentifiedClients.map(({ node }) => ({ id: node.id, name: node.label })),
        },
        { list: 'no-reader', title: 'Topics nobody reads', rows: rows(summary.topicsWithoutReader) },
        { list: 'no-writer', title: 'Topics nobody writes', rows: rows(summary.topicsWithoutWriter) },
    ].filter((s) => s.rows.length);
});

const expanded = ref(new Set<string>());
</script>

<template>
    <div v-if="sections.length" class="sections">
        <section v-for="section in sections" :key="section.list" :data-list="section.list">
            <h2>{{ section.title }}</h2>
            <ul>
                <li v-for="row in expanded.has(section.list) ? section.rows : section.rows.slice(0, SHOWN_ROWS)" :key="row.id">
                    <button type="button" class="row" data-item @click="emit('add', row.id)">{{ row.name }}</button>
                </li>
            </ul>
            <button
                v-if="section.rows.length > SHOWN_ROWS && !expanded.has(section.list)"
                type="button"
                class="btn btn-ghost"
                data-all
                @click="expanded.add(section.list)"
            >Show all {{ section.rows.length }}</button>
        </section>
    </div>
</template>

<style scoped>
.sections { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 16px; align-items: start; width: 100%; text-align: left; }
section { padding: 14px 16px; border: 1px solid var(--panel-line); border-radius: var(--radius-lg); }
h2 { margin: 0 0 8px; font-size: 14px; }
ul { list-style: none; margin: 0; padding: 0; }
.row {
    width: 100%;
    padding: 6px 4px;
    font: inherit;
    font-size: 13px;
    text-align: left;
    overflow-wrap: anywhere;
    color: var(--color-text);
    background: none;
    border: 0;
    border-radius: var(--radius-sm);
    cursor: pointer;
}
.row:hover { background: var(--row-hover); }
.row:focus-visible { outline: 2px solid var(--color-accent); outline-offset: -2px; }
</style>
