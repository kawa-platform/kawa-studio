import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import FlowSearch from './FlowSearch.vue';
import type { Item } from '../lib/chips';

const ITEMS: Item[] = [
    { id: 'topic:default:orders', kind: 'topic', name: 'orders' },
    { id: 'app:default:shop:order-svc', kind: 'application', name: 'order-svc', principal: 'shop' },
    { id: 'principal:shop', kind: 'principal', name: 'shop' },
];

const mountSearch = (items: Item[] = ITEMS) => mount(FlowSearch, { props: { items } });

type Search = ReturnType<typeof mountSearch>;

const input = (wrapper: Search) => wrapper.get('input[aria-label="Add to canvas"]');
const value = (wrapper: Search) => (input(wrapper).element as HTMLInputElement).value;
const results = (wrapper: Search) => wrapper.findAll('button[data-result]');
const type = (wrapper: Search, query: string) => input(wrapper).setValue(query);

async function press(wrapper: Search, key: 'Enter' | 'Escape') {
    await input(wrapper).trigger('keydown', { key });
    await input(wrapper).trigger('keyup', { key });
}

describe('FlowSearch', () => {
    it('asks for what to add and shows nothing before a query', () => {
        const wrapper = mountSearch();

        expect(input(wrapper).attributes('placeholder')).toBe('Add a topic, application or principal…');
        expect(results(wrapper)).toEqual([]);
        expect(wrapper.find('[data-no-result]').exists()).toBe(false);
    });

    it('lists matches with name, kind and the principal of an application', async () => {
        const wrapper = mountSearch();

        await type(wrapper, 'order');
        const [service, orders] = results(wrapper).map((result) => result.text());

        expect(results(wrapper)).toHaveLength(2);
        for (const part of ['order-svc', 'application', 'shop']) expect(service).toContain(part);
        for (const part of ['orders', 'topic']) expect(orders).toContain(part);

        await type(wrapper, 'shop');
        expect(results(wrapper).some((result) => result.text().includes('principal'))).toBe(true);
    });

    it('adds a clicked result and clears the query', async () => {
        const wrapper = mountSearch();
        await type(wrapper, 'order');

        await results(wrapper)[1]!.trigger('click');

        expect(wrapper.emitted('add')).toEqual([['topic:default:orders']]);
        expect(value(wrapper)).toBe('');
        expect(results(wrapper)).toEqual([]);
    });

    it('adds the first result on Enter and clears the query', async () => {
        const wrapper = mountSearch();
        await type(wrapper, 'order');

        await press(wrapper, 'Enter');

        expect(wrapper.emitted('add')).toEqual([['app:default:shop:order-svc']]);
        expect(value(wrapper)).toBe('');
    });

    it('clears the query on Escape without adding', async () => {
        const wrapper = mountSearch();
        await type(wrapper, 'order');

        await press(wrapper, 'Escape');

        expect(value(wrapper)).toBe('');
        expect(wrapper.emitted('add')).toBeUndefined();
    });

    it('shows 20 results and says how many more there are', async () => {
        const wrapper = mountSearch(Array.from({ length: 25 }, (_, i): Item => (
            { id: `topic:default:t${i}`, kind: 'topic', name: `t${i}` })));

        await type(wrapper, 't');

        expect(results(wrapper)).toHaveLength(20);
        expect(wrapper.get('[data-more]').text()).toBe('5 more, type more to narrow it down');
    });

    it('says when nothing matches, and adds nothing on Enter', async () => {
        const wrapper = mountSearch();

        await type(wrapper, 'nothing');
        await press(wrapper, 'Enter');

        expect(wrapper.get('[data-no-result]').text()).toBe('Nothing with traffic matches');
        expect(results(wrapper)).toEqual([]);
        expect(wrapper.emitted('add')).toBeUndefined();
    });
});
