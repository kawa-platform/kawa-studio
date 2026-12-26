import { flushPromises, mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Topic } from '@/api/types';
import TopicDrawer from './TopicDrawer.vue';

const mocks = vi.hoisted(() => ({ state: 'off' as 'loading' | 'on' | 'off' }));

vi.mock('@/pages/modules/queries', async () => {
    const { computed } = await import('vue');
    return { useModuleState: () => computed(() => mocks.state) };
});

vi.mock('@/pages/flows/components/FlowsTab.vue', () => ({
    __esModule: true,
    default: { name: 'FlowsTab', props: ['topic'], template: '<div data-flows-tab>{{ topic }}</div>' },
}));

const virtualTopic: Topic = {
    type: 'virtual',
    name: 'orders',
    physicalTopic: 'orders.v1',
    partitions: 3,
    replicationFactor: 2,
};

describe('TopicDrawer', () => {
    it('offers deletion for a virtual topic', async () => {
        const wrapper = mount(TopicDrawer, {
            props: {
                open: true,
                topic: virtualTopic,
                topics: [virtualTopic],
            },
            attachTo: document.body,
        });

        await nextTick();

        expect(document.body.textContent).toContain('Delete virtual topic');
        wrapper.unmount();
    });

    it('does not offer deletion for a physical topic', async () => {
        const physicalTopic: Topic = {
            type: 'physical',
            name: 'orders.v1',
            partitions: 3,
            replicationFactor: 2,
        };
        const wrapper = mount(TopicDrawer, {
            props: {
                open: true,
                topic: physicalTopic,
                topics: [physicalTopic],
            },
            attachTo: document.body,
        });

        await nextTick();

        expect(document.body.textContent).not.toContain('Delete virtual topic');
        wrapper.unmount();
    });

    it('disables deletion of a topic managed by the operator', async () => {
        const managed: Topic = { ...virtualTopic, managedBy: { principal: 'kawa-operator' } };
        const wrapper = mount(TopicDrawer, {
            props: {
                open: true,
                topic: managed,
                topics: [managed],
            },
            attachTo: document.body,
        });

        await nextTick();

        const button = [...document.body.querySelectorAll('button')]
            .find((b) => b.textContent?.includes('Delete virtual topic'));
        expect(button?.disabled).toBe(true);
        expect(button?.title).toBe('Managed by kawa-operator, change it through Kubernetes');
        wrapper.unmount();
    });

    it('shows no transformations section for a topic without steps', async () => {
        const plain: Topic = { ...virtualTopic, valueFormat: { type: 'json' }, transformations: [] };
        const wrapper = mount(TopicDrawer, {
            props: { open: true, topic: plain, topics: [plain] },
            attachTo: document.body,
        });

        await nextTick();

        expect(document.body.querySelector('[data-transformations]')).toBeNull();
        expect(document.body.textContent).not.toContain('Transformations');
        wrapper.unmount();
    });

    it('lists the steps and the resolved formats of a transformed topic', async () => {
        const transformed: Topic = {
            ...virtualTopic,
            valueFormat: { type: 'json' },
            transformations: [
                { type: 'dropFields', fields: ['customer.email'] },
                { type: 'convert', format: { type: 'avro', subject: 'orders-value' } },
            ],
        };
        const wrapper = mount(TopicDrawer, {
            props: { open: true, topic: transformed, topics: [transformed] },
            attachTo: document.body,
        });

        await nextTick();

        const section = document.body.querySelector('[data-transformations]');
        // The trailing convert is the delivered format, not a listed step.
        expect([...section!.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['drop customer.email']);
        expect(section!.querySelector('.note')!.textContent).toMatch(/JSON\s+Avro \(orders-value\)/);
        wrapper.unmount();
    });
});

describe('TopicDrawer flows tab', () => {
    const invoices: Topic = { ...virtualTopic, name: 'invoices' };
    let wrapper: ReturnType<typeof mountDrawer>;

    function mountDrawer() {
        return mount(TopicDrawer, {
            props: { open: true, topic: virtualTopic, topics: [virtualTopic, invoices] },
            attachTo: document.body,
        });
    }

    async function settle() {
        await flushPromises();
        await vi.dynamicImportSettled();
        await flushPromises();
    }

    const tabs = () => [...document.body.querySelectorAll<HTMLElement>('[role="tab"]')];
    const selectedTab = () => tabs().find((tab) => tab.getAttribute('aria-selected') === 'true')?.textContent?.trim();
    const flowsTab = () => document.body.querySelector('[data-flows-tab]');
    const drawer = () => document.body.querySelector('[role="dialog"]')!;

    /// reka-ui activates a tab on mouse down.
    async function activate(label: string) {
        tabs().find((tab) => tab.textContent?.trim() === label)!
            .dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
        await settle();
    }

    beforeEach(() => {
        mocks.state = 'on';
    });

    afterEach(() => {
        wrapper.unmount();
        mocks.state = 'off';
    });

    it.each(['off', 'loading'] as const)('has no tabs while the module state is %s', async (state) => {
        mocks.state = state;

        wrapper = mountDrawer();
        await settle();

        expect(tabs()).toEqual([]);
        expect(flowsTab()).toBeNull();
        expect(document.body.textContent).toContain('Metadata');
    });

    it('opens on the details and shows the flows of the topic, wider, while that tab is active', async () => {
        // given
        wrapper = mountDrawer();
        await settle();
        expect(tabs().map((tab) => tab.textContent?.trim())).toEqual(['Details', 'Flows']);
        expect(selectedTab()).toBe('Details');
        expect(document.body.textContent).toContain('Metadata');
        expect(flowsTab()).toBeNull();
        expect(drawer().hasAttribute('data-wide')).toBe(false);

        // when
        await activate('Flows');

        // then
        expect(flowsTab()?.textContent).toBe('orders');
        expect(drawer().hasAttribute('data-wide')).toBe(true);

        // and back
        await activate('Details');
        expect(flowsTab()).toBeNull();
        expect(drawer().hasAttribute('data-wide')).toBe(false);
    });

    it.each([
        ['another topic is opened', async () => wrapper.setProps({ topic: invoices })],
        ['the drawer is opened again', async () => {
            await wrapper.setProps({ open: false });
            await settle();
            await wrapper.setProps({ open: true });
        }],
    ])('starts on the details again when %s', async (_when, change) => {
        wrapper = mountDrawer();
        await settle();
        await activate('Flows');

        await change();
        await settle();

        expect(selectedTab()).toBe('Details');
        expect(flowsTab()).toBeNull();
    });
});
