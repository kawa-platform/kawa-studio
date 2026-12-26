<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink, useRoute, type LocationQuery } from 'vue-router';

defineProps<{ current: 'topology' | 'lists' | 'lineage' }>();

const route = useRoute();

/// What all views understand; everything else belongs to the view it was set on.
const shared = computed(() => {
    const query: LocationQuery = {};
    for (const key of ['window', 'inferred']) {
        const value = route.query[key];
        if (value !== undefined) query[key] = value;
    }
    return query;
});

const views = computed(() => [
    { id: 'topology', label: 'Topology', to: { path: '/flows', query: { ...shared.value, view: 'topology' } } },
    { id: 'lists', label: 'Lists', to: { path: '/flows', query: { ...shared.value, view: 'lists' } } },
    { id: 'lineage', label: 'Lineage', to: { path: '/flows/lineage', query: shared.value } },
]);
</script>

<template>
    <nav class="view-tabs" aria-label="Data flows views">
        <RouterLink v-for="view in views" :key="view.id" :to="view.to" class="tab" :class="{ 'tab-on': current === view.id }">
            {{ view.label }}
        </RouterLink>
    </nav>
</template>

<style scoped>
.view-tabs { margin-top: 14px; }
</style>
