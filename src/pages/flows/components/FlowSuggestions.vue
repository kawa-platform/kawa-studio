<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { TabsList, TabsRoot, TabsTrigger } from 'reka-ui';
import { mentions } from '../lib/chips';
import { UNNAMED_HINT, type DrawnGraph } from '../lib/graph';
import { overviewRows, type Finding, type What } from '../lib/overview';
import { formatAgo, formatSeen } from '../lib/time';

const SHOWN_ROWS = 50;

const FINDINGS: { id: Finding; label: string }[] = [
    { id: 'no-reader', label: 'Topics nobody reads' },
    { id: 'no-writer', label: 'Topics nobody writes' },
    { id: 'unidentified', label: 'Unnamed clients' },
];

const TAGS: Record<What, string> = {
    'physical topic': 'tag-neutral',
    'virtual topic': 'tag-accent',
    application: 'tag-outline',
    'unnamed client': 'tag-brand',
};

const props = defineProps<{ graph: DrawnGraph; now: string }>();
const emit = defineEmits<{ add: [id: string] }>();

const rows = computed(() => overviewRows(props.graph));

/// Without any finding there is nothing to choose between.
const filters = computed(() => {
    const found = FINDINGS
        .map((f) => ({ ...f, count: rows.value.filter((r) => r.findings.includes(f.id)).length }))
        .filter((f) => f.count);
    return found.length ? [{ id: 'all' as const, label: 'All', count: rows.value.length }, ...found] : [];
});

const chosen = ref<Finding | 'all'>('all');
const query = ref('');
const expanded = ref(false);

watch(filters, (next) => {
    if (!next.some((f) => f.id === chosen.value)) chosen.value = 'all';
});
watch([chosen, query], () => {
    expanded.value = false;
});

const inTab = computed(() => {
    const filter = chosen.value;
    return filter === 'all' ? rows.value : rows.value.filter((r) => r.findings.includes(filter));
});
const matching = computed(() => {
    const needle = query.value.trim().toLowerCase();
    return inTab.value.filter((r) => mentions(r, needle));
});
const visible = computed(() => (expanded.value ? matching.value : matching.value.slice(0, SHOWN_ROWS)));
</script>

<template>
    <div>
        <div class="controls">
            <TabsRoot v-if="filters.length" :model-value="chosen" class="seg" @update:model-value="chosen = $event as Finding | 'all'">
                <TabsList class="seg-list">
                    <TabsTrigger v-for="filter in filters" :key="filter.id" :value="filter.id" class="seg-opt" :data-filter="filter.id">
                        {{ filter.label }} <span class="tally">{{ filter.count }}</span>
                    </TabsTrigger>
                </TabsList>
            </TabsRoot>

            <div class="search">
                <input v-model="query" class="input" placeholder="Filter by name…" aria-label="Filter by name">
                <i class="ph-duotone ph-magnifying-glass" />
            </div>

            <slot />

            <span class="count muted">{{ visible.length }} of {{ inTab.length }} shown</span>
        </div>

        <p v-if="chosen === 'unidentified'" class="hint muted" data-hint>{{ UNNAMED_HINT }}</p>

        <div v-if="visible.length" class="table-scroll">
            <table class="table" style="min-width: 760px">
                <thead>
                    <tr>
                        <th style="width: 38%">Name</th>
                        <th style="width: 18%">Type</th>
                        <th style="width: 30%">Connections</th>
                        <th style="width: 14%" class="num">Last active</th>
                    </tr>
                </thead>
                <tbody>
                    <tr
                        v-for="row in visible"
                        :key="row.id"
                        data-item
                        tabindex="0"
                        @click="emit('add', row.id)"
                        @keydown.enter="emit('add', row.id)"
                    >
                        <td><span class="mono topic-name">{{ row.name }}</span></td>
                        <td><span
                                class="tag"
                                :class="TAGS[row.what]"
                                :title="row.what === 'unnamed client' ? UNNAMED_HINT : undefined"
                            >{{ row.what }}</span></td>
                        <td class="muted">{{ row.connections || '—' }}</td>
                        <td class="num muted" :title="row.lastSeen ? formatSeen(row.lastSeen) : undefined">
                            {{ formatAgo(row.lastSeen, now) }}
                        </td>
                    </tr>
                </tbody>
            </table>
        </div>
        <div v-else class="empty">
            <i class="ph-duotone ph-stack" />
            <h4>Nothing matches “{{ query.trim() }}”</h4>
            <p class="muted">
                Try a shorter fragment<template v-if="filters.length">, or switch the view — the filter only searches the current view</template>.
            </p>
        </div>

        <button
            v-if="matching.length > SHOWN_ROWS && !expanded"
            type="button"
            class="btn btn-ghost"
            data-all
            @click="expanded = true"
        >Show all {{ matching.length }}</button>
    </div>
</template>

<style scoped>
.controls { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; margin-bottom: 20px; }
.seg-list { display: flex; }
/* Inherits the colour of its tab, so it stays readable on the active one. */
.tally { margin-left: 5px; opacity: 0.7; }
.search { position: relative; width: 280px; }
.search .input { padding-left: 31px; font-size: 13px; width: 100%; box-sizing: border-box; }
.search i { position: absolute; left: 9px; top: 9px; font-size: 16px; color: var(--faint); }
.count { font-size: 12px; margin-left: auto; }
.hint { margin: -8px 0 12px; font-size: 13px; }
.table tbody tr { cursor: pointer; }
.table tbody tr:focus-visible { outline: 2px solid var(--color-accent); outline-offset: -2px; }
.topic-name { font-size: 13.5px; }
/* Without an edge it disappears into a plain row in dark mode. */
.tag-neutral { border: 1px solid var(--chrome-line); }
.num { text-align: right; font-variant-numeric: tabular-nums; }
.empty { padding: 50px 0 20px; max-width: 48ch; }
.empty i { font-size: 26px; color: var(--color-accent); }
.empty h4 { margin: 12px 0 6px; }
.empty p { font-size: 13px; }
</style>
