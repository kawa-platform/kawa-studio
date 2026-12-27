import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';
import { ApiError } from '@/api/error';
import type { FlowGraphView } from '@/api/types';
import FlowsPage from './FlowsPage.vue';
import { SCENARIO, summary } from './lib/graph.fixtures';

/// The page with its real queries, to see what stays while another window loads.
const mocks = vi.hoisted(() => ({ getFlowGraph: vi.fn(), getFlowSummary: vi.fn() }));

vi.mock('@/api/api', () => ({ useApi: () => mocks }));
vi.mock('@/pages/modules/queries', async () => {
    const { computed } = await import('vue');
    return { useModuleState: () => computed(() => 'on') };
});

let client: QueryClient;

beforeEach(() => {
    client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
    mocks.getFlowGraph.mockReset().mockResolvedValue(SCENARIO);
    mocks.getFlowSummary.mockReset().mockResolvedValue(summary());
});

afterEach(() => client.clear());

async function mountPage() {
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [{ path: '/flows', component: { render: () => null } }],
    });
    await router.push('/flows');
    const wrapper = mount(FlowsPage, {
        attachTo: document.body,
        global: { plugins: [router, [VueQueryPlugin, { queryClient: client }]] },
    });
    await flushPromises();
    await wrapper.get('[data-filter="no-reader"]').trigger('mousedown', { button: 0 });
    await wrapper.get('input[aria-label="Filter by name"]').setValue('orders');
    return wrapper;
}

type Page = Awaited<ReturnType<typeof mountPage>>;

async function chooseWindow(wrapper: Page) {
    const select = wrapper.get('select[aria-label="Time window"]');
    (select.element as HTMLSelectElement).focus();
    await select.setValue('24h');
    await flushPromises();
}

describe('FlowsPage while another window loads', () => {
    it('keeps the tab, the search text and the focus', async () => {
        const wrapper = await mountPage();
        const select = wrapper.get('select[aria-label="Time window"]').element;
        let arrive!: (graph: FlowGraphView) => void;
        mocks.getFlowGraph.mockReturnValue(new Promise<FlowGraphView>((resolve) => { arrive = resolve; }));

        const kept = () => {
            expect(wrapper.find('[data-state="loading"]').exists()).toBe(false);
            expect(wrapper.get('[data-filter="no-reader"]').attributes('aria-selected')).toBe('true');
            expect((wrapper.get('input[aria-label="Filter by name"]').element as HTMLInputElement).value).toBe('orders');
            expect(document.activeElement).toBe(select);
        };
        await chooseWindow(wrapper);
        expect(mocks.getFlowGraph).toHaveBeenLastCalledWith({ window: '24h' });
        kept();

        arrive({ ...SCENARIO });
        await flushPromises();
        kept();
        wrapper.unmount();
    });

    it.each([
        ['500', 'error'],
        ['404', 'off'],
    ])('drops what was shown when the new window fails with a %s', async (code, state) => {
        const wrapper = await mountPage();
        mocks.getFlowGraph.mockRejectedValue(new ApiError(code, 'boom'));

        await chooseWindow(wrapper);

        await vi.waitFor(() => expect(wrapper.find(`[data-state="${state}"]`).exists()).toBe(true));
        expect(wrapper.findAll('tr[data-item]')).toEqual([]);
        wrapper.unmount();
    });
});
