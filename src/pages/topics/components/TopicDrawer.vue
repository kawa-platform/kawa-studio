<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue';
import { DialogClose, DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle, TabsContent, TabsList, TabsRoot, TabsTrigger } from 'reka-ui';
import type { Topic } from '@/api/types';
import ManagedBadge from '@/components/ManagedBadge.vue';
import { managedTitle } from '@/lib/managed';
import { childrenOf, formatBytes, formatCount } from '@/lib/topics';
import { useModuleState } from '@/pages/modules/queries';
import { deliveredFormat, describeFormat, describeStep, outputFromConfig } from '../lib/transformations';
import FilterBadge from './FilterBadge.vue';
import TopicTypeTag from './TopicTypeTag.vue';

/// Loaded on demand: only a gateway with data flows needs it.
const FlowsTab = defineAsyncComponent(() => import('@/pages/flows/components/FlowsTab.vue'));

const open = defineModel<boolean>('open', { required: true });

const props = defineProps<{
    topic: Topic | null;
    topics: Topic[];
}>();

const emit = defineEmits<{ openTopic: [Topic],  deleteTopic: [Topic]}>();

const target = computed(() =>
    props.topic?.type === 'virtual'
        ? props.topics.find((t) => t.type === 'physical' && t.name === props.topic?.physicalTopic) ?? null
        : props.topic);

const aliasCount = computed(() =>
    props.topic?.type === 'physical' ? childrenOf(props.topics, props.topic.name).length : 0);

const kicker = computed(() => {
    if (!props.topic) return '';
    if (props.topic.type === 'virtual') return 'virtual topic · gateway config';
    const n = aliasCount.value;
    return 'upstream kafka · ' + n + ' virtual ' + (n === 1 ? 'alias' : 'aliases');
});

const meta = computed<{ k: string; v: string }[]>(() => {
    const t = props.topic;
    const p = target.value;
    if (!t || !p) return [];
    const isVirtual = t.type === 'virtual';
    return [
        { k: 'Partitions', v: String(p.partitions) },
        { k: 'Replication factor', v: String(p.replicationFactor) },
        { k: 'min.insync.replicas', v: p.config?.['min.insync.replicas'] ?? '—' },
        { k: 'cleanup.policy', v: p.config?.['cleanup.policy'] ?? '—' },
        { k: 'retention.ms', v: p.config?.['retention.ms'] ?? '—' },
        { k: 'Messages', v: isVirtual ? 'not reported for virtual topics' : formatCount(p.messageCount) },
        { k: 'On-disk size', v: isVirtual ? 'see ' + p.name : formatBytes(p.sizeBytes) },
    ];
});

/// Only a topic with steps shows the section, so the drawer of any other topic is unchanged. The
/// trailing `convert` is shown as the delivered format rather than as a step.
const transformations = computed(() => {
    const steps = props.topic?.type === 'virtual' ? props.topic.transformations : null;
    if (!steps?.length) return null;
    return {
        steps: steps.filter((step) => step.type !== 'convert'),
        output: deliveredFormat(props.topic?.valueFormat ?? null, outputFromConfig(steps)),
    };
});

const moduleState = useModuleState('data-flows');
const flowsOn = computed(() => moduleState.value === 'on');
const tab = ref('details');
const wide = computed(() => flowsOn.value && tab.value === 'flows');
watch([open, () => props.topic?.name, () => props.topic?.type], () => { tab.value = 'details'; });

const jumpToPhysical = (): void => {
    if (target.value) emit('openTopic', target.value);
};
</script>

