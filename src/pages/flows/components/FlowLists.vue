<script setup lang="ts">
import { computed, ref } from 'vue';
import type { FlowSummaryView } from '@/api/types';
import { nodeName, principalOf, type DrawnGraph } from '../lib/graph';
import { formatRate, type RateUnit } from '../lib/rates';
import { searchNodes } from '../lib/search';

const SHOWN_RESULTS = 20;

const props = defineProps<{ summary?: FlowSummaryView; graph: DrawnGraph; unit: RateUnit }>();
const emit = defineEmits<{ open: [id: string] }>();

const query = ref('');
const results = computed(() => searchNodes(props.graph.nodes, query.value));

const labels = computed(() => Object.fromEntries(props.graph.nodes.map((n) => [n.id, n.label])));
const name = (id: string): string => nodeName(id, labels.value);

type Row = { id: string; text: string; detail?: string };

const sections = computed<{ list: string; title: string; rows: Row[] }[]>(() => {
    const summary = props.summary;
    if (!summary) return [];
    const topics = (ids: string[]): Row[] => ids.map((id) => ({ id, text: name(id) }));
    return [
        {
            list: 'top',
            title: 'Top flows',
            rows: summary.topFlows
                .filter((e) => e.kind !== 'lineage' && (e.recordsPerSec !== 0 || e.bytesPerSec !== 0))
                .map((e) => ({
                    id: e.kind === 'writes' ? e.to : e.from,
                    text: `${name(e.from)} → ${name(e.to)}`,
                    detail: formatRate(props.unit === 'records' ? e.recordsPerSec : e.bytesPerSec, props.unit),
                })),
        },
        {
            list: 'unidentified',
            title: 'Unidentified clients',
            rows: summary.unidentifiedClients.map(({ node }) => ({
                id: node.id,
                text: node.label,
                detail: [...new Set(node.identities?.map((i) => i.clientId))].join(', '),
            })),
        },
        { list: 'no-reader', title: 'Topics with no reader', rows: topics(summary.topicsWithoutReader) },
        { list: 'no-writer', title: 'Topics with no writer', rows: topics(summary.topicsWithoutWriter) },
    ];
});
</script>

<template>
    <div class="lists">
        <input v-model="query" class="input" aria-label="Search" placeholder="Search topics, applications and principals…">

        <ul v-if="results.length" class="results">
            <li v-for="node in results.slice(0, SHOWN_RESULTS)" :key="node.id">
                <button type="button" class="row" data-result @click="emit('open', node.id)">
                    <span class="text">{{ node.label }}</span>
                    <span class="muted">{{ node.kind }}</span>
                    <span v-if="node.kind === 'application'" class="muted mono">{{ principalOf(node) }}</span>
                </button>
            </li>
        </ul>
        <p v-if="results.length > SHOWN_RESULTS" class="muted" data-more>
            {{ results.length - SHOWN_RESULTS }} more, type more to narrow it down
        </p>
        <p v-if="query.trim() && !results.length" class="muted" data-no-result>Nothing matches</p>

        <div class="sections">
            <section v-for="section in sections" :key="section.list" :data-list="section.list">
                <h2>{{ section.title }}</h2>
                <p v-if="!section.rows.length" class="muted">None</p>
                <ul v-else>
                    <li v-for="(row, i) in section.rows" :key="i">
                        <button type="button" class="row" data-item @click="emit('open', row.id)">
                            <span class="text">{{ row.text }}</span>
                            <span v-if="row.detail" class="muted mono">{{ row.detail }}</span>
                        </button>
                    </li>
                </ul>
            </section>
        </div>
    </div>
</template>

<style scoped>
.lists { display: flex; flex-direction: column; gap: 12px; }
.lists > .input { max-width: 420px; }
ul { list-style: none; margin: 0; padding: 0; }
p { margin: 0; font-size: 13px; }
.sections { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 16px; align-items: start; }
section, .results {
    padding: 14px 16px;
    background: var(--color-surface);
    border: 1px solid var(--panel-line);
    border-radius: var(--radius-lg);
}
h2 { margin: 0 0 8px; font-size: 14px; }
.row {
    display: flex;
    align-items: baseline;
    gap: 10px;
    width: 100%;
    padding: 6px 4px;
    font: inherit;
    font-size: 13px;
    text-align: left;
    color: var(--color-text);
    background: none;
    border: 0;
    border-radius: var(--radius-sm);
    cursor: pointer;
}
.row:hover { background: var(--row-hover); }
.text { margin-right: auto; min-width: 0; overflow-wrap: anywhere; }
</style>
