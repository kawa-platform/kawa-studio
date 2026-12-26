import { mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ModuleDisabledBanner from './ModuleDisabledBanner.vue';

const mocks = vi.hoisted(() => ({
    disabled: [] as string[],
    meta: {} as Record<string, unknown>,
}));

vi.mock('@/pages/modules/queries', async () => {
    const { computed } = await import('vue');
    return { useDisabledModules: () => computed(() => new Set(mocks.disabled)) };
});

vi.mock('vue-router', () => ({
    useRoute: () => ({ meta: mocks.meta }),
}));

function mountBanner() {
    return mount(ModuleDisabledBanner, { global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } } });
}

describe('ModuleDisabledBanner', () => {
    beforeEach(() => {
        mocks.disabled = [];
        mocks.meta = {};
    });

    it('tells that the page belongs to a disabled module and edits have no effect', () => {
        mocks.disabled = ['governance'];
        mocks.meta = { module: 'governance' };

        const wrapper = mountBanner();

        expect(wrapper.text()).toContain('Governance is disabled.');
        expect(wrapper.text()).toContain('changes have no effect until the module is enabled');
    });

    it('tells that a disabled data flows module records and shows nothing', () => {
        // given
        mocks.disabled = ['data-flows'];
        mocks.meta = { module: 'data-flows' };

        // when
        const text = mountBanner().text();

        // then
        expect(text).toContain('Data flows is disabled.');
        expect(text).toContain('Nothing is recorded or shown until the module is enabled.');
        expect(text).not.toContain('You can still view and edit it');
    });

    it('stays hidden on a page of an enabled module', () => {
        mocks.disabled = ['governance'];
        mocks.meta = { module: 'rbac' };

        expect(mountBanner().find('.module-banner').exists()).toBe(false);
    });

    it('stays hidden on a page that belongs to no module', () => {
        mocks.disabled = ['governance'];

        expect(mountBanner().find('.module-banner').exists()).toBe(false);
    });
});