<template>
    <DialogRoot v-model:open="open">
        <DialogPortal>
            <DialogOverlay class="overlay drawer-overlay" />
            <DialogContent v-if="topic" class="drawer" :data-wide="wide ? '' : undefined">
                <div class="head">
                    <div class="head-text">
                        <div class="head-tags">
                            <TopicTypeTag :type="topic.type" />
                            <span class="kicker">{{ kicker }}</span>
                            <ManagedBadge v-if="topic.managedBy" :managed-by="topic.managedBy" />
                        </div>
                        <DialogTitle class="name mono">{{ topic.name }}</DialogTitle>
                        <DialogDescription class="sr">Topic detail</DialogDescription>
                    </div>
                    <DialogClose class="btn btn-icon btn-secondary" aria-label="Close">
                        <i class="ph-duotone ph-x" />
                    </DialogClose>
                </div>

                <TabsRoot v-model="tab">
                    <TabsList v-if="flowsOn" class="seg tabs" aria-label="Topic">
                        <TabsTrigger value="details" class="seg-opt">Details</TabsTrigger>
                        <TabsTrigger value="flows" class="seg-opt">Flows</TabsTrigger>
                    </TabsList>

                    <component :is="flowsOn ? TabsContent : 'div'" v-bind="flowsOn ? { value: 'details' } : {}" class="body">
                        <template v-if="topic.type === 'virtual'">
                            <section>
                                <h6>Mapping</h6>
                                <div class="map mono">
                                    <span>{{ topic.name }}</span>
                                    <i class="ph-duotone ph-arrow-right" />
                                    <button class="link" @click="jumpToPhysical">{{ topic.physicalTopic }}</button>
                                </div>
                                <p class="note">
                                    Defined in virtualTopics. Clients see the virtual name; the gateway rewrites it on
                                    every request.
                                </p>
                            </section>

                            <section>
                                <h6>Filter</h6>
                                <FilterBadge :filter="topic.filter" long />
                                <pre class="pre expr">{{ topic.filter?.expression ?? 'All records pass through unfiltered.' }}</pre>
                            </section>

                            <section v-if="transformations" data-transformations>
                                <h6>Transformations</h6>
                                <p class="note mono">
                                    {{ describeFormat(topic.valueFormat ?? null) }}
                                    <i class="ph-duotone ph-arrow-right" />
                                    {{ describeFormat(transformations.output) }}
                                </p>
                                <ol v-if="transformations.steps.length" class="pre expr steps">
                                    <li v-for="(step, index) in transformations.steps" :key="index">{{ describeStep(step) }}</li>
                                </ol>
                            </section>
                        </template>

                        <section>
                            <h6>Metadata</h6>
                            <table class="table">
                                <tbody>
                                    <tr v-for="row in meta" :key="row.k">
                                        <td class="meta-key">{{ row.k }}</td>
                                        <td class="mono meta-val">{{ row.v }}</td>
                                    </tr>
                                </tbody>
                            </table>
                        </section>


                        <section v-if="topic.type === 'virtual'" class="danger-zone">
                            <button
                                type="button"
                                class="btn btn-secondary btn-danger"
                                :disabled="!!topic.managedBy"
                                :title="managedTitle(topic.managedBy)"
                                @click="emit('deleteTopic', topic)"
                            >
                                <i class="ph-duotone ph-trash" />
                                Delete virtual topic
                            </button>
                        </section>
                    </component>

                    <TabsContent v-if="flowsOn" value="flows" class="body">
                        <FlowsTab :topic="topic.name" />
                    </TabsContent>
                </TabsRoot>
            </DialogContent>
        </DialogPortal>
    </DialogRoot>
</template>

<style scoped>
.steps { margin: 0; padding-left: 26px; }
.drawer-overlay { background: color-mix(in srgb, #020b18 52%, transparent); }

.head {
    display: flex;
    align-items: flex-start;
    gap: 14px;
    padding: 20px 26px 16px;
    border-bottom: 2px solid color-mix(in srgb, var(--brand) 50%, transparent);
    position: sticky;
    top: 0;
    background: var(--chrome);
    z-index: 1;
}

.head-text { margin-right: auto; min-width: 0; }
.head-tags { display: flex; align-items: center; gap: 9px; margin-bottom: 5px; }
.kicker { font-size: 10px; letter-spacing: 0.1em; text-transform: uppercase; color: var(--brand-text); }
.name { margin: 0; font-size: 19px; font-weight: 500; word-break: break-all; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }

.body { padding: 22px 26px 60px; }
.tabs { margin: 16px 26px 0; }
:global(.drawer[data-wide]) { width: min(900px, calc(100vw - 24px)); }
section { margin-bottom: 24px; }
h6 { margin: 0 0 8px; color: var(--brand-text); }

.map { display: flex; align-items: center; gap: 10px; font-size: 12.5px; }
.map i { font-size: 15px; color: var(--brand); }
.link { background: none; border: none; padding: 0; font: inherit; color: var(--color-accent-700); cursor: pointer; text-decoration: underline; }
.link:hover { color: var(--color-accent-400); }
.note { font-size: 12.5px; color: var(--muted); margin: 8px 0 0; }
.expr { margin-top: 8px; white-space: pre-wrap; }

.meta-key { padding-left: 0; color: var(--muted); width: 46%; }
.meta-val { font-size: 12px; white-space: normal; }

.acl { display: flex; gap: 10px; align-items: center; padding: 8px 0; border-bottom: 1px solid var(--chrome-line); }
.principal { font-size: 12.5px; min-width: 126px; }
.push { margin-left: auto; }
.danger-zone { padding-top: 20px; border-top: 1px solid var(--chrome-line); }
</style>
