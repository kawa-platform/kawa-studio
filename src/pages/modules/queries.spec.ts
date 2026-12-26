import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import { useModuleState } from './queries';

const mocks = vi.hoisted(() => ({ listModules: vi.fn() }));

vi.mock('@/api/api', () => ({ useApi: () => mocks }));

async function stateOfDataFlows() {
    let state!: ReturnType<typeof useModuleState>;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    mount(defineComponent({
        setup() {
            state = useModuleState('data-flows');
            return () => h('div');
        },
    }), { global: { plugins: [[VueQueryPlugin, { queryClient: client }]] } });
    await flushPromises();
    return state.value;
}

describe('useModuleState', () => {
    beforeEach(() => {
        mocks.listModules.mockReset();
    });

    it.each([
        ['on', [{ id: 'data-flows', enabled: true, available: true }]],
        ['off', [{ id: 'data-flows', enabled: false, available: true }]],
        ['off', [{ id: 'rbac', enabled: true, available: true }]],
    ])('is %s for the reported modules %j', async (expected, modules) => {
        mocks.listModules.mockResolvedValue(modules);

        expect(await stateOfDataFlows()).toBe(expected);
    });

    it('is loading while the list loads', async () => {
        mocks.listModules.mockReturnValue(new Promise(() => undefined));

        expect(await stateOfDataFlows()).toBe('loading');
    });

    it('is on when the list cannot be read', async () => {
        mocks.listModules.mockRejectedValue(new Error('unreachable'));

        expect(await stateOfDataFlows()).toBe('on');
    });
});
