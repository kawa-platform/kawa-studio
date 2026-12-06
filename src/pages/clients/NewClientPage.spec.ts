import {mount} from '@vue/test-utils';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import NewClientPage from './NewClientPage.vue';

const mocks = vi.hoisted(() => ({
    createClient: vi.fn(),
    groups: vi.fn(),
    push: vi.fn(),
}));

vi.mock('@/api/api', () => ({
    useApi: () => ({}),
}));

vi.mock('./queries', () => ({
    useCreateClient: () => ({mutateAsync: mocks.createClient, isPending: false}),
}));

vi.mock('../rbac/queries', () => ({
    useRbacGroups: mocks.groups,
}));

vi.mock('vue-router', () => ({
    useRouter: () => ({push: mocks.push}),
}));

function mountPage() {
    return mount(NewClientPage);
}

describe('NewClientPage', () => {
    beforeEach(() => {
        mocks.createClient.mockReset().mockResolvedValue(undefined);
        mocks.groups.mockReset().mockReturnValue({
            data: {value: [
                {name: 'producers', clients: [], roles: []},
                {name: 'admins', clients: [], roles: []},
            ]},
            error: {value: null},
            isPending: {value: false},
        });
        mocks.push.mockReset();
    });

    it('creates the client without any group membership', async () => {
        // given
        const wrapper = mountPage();
        await wrapper.get('#username').setValue('alice');
        await wrapper.get('#password').setValue('a-password-long-enough');

        // when
        await wrapper.get('button.btn-primary').trigger('click');

        // then
        expect(mocks.createClient).toHaveBeenCalledTimes(1);
        const {username, req} = mocks.createClient.mock.calls[0]![0];
        expect(username).toBe('alice');
        expect(req).toMatchObject({mechanism: 'PLAIN', password: 'a-password-long-enough'});
        expect(req).not.toHaveProperty('groups');
    });

    it('offers no group selection', () => {
        // when
        const wrapper = mountPage();

        // then
        expect(wrapper.find('.chip-input').exists()).toBe(false);
        expect(wrapper.text()).not.toMatch(/group/i);
    });
});
