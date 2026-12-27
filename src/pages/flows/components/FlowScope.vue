<script setup lang="ts">
import type { FlowWindow } from '@/api/types';
import { WINDOWS } from '../useFlowView';

/// The time window and the virtual cluster the flows are read for.
defineProps<{ clusters: string[] }>();
const chosen = defineModel<FlowWindow>('window', { required: true });
const cluster = defineModel<string>('cluster', { required: true });
</script>

<template>
    <select v-model="chosen" class="input" aria-label="Time window">
        <option v-for="w in WINDOWS" :key="w.value" :value="w.value">{{ w.label }}</option>
    </select>
    <select v-if="clusters.length > 1 || cluster" v-model="cluster" class="input" aria-label="Virtual cluster">
        <option value="">All virtual clusters</option>
        <option v-for="name in clusters" :key="name" :value="name">{{ name }}</option>
    </select>
</template>

<style scoped>
select { width: auto; }
</style>
