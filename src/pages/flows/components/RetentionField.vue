<script setup lang="ts">
import { computed, ref } from 'vue';
import { ApiError } from '@/api/error';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import { isShorter, parseRetention, type RetentionUnit } from '../lib/retention';
import { useFlowSettings, useUpdateFlowSettings } from '../queries';

const settings = useFlowSettings();
const updateSettings = useUpdateFlowSettings();

const current = computed(() => settings.data.value?.retention);
const stored = computed(() => parseRetention(current.value ?? ''));

/// What the user has typed; null while untouched, so only then does a refetch change the field.
const draft = ref<{ amount: string; unit: RetentionUnit } | null>(null);
const shown = computed(() => draft.value
    ?? { amount: String(stored.value?.amount ?? ''), unit: stored.value?.unit ?? 'd' });

const changed = computed(() => draft.value !== null && `${draft.value.amount}${draft.value.unit}` !== current.value);

const pending = ref(false);
const saveError = ref<string | null>(null);
const error = computed(() => saveError.value
    ?? (settings.error?.value ? settings.error.value.message : null));

/// The shorter retention waiting for the user's confirmation.
const lowering = ref<string | null>(null);
const confirmOpen = computed({
    get: () => lowering.value !== null,
    set: (open: boolean) => { if (!open) lowering.value = null; },
});

const edit = (change: Partial<{ amount: string; unit: RetentionUnit }>): void => {
    draft.value = { ...shown.value, ...change };
    saveError.value = null;
};

const save = async (retention: string): Promise<void> => {
    if (pending.value) return;
    const submitted = draft.value;
    pending.value = true;
    saveError.value = null;
    try {
        await updateSettings.mutateAsync({ retention });
        if (draft.value === submitted) draft.value = null;
    } catch (cause) {
        saveError.value = cause instanceof ApiError ? cause.message : 'The gateway did not accept the change.';
    } finally {
        pending.value = false;
        lowering.value = null;
    }
};

const submit = (): void => {
    if (!changed.value || pending.value || current.value === undefined) return;
    const amount = /^0*([1-9][0-9]*)$/.exec(shown.value.amount.trim())?.[1];
    if (!amount) {
        saveError.value = 'Enter a whole number of at least 1.';
        return;
    }
    const next = amount + shown.value.unit;
    if (isShorter(next, current.value)) lowering.value = next;
    else void save(next);
};
</script>

<template>
    <div>
        <div class="retention">
            <input
                class="input amount"
                aria-label="Retention"
                inputmode="numeric"
                autocomplete="off"
                :value="shown.amount"
                :disabled="current === undefined"
                @input="edit({ amount: ($event.target as HTMLInputElement).value })"
                @keydown.enter="submit"
            >
            <select
                class="input unit"
                aria-label="Retention unit"
                :value="shown.unit"
                :disabled="current === undefined"
                @change="edit({ unit: ($event.target as HTMLSelectElement).value as RetentionUnit })"
            >
                <option value="m">minutes</option>
                <option value="h">hours</option>
                <option value="d">days</option>
            </select>
            <button type="button" class="btn btn-secondary" data-save :disabled="!changed || pending" @click="submit">
                Save
            </button>
        </div>
        <div v-if="error" class="field-error" role="alert">{{ error }}</div>

        <ConfirmDialog
            v-model:open="confirmOpen"
            title="Shorten the retention?"
            body="Flows older than the new retention are lost for good."
            confirm-label="Shorten retention"
            danger
            :pending="pending"
            @confirm="lowering && save(lowering)"
        />
    </div>
</template>

<style scoped>
.retention { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.amount { width: 80px; }
.unit { width: auto; }
.field-error { font-size: 12px; color: var(--error); margin-top: 5px; }
</style>
