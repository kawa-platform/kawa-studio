import {mount, RouterLinkStub} from '@vue/test-utils';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {ref} from 'vue';
import ClientEditorPage from './ClientEditorPage.vue';

const mocks = vi.hoisted(() => ({
    clients: vi.fn(),
    groups: vi.fn(),
    patchClient: vi.fn(),
    push: vi.fn(),
}));

vi.mock('@/api/api', () => ({}));

vi.mock('./queries', () => ({
    useClients: mocks.clients,
    usePatchClient: () => ({mutateAsync: mocks.patchClient, isPending: {value: false}}),
}));

vi.mock('../rbac/queries', () => ({
    useRbacGroups: mocks.groups,
}));

vi.mock('vue-router', () => ({
    useRoute: () => ({params: {name: 'alice'}}),
    useRouter: () => ({push: mocks.push}),
}));

function mountPage() {
    return mount(ClientEditorPage, {
        global: {
            stubs: {RouterLink: RouterLinkStub, AppToast: true},
        },
    });
}

describe('ClientEditorPage', () => {
    beforeEach(() => {
        mocks.clients.mockReset().mockReturnValue({
            data: {value: [{username: 'alice', mechanism: 'PLAIN'}]},
            error: {value: null},
            isPending: ref(false),
        });
        mocks.groups.mockReset().mockReturnValue({
            data: {value: [
                {name: 'producers', clients: ['alice'], roles: []},
                {name: 'admins', clients: [], roles: []},
            ]},
            error: {value: null},
            isPending: {value: false},
        });
        mocks.patchClient.mockReset().mockResolvedValue(undefined);
        mocks.push.mockReset();
    });

    it('saves without touching group membership', async () => {
        // given
        const wrapper = mountPage();

        // when
        await wrapper.get('form').trigger('submit');

        // then
        expect(mocks.patchClient).toHaveBeenCalledTimes(1);
        const {username, body} = mocks.patchClient.mock.calls[0]![0];
        expect(username).toBe('alice');
        expect(body).toMatchObject({mechanism: 'PLAIN'});
        expect(body).not.toHaveProperty('groups');
    });

    it('lists the groups of the client read-only, each linking to its group edit page', () => {
        // when
        const wrapper = mountPage();

        // then
        const links = wrapper.findAllComponents(RouterLinkStub);
        const groupLinks = links.filter((link) => link.text() === 'producers');
        expect(groupLinks).toHaveLength(1);
        const to = groupLinks[0]!.props('to');
        const target = typeof to === 'string' ? to.replace(/\/$/, '') : to;
        expect([
            '/rbac/groups/producers/edit',
            {name: 'rbac-group-edit', params: {name: 'producers'}},
        ]).toContainEqual(target);
        expect(links.some((link) => link.text() === 'admins')).toBe(false);
    });

    it('has no group picker and no replace-memberships hint', () => {
        // when
        const wrapper = mountPage();

        // then
        expect(wrapper.find('.chip-input').exists()).toBe(false);
        expect(wrapper.find('.remove').exists()).toBe(false);
        expect(wrapper.text()).not.toContain('replaces its current group memberships');
    });

    it('warns and blocks saving a client managed by the operator', () => {
        // given
        mocks.clients.mockReturnValue({
            data: {value: [{username: 'alice', mechanism: 'PLAIN', managedBy: { principal: 'kawa-operator' }}]},
            error: {value: null},
            isPending: ref(false),
        });

        // when
        const wrapper = mountPage();

        // then
        expect(wrapper.text()).toContain('Managed by kawa-operator, change it through Kubernetes');
        expect(wrapper.get('button[type="submit"]').attributes('disabled')).toBeDefined();
    });
});
