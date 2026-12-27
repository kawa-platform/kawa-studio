import { flushPromises, mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import { useFlowView, windowLabel, WINDOWS } from './useFlowView';

const ORDERS = 'topic:default:orders';
const INVOICES = 'topic:default:invoices';
const BILLING = 'app:default:billing:billing';

async function viewAt(url: string) {
    const page = { render: () => null };
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/flows', component: page }] });
    await router.push(url);
    let view!: ReturnType<typeof useFlowView>;
    mount(defineComponent({
        setup() {
            view = useFlowView();
            return () => h('div');
        },
    }), { global: { plugins: [router] } });
    return { view, router };
}

const values = (view: ReturnType<typeof useFlowView>) =>
    Object.fromEntries(Object.entries(view)
        .flatMap(([key, member]) => (typeof member === 'function' ? [] : [[key, member.value]])));

const DEFAULTS = { window: '1h', cluster: '', shown: [], view: 'direct' };

/// The URL's query, read the way a shared link would be.
const urlOf = (router: Awaited<ReturnType<typeof viewAt>>['router']) => {
    const query = new URL(router.currentRoute.value.fullPath, 'http://studio').searchParams;
    return { window: query.get('window'), cluster: query.get('cluster'), show: query.getAll('show'), view: query.get('view') };
};

describe('WINDOWS', () => {
    it('names each window in words', () => {
        expect(WINDOWS).toEqual([
            { value: '15m', label: 'Last 15 minutes' },
            { value: '1h', label: 'Last hour' },
            { value: '24h', label: 'Last 24 hours' },
            { value: '7d', label: 'Last 7 days' },
            { value: '30d', label: 'Last 30 days' },
        ]);
        expect(WINDOWS.map((w) => windowLabel(w.value))).toEqual(WINDOWS.map((w) => w.label));
    });
});

describe('useFlowView', () => {
    it('has its defaults on a bare URL, and for an unknown window', async () => {
        expect(values((await viewAt('/flows')).view)).toEqual(DEFAULTS);
        expect(values((await viewAt('/flows?window=2h')).view)).toEqual(DEFAULTS);
    });

    it('reads the view from the URL', async () => {
        const { view } = await viewAt(`/flows?window=7d&cluster=eu&show=${ORDERS}&show=${BILLING}&view=downstream`);

        expect(values(view)).toEqual({ window: '7d', cluster: 'eu', shown: [ORDERS, BILLING], view: 'downstream' });
    });

    it.each(['view=direct', 'view=sideways', `follow=${ORDERS}`])('is direct for %s', async (query) => {
        const { view } = await viewAt(`/flows?show=${ORDERS}&${query}`);

        expect(values(view)).toEqual({ ...DEFAULTS, shown: [ORDERS] });
    });

    it('lists a single shown id, and each repeated one once, in order', async () => {
        expect((await viewAt(`/flows?show=${ORDERS}`)).view.shown.value).toEqual([ORDERS]);
        expect((await viewAt(`/flows?show=${BILLING}&show=${ORDERS}&show=${BILLING}`)).view.shown.value)
            .toEqual([BILLING, ORDERS]);
    });

    it('replaces the URL for the window and cluster, keeping the chips and leaving defaults out', async () => {
        const { view, router } = await viewAt(`/flows?show=${ORDERS}`);
        const push = vi.spyOn(router, 'push');

        view.window.value = '24h';
        await flushPromises();
        view.cluster.value = 'eu';
        await flushPromises();
        expect(urlOf(router)).toEqual({ window: '24h', cluster: 'eu', show: [ORDERS], view: null });
        expect(push).not.toHaveBeenCalled();

        view.window.value = '1h';
        await flushPromises();
        view.cluster.value = '';
        await flushPromises();
        expect(urlOf(router)).toEqual({ window: null, cluster: null, show: [ORDERS], view: null });
    });

    const START = `/flows?window=7d&cluster=eu&show=${ORDERS}&show=${BILLING}&view=downstream`;

    it.each([
        ['add', (view: ReturnType<typeof useFlowView>) => view.add(INVOICES), [ORDERS, BILLING, INVOICES], 'downstream'],
        ['remove', (view: ReturnType<typeof useFlowView>) => view.remove(BILLING), [ORDERS], 'downstream'],
        ['clear', (view: ReturnType<typeof useFlowView>) => view.clear(), [], null],
        ['setView', (view: ReturnType<typeof useFlowView>) => view.setView('direct'), [ORDERS, BILLING], null],
    ])('adds one history entry on %s, keeping window and cluster', async (_action, act, show, expected) => {
        // given
        const { view, router } = await viewAt(START);
        const push = vi.spyOn(router, 'push');

        // when
        act(view);
        await flushPromises();

        // then
        expect(urlOf(router)).toEqual({ window: '7d', cluster: 'eu', show, view: expected });
        expect(view.shown.value).toEqual(show);
        expect(view.view.value).toBe(expected ?? 'direct');
        expect(push).toHaveBeenCalledTimes(1);

        // and back
        router.back();
        await flushPromises();
        expect(urlOf(router)).toEqual({ window: '7d', cluster: 'eu', show: [ORDERS, BILLING], view: 'downstream' });
    });

    it('pushes the downstream view, keeping the chips', async () => {
        const { view, router } = await viewAt(`/flows?show=${ORDERS}`);
        const push = vi.spyOn(router, 'push');

        view.setView('downstream');
        await flushPromises();

        expect(urlOf(router)).toMatchObject({ show: [ORDERS], view: 'downstream' });
        expect(view.view.value).toBe('downstream');
        expect(push).toHaveBeenCalledTimes(1);
    });

    it.each([
        ['direct', `/flows?show=${ORDERS}`],
        ['downstream', `/flows?show=${ORDERS}&view=downstream`],
    ] as const)('pushes nothing when the view is %s already', async (current, url) => {
        const { view, router } = await viewAt(url);
        const push = vi.spyOn(router, 'push');

        view.setView(current);
        await flushPromises();

        expect(push).not.toHaveBeenCalled();
    });

    it('does nothing when adding what is already shown', async () => {
        const { view, router } = await viewAt(`/flows?show=${ORDERS}`);
        const push = vi.spyOn(router, 'push');

        view.add(ORDERS);
        await flushPromises();

        expect(push).not.toHaveBeenCalled();
        expect(view.shown.value).toEqual([ORDERS]);
    });
});
