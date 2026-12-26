import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';
import FlowsNav from './FlowsNav.vue';

async function navAt(url: string, current: 'topology' | 'lists' | 'lineage') {
    const page = { render: () => null };
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [{ path: '/flows', component: page }, { path: '/flows/lineage', component: page }],
    });
    await router.push(url);
    const nav = mount(FlowsNav, { props: { current }, global: { plugins: [router] } }).get('nav.view-tabs[aria-label="Data flows views"]');
    return nav.findAll('a').map((link) => {
        const target = router.resolve(link.attributes('href')!);
        return { text: link.text(), path: target.path, query: target.query, on: link.classes('tab-on') };
    });
}

describe('FlowsNav', () => {
    it.each(['topology', 'lists', 'lineage'] as const)(
        'links the three views, keeping only window and inferred, with %s marked',
        async (current) => {
            const links = await navAt(
                '/flows/lineage?window=7d&inferred=false&topic=orders&principal=billing&unit=records&view=lists&focus=topic:default:a&hops=2',
                current,
            );

            const shared = { window: '7d', inferred: 'false' };
            expect(links).toEqual([
                { text: 'Topology', path: '/flows', query: { ...shared, view: 'topology' }, on: current === 'topology' },
                { text: 'Lists', path: '/flows', query: { ...shared, view: 'lists' }, on: current === 'lists' },
                { text: 'Lineage', path: '/flows/lineage', query: shared, on: current === 'lineage' },
            ]);
        },
    );
});
