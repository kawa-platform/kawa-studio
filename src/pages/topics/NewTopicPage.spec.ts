import { mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, ref } from 'vue';
import type { Topic } from '@/api/types';
import NewTopicPage from './NewTopicPage.vue';

const mocks = vi.hoisted(() => ({
    upsert: vi.fn(),
    patch: vi.fn(),
    push: vi.fn(),
    params: {} as Record<string, string>,
    topics: [] as unknown[],
}));

vi.mock('@/api/api', () => ({
    useApi: () => ({}),
}));

vi.mock('./queries', () => ({
    // Real refs: the template reads isPending/error unwrapped, so a plain `{ value }` would be truthy.
    useTopics: () => ({ data: ref(mocks.topics), isPending: ref(false), error: ref(null) }),
    usePhysicalTopics: () => ({ data: { value: mocks.topics.filter((t) => (t as Topic).type === 'physical') } }),
    useUpsertVirtualTopic: () => ({ mutateAsync: mocks.upsert, isPending: { value: false } }),
    usePatchVirtualTopic: () => ({ mutateAsync: mocks.patch, isPending: { value: false } }),
    useCreatePhysicalTopic: () => ({ mutateAsync: vi.fn(), isPending: { value: false } }),
}));

vi.mock('../clusters/queries', () => ({
    useClusters: () => ({ data: { value: { aliases: [], clusters: [] } } }),
}));

vi.mock('vue-router', () => ({
    useRouter: () => ({ push: mocks.push }),
    useRoute: () => ({ params: mocks.params }),
}));

/// Stands in for the combobox: one text input bound to the page's v-model.
const SearchSelectStub = defineComponent({
    props: { modelValue: { type: String, default: '' } },
    emits: ['update:modelValue'],
    setup: (props, { emit }) => () => h('input', {
        id: 'target',
        value: props.modelValue,
        onInput: (event: Event) => emit('update:modelValue', (event.target as HTMLInputElement).value),
    }),
});

function mountPage() {
    return mount(NewTopicPage, {
        global: {
            stubs: {
                SearchSelect: SearchSelectStub,
                FilterBuilder: true,
                TransformationSteps: true,
                TransformationPreview: true,
                ValueFormatFields: true,
                ErrorHeaderToggle: true,
                ConfigEditor: true,
                RbacBanner: true,
            },
        },
    });
}

const PATCH_KEYS = ['name', 'topic', 'filter', 'valueFormat', 'transformations'];
const PUT_KEYS = ['type', 'topic', 'filter', 'valueFormat', 'transformations'];

describe('NewTopicPage', () => {
    beforeEach(() => {
        mocks.upsert.mockReset().mockResolvedValue(undefined);
        mocks.patch.mockReset().mockResolvedValue(undefined);
        mocks.push.mockReset();
        mocks.params = {};
        mocks.topics = [
            { type: 'physical', name: 'orders.v1', partitions: 3, replicationFactor: 2 },
        ];
    });

    it('offers no option for exposing the physical topic', () => {
        // when
        const wrapper = mountPage();

        // then
        expect(wrapper.find('input[type="checkbox"]').exists()).toBe(false);
        expect(wrapper.text()).not.toMatch(/expose/i);
    });

    it('creates a virtual topic without exposePhysicalTopic', async () => {
        // given
        const wrapper = mountPage();
        await wrapper.get('#vt-name').setValue('orders-eu');
        await wrapper.get('#target').setValue('orders.v1');

        // when
        await wrapper.get('button.btn-primary').trigger('click');

        // then
        expect(mocks.upsert).toHaveBeenCalledTimes(1);
        const { name, config } = mocks.upsert.mock.calls[0]![0];
        expect(name).toBe('orders-eu');
        expect(config).not.toHaveProperty('exposePhysicalTopic');
        expect(config).toEqual({ topic: 'orders.v1' });
        expect({ type: 'virtual', ...config }).toSatisfy(
            (body: object) => Object.keys(body).every((key) => PUT_KEYS.includes(key)));
    });

    it('saves an opened virtual topic with its other fields unchanged and no extra keys', async () => {
        // given: the loaded topic carries response-only fields and the legacy flag
        mocks.params = { name: 'orders-eu' };
        mocks.topics = [
            { type: 'physical', name: 'orders.v1', partitions: 3, replicationFactor: 2 },
            {
                type: 'virtual',
                name: 'orders-eu',
                physicalTopic: 'orders.v1',
                partitions: 3,
                replicationFactor: 2,
                messageCount: null,
                sizeBytes: null,
                config: { 'cleanup.policy': 'delete' },
                managedBy: null,
                exposePhysicalTopic: true,
                createdAt: '2026-01-01T00:00:00Z',
                filter: { kind: 'header', expression: 'region=eu' },
                valueFormat: { type: 'json' },
                transformations: [{ type: 'dropFields', fields: ['a'] }],
            },
        ];
        const wrapper = mountPage();

        // when
        await wrapper.get('button.btn-primary').trigger('click');

        // then
        expect(mocks.patch).toHaveBeenCalledTimes(1);
        const { currentName, request } = mocks.patch.mock.calls[0]![0];
        expect(currentName).toBe('orders-eu');
        expect(request).not.toHaveProperty('exposePhysicalTopic');
        expect(Object.keys(request).every((key) => PATCH_KEYS.includes(key))).toBe(true);
        // transformations are omitted from a PATCH when untouched, which keeps the stored steps
        expect(request).toEqual({
            name: 'orders-eu',
            topic: 'orders.v1',
            filter: { type: 'headerEquals', header: 'region', value: 'eu' },
            valueFormat: { type: 'json' },
        });
    });
});
