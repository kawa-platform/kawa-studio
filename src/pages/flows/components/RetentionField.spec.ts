import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { ApiError } from '@/api/error';
import type { FlowSettingsView } from '@/api/types';
import RetentionField from './RetentionField.vue';

const mocks = vi.hoisted(() => ({
    settings: undefined as unknown as { value: FlowSettingsView | undefined },
    update: vi.fn(),
}));

vi.mock('../queries', async () => {
    const { ref } = await import('vue');
    mocks.settings = ref<FlowSettingsView | undefined>(undefined);
    return {
        useFlowSettings: () => ({ data: mocks.settings, isPending: ref(false), isLoading: ref(false), error: ref(null) }),
        useUpdateFlowSettings: () => {
            const isPending = ref(false);
            return {
                isPending,
                error: ref(null),
                mutateAsync: async (request: unknown) => {
                    isPending.value = true;
                    try {
                        return await mocks.update(request);
                    } finally {
                        isPending.value = false;
                    }
                },
            };
        },
    };
});

/// Renders the dialog inline while open, with a confirm button.
const ConfirmDialogStub = {
    name: 'ConfirmDialog',
    props: ['open', 'title', 'body', 'confirmLabel', 'danger', 'pending'],
    emits: ['confirm', 'update:open'],
    template: `<div v-if="open" class="confirm-dialog">
        <slot />
        <button class="confirm" @click="$emit('confirm')">{{ confirmLabel }}</button>
    </div>`,
};

/// The field as it is once the stored retention of 30 days has loaded.
async function mountField() {
    const wrapper = mount(RetentionField, { global: { stubs: { ConfirmDialog: ConfirmDialogStub, AppToast: true } } });
    mocks.settings.value = { retention: '30d' };
    await nextTick();
    const amount = wrapper.get<HTMLInputElement>('input[aria-label="Retention"]');
    const unit = wrapper.get<HTMLSelectElement>('select[aria-label="Retention unit"]');
    const save = wrapper.get('button[data-save]');
    const submit = async (value: string, chosen: 'm' | 'h' | 'd') => {
        await amount.setValue(value);
        await unit.setValue(chosen);
        await save.trigger('click');
        await flushPromises();
    };
    return { wrapper, amount, unit, save, submit };
}

describe('RetentionField', () => {
    beforeEach(() => {
        if (mocks.settings) mocks.settings.value = undefined;
        mocks.update.mockReset().mockImplementation(async (request) => request);
    });

    it('shows the stored retention once loaded, with nothing to save until it is changed', async () => {
        // when
        const { amount, unit, save } = await mountField();

        // then
        expect(amount.element.value).toBe('30');
        expect(unit.element.value).toBe('d');
        expect(unit.findAll('option').map((option) => option.element.value)).toEqual(['m', 'h', 'd']);
        expect(save.text()).toBe('Save');
        expect(save.attributes('disabled')).toBeDefined();

        // and once changed
        await amount.setValue('31');
        expect(save.attributes('disabled')).toBeUndefined();
    });

    it('saves a longer retention at once', async () => {
        // given
        const { wrapper, submit } = await mountField();

        // when
        await submit('60', 'd');

        // then
        expect(mocks.update).toHaveBeenCalledWith({ retention: '60d' });
        expect(wrapper.find('.confirm-dialog').exists()).toBe(false);
    });

    it('saves a shorter retention only once confirmed, also when its number is larger', async () => {
        // given
        const { wrapper, submit } = await mountField();

        // when
        await submit('48', 'h');

        // then
        expect(mocks.update).not.toHaveBeenCalled();

        // and once confirmed
        await wrapper.get('.confirm-dialog .confirm').trigger('click');
        await flushPromises();
        expect(mocks.update).toHaveBeenCalledWith({ retention: '48h' });
    });

    it.each(['0', '1.5', ''])('sends nothing for the amount "%s"', async (value) => {
        // given
        const { wrapper, submit } = await mountField();

        // when
        await submit(value, 'd');

        // then
        expect(wrapper.get('[role="alert"]').text()).toBe('Enter a whole number of at least 1.');
        expect(wrapper.find('.confirm-dialog').exists()).toBe(false);
        expect(mocks.update).not.toHaveBeenCalled();
    });

    it('shows the gateway refusal', async () => {
        // given
        mocks.update.mockRejectedValue(new ApiError('500', 'config write failed'));
        const { wrapper, submit } = await mountField();

        // when
        await submit('60', 'd');

        // then
        expect(wrapper.get('[role="alert"]').text()).toBe('config write failed');
    });

    it('cannot be saved again while a save is pending', async () => {
        // given
        mocks.update.mockReturnValue(new Promise(() => undefined));
        const { save, submit } = await mountField();

        // when
        await submit('60', 'd');

        // then
        expect(save.attributes('disabled')).toBeDefined();
    });
});
