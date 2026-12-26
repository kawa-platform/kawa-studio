import { flushPromises, mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import { useFlowView } from './useFlowView';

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
    const set = async <K extends Exclude<keyof typeof view, 'open' | 'leave'>>(key: K, value: (typeof view)[K]['value']) => {
        (view[key] as { value: unknown }).value = value;
        await flushPromises();
    };
    return { view, router, set };
}

const values = (view: ReturnType<typeof useFlowView>) =>
    Object.fromEntries(Object.entries(view)
        .flatMap(([key, member]) => (typeof member === 'function' ? [] : [[key, member.value]])));

const DEFAULTS = {
    window: '1h', unit: 'bytes', inferred: true, idle: false, principal: '', prefix: '', cluster: '', topic: '',
    view: '', focus: '', hops: 1,
};

describe('useFlowView', () => {
    it('has its defaults on a bare URL, and for an unknown window or unit', async () => {
        expect(values((await viewAt('/flows')).view)).toEqual(DEFAULTS);
        expect(values((await viewAt('/flows?window=2h&unit=messages')).view)).toEqual(DEFAULTS);
    });

    it('reads the view from the URL', async () => {
        const { view } = await viewAt('/flows?window=7d&unit=records&inferred=false&idle=true&principal=billing&prefix=eu.&cluster=eu&topic=orders');

        expect(values(view)).toEqual({
            window: '7d', unit: 'records', inferred: false, idle: true, principal: 'billing', prefix: 'eu.', cluster: 'eu', topic: 'orders',
            view: '', focus: '', hops: 1,
        });
    });

    it('replaces the URL, keeping other keys and leaving defaults out', async () => {
        // given
        const { router, set } = await viewAt('/flows?focus=topic:default:orders');
        const replace = vi.spyOn(router, 'replace');
        const push = vi.spyOn(router, 'push');

        // when
        await set('window', '24h');
        await set('inferred', false);
        await set('idle', true);

        // then
        expect(router.currentRoute.value.query).toEqual({
            focus: 'topic:default:orders', window: '24h', inferred: 'false', idle: 'true',
        });
        expect(replace).toHaveBeenCalled();
        expect(push).not.toHaveBeenCalled();

        // and back to the defaults
        await set('window', '1h');
        await set('inferred', true);
        await set('idle', false);
        expect(router.currentRoute.value.query).toEqual({ focus: 'topic:default:orders' });
    });

    it('writes the starting topic to the URL and leaves an empty one out', async () => {
        const { router, set } = await viewAt('/flows');

        await set('topic', 'orders');
        expect(router.currentRoute.value.query).toEqual({ topic: 'orders' });

        await set('topic', '');
        expect(router.currentRoute.value.query).toEqual({});
    });

    it('reads the view, focus and hops from the URL', async () => {
        const { view } = await viewAt('/flows?view=lists&focus=topic:default:orders&hops=3');

        expect(values(view)).toMatchObject({ view: 'lists', focus: 'topic:default:orders', hops: 3 });
    });

    it.each(['0', '-2', '1.5', 'many'])('reads an unknown view as not chosen and %s hops as 1', async (hops) => {
        const { view } = await viewAt(`/flows?view=table&hops=${hops}`);

        expect(values(view)).toMatchObject({ view: '', hops: 1 });
    });

    it.each([
        ['open', { window: '7d', view: 'lists', focus: 'topic:default:orders' }],
        ['leave', { window: '7d', view: 'lists' }],
    ] as const)('adds one history entry on %s, so that back returns', async (action, query) => {
        // given
        const before = { window: '7d', view: 'lists', focus: 'topic:default:a', hops: '3' };
        const { view, router } = await viewAt('/flows?window=7d&view=lists&focus=topic:default:a&hops=3');
        const push = vi.spyOn(router, 'push');

        // when
        if (action === 'open') view.open('topic:default:orders');
        else view.leave();
        await flushPromises();

        // then
        expect(router.currentRoute.value.query).toEqual(query);
        expect(push).toHaveBeenCalledTimes(1);

        // and back
        router.back();
        await flushPromises();
        expect(router.currentRoute.value.query).toEqual(before);
    });
});
