<script setup lang="ts">
import { computed, ref, useId } from 'vue';
import { searchItems, type Item } from '../lib/chips';

const SHOWN_RESULTS = 20;

const props = defineProps<{ items: Item[] }>();
const emit = defineEmits<{ add: [id: string] }>();

const query = ref('');
const results = computed(() => searchItems(props.items, query.value));
const more = computed(() => Math.max(0, results.value.length - SHOWN_RESULTS));
const none = computed(() => !!query.value.trim() && !results.value.length);
const announcement = computed(() => {
    if (none.value) return 'Nothing with traffic matches';
    if (!results.value.length) return '';
    return results.value.length === 1 ? '1 result' : `${results.value.length} results`;
});

/// The results lie over the page, so they close when the focus leaves the search.
const open = ref(true);
const input = ref<HTMLInputElement | null>(null);
const id = useId();

function leave(event: FocusEvent): void {
    if (!(event.currentTarget as Element).contains(event.relatedTarget as Node | null)) open.value = false;
}

function add(item: Item): void {
    emit('add', item.id);
    query.value = '';
    input.value?.focus();
}

function addFirst(): void {
    const first = results.value[0];
    if (first) add(first);
}

function clear(): void {
    query.value = '';
    input.value?.focus();
}
</script>

<template>
    <div class="search" @focusin="open = true" @focusout="leave" @keydown.esc="clear">
        <input
            :id="id"
            ref="input"
            v-model="query"
            class="input"
            type="text"
            autocomplete="off"
            aria-label="Add to canvas"
            placeholder="Add a topic, application or principal…"
            @input="open = true"
            @keydown.enter.prevent="addFirst"
        >
        <i class="ph-duotone ph-magnifying-glass" aria-hidden="true" />
        <p class="sr-only" role="status">{{ announcement }}</p>
        <!-- Keeps the focus on the input, so that a click lands before the results close. -->
        <div v-if="open && query.trim()" class="drop" @mousedown.prevent>
            <ul v-if="results.length">
                <li v-for="item in results.slice(0, SHOWN_RESULTS)" :key="item.id">
                    <button type="button" class="row" data-result @click="add(item)">
                        <span class="name">{{ item.name }}</span>
                        <span class="muted">{{ item.kind }}</span>
                        <span v-if="item.principal" class="muted mono">{{ item.principal }}</span>
                    </button>
                </li>
            </ul>
            <p v-if="more" class="muted" data-more>{{ more }} more, type more to narrow it down</p>
            <p v-if="none" class="muted" data-no-result>Nothing with traffic matches</p>
        </div>
    </div>
</template>

<style scoped>
.search { position: relative; width: 320px; max-width: 100%; }
.search > .input { padding-left: 31px; font-size: 13px; width: 100%; box-sizing: border-box; }
.search > i { position: absolute; left: 9px; top: 9px; font-size: 16px; color: var(--faint); }
.sr-only { position: absolute; width: 1px; height: 1px; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.drop {
    position: absolute;
    top: calc(100% + 4px);
    left: 0;
    right: 0;
    z-index: 20;
    max-height: min(420px, 60vh);
    overflow: auto;
    padding: 6px;
    background: var(--color-elevated);
    border: 1px solid var(--panel-line);
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-lg);
}
ul { list-style: none; margin: 0; padding: 0; }
.drop p { margin: 0; padding: 6px 8px; font-size: 13px; }
.row {
    display: flex;
    align-items: baseline;
    gap: 10px;
    width: 100%;
    padding: 6px 8px;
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
.row:focus-visible { outline: 2px solid var(--color-accent); outline-offset: -2px; }
.name { margin-right: auto; min-width: 0; overflow-wrap: anywhere; }
</style>
