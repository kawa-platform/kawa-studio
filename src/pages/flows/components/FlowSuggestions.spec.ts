import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import type { FlowSummaryView } from '@/api/types';
import FlowSuggestions from './FlowSuggestions.vue';
import { toDrawnGraph, UNNAMED_HINT } from '../lib/graph';
import {
    ANALYTICS, BILLING, CHECKOUT, EMAIL, EU_ORDERS, graph, INVOICES, LEGACY, ORDERS, ORDERS_V1, SCENARIO, summary,
    topic, UNKNOWN,
} from '../lib/graph.fixtures';

const NOW = '2026-12-25T12:00:00Z';

const drawnOf = (given: Partial<FlowSummaryView> = {}, current = SCENARIO) => toDrawnGraph(current, summary(given));

const mountSuggestions = (drawn = drawnOf()) => mount(FlowSuggestions, { props: { graph: drawn, now: NOW } });

type Suggestions = ReturnType<typeof mountSuggestions>;

const filters = (wrapper: Suggestions) => wrapper.findAll('[data-filter]');
const filterIds = (wrapper: Suggestions) => filters(wrapper).map((f) => f.attributes('data-filter'));
const pressed = (wrapper: Suggestions) => filters(wrapper)
    .filter((f) => f.attributes('aria-selected') === 'true').map((f) => f.attributes('data-filter'));
const choose = (wrapper: Suggestions, filter: string) =>
    wrapper.get(`[data-filter="${filter}"]`).trigger('mousedown', { button: 0 });
const items = (wrapper: Suggestions) => wrapper.findAll('tr[data-item]');
const search = (wrapper: Suggestions, query: string) => wrapper.get('input[aria-label="Filter by name"]').setValue(query);
const count = (wrapper: Suggestions) => wrapper.get('.count').text();

/// The ids of the rows, in order, as a click on each one gives them.
async function rowIds(wrapper: Suggestions) {
    const before = wrapper.emitted('add')?.length ?? 0;
    for (const item of items(wrapper)) await item.trigger('click');
    return (wrapper.emitted('add') ?? []).slice(before).map((args) => (args as string[])[0]);
}

/// Fifty-two topics nobody reads and three others.
const MANY = Array.from({ length: 55 }, (_, i) => topic(`t${String(i).padStart(2, '0')}`));
const many = () => drawnOf(
    { topicsWithoutReader: MANY.slice(0, 52).map((t) => t.id) },
    graph(MANY, []),
);

describe('FlowSuggestions', () => {
    it('lists every node in one list, newest first, and adds the clicked one', async () => {
        const wrapper = mountSuggestions();

        expect(wrapper.find('[data-list]').exists()).toBe(false);
        expect(await rowIds(wrapper)).toEqual([
            UNKNOWN, ORDERS, ANALYTICS, BILLING, CHECKOUT, EMAIL, EU_ORDERS, INVOICES, LEGACY, ORDERS_V1,
        ].map((node) => node.id));
        expect(wrapper.find('button[data-all]').exists()).toBe(false);
    });

    it('says what each row is, what it connects to and how long ago it was active', () => {
        const wrapper = mountSuggestions();

        expect(wrapper.findAll('th').map((th) => th.text())).toEqual(['Name', 'Type', 'Connections', 'Last active']);
        const cells = items(wrapper)[1]!.findAll('td');
        expect(cells.map((cell) => cell.text())).toEqual(['orders', 'physical topic', '1 writer · 2 readers', '1 h ago']);
        expect(cells[3]!.attributes('title')).toBeTruthy();
    });

    it('tags each type', () => {
        const tags = items(mountSuggestions()).map((row) => {
            const tag = row.get('.tag');
            return `${tag.text()}: ${tag.classes().find((name) => name.startsWith('tag-'))}`;
        });

        expect(new Set(tags)).toEqual(new Set([
            'physical topic: tag-neutral', 'virtual topic: tag-accent', 'application: tag-outline',
            'unnamed client: tag-brand',
        ]));
    });

    it('explains an unnamed client on its tag and above the table of its tab', async () => {
        const wrapper = mountSuggestions();
        const titles = items(wrapper).map((row) => row.get('.tag').attributes('title')).filter(Boolean);
        expect(titles).toEqual([UNNAMED_HINT]);
        expect(wrapper.find('[data-hint]').exists()).toBe(false);

        await choose(wrapper, 'unidentified');
        expect(wrapper.get('[data-hint]').text()).toBe(UNNAMED_HINT);
        const after = wrapper.get('.controls').element.nextElementSibling;
        expect(after).toBe(wrapper.get('[data-hint]').element);

        await choose(wrapper, 'no-reader');
        expect(wrapper.find('[data-hint]').exists()).toBe(false);
    });

    it('shows a dash without connections or for a row never seen', () => {
        const cells = items(mountSuggestions(drawnOf({}, graph([ORDERS], []))))[0]!.findAll('td');

        expect(cells.slice(2).map((cell) => cell.text())).toEqual(['—', '—']);
        expect(cells[3]!.attributes('title')).toBeUndefined();
    });

    it('adds a row on Enter, and can be focused', async () => {
        const wrapper = mountSuggestions();

        await items(wrapper)[1]!.trigger('keydown', { key: 'Enter' });

        expect(items(wrapper)[1]!.attributes('tabindex')).toBe('0');
        expect(wrapper.emitted('add')).toEqual([[ORDERS.id]]);
    });

    it('searches names and principals, ignoring case and surrounding space, without changing the tab counts', async () => {
        const wrapper = mountSuggestions();

        await search(wrapper, '  ORDERS-V ');
        expect(await rowIds(wrapper)).toEqual([ORDERS_V1.id]);
        expect(count(wrapper)).toBe('1 of 10 shown');
        expect(filters(wrapper)[0]!.text()).toBe('All 10');

        await search(wrapper, 'batch');
        expect(await rowIds(wrapper)).toEqual([UNKNOWN.id, LEGACY.id]);
    });

    it('searches within the chosen tab', async () => {
        const wrapper = mountSuggestions();
        await choose(wrapper, 'no-reader');

        await search(wrapper, 'batch');

        expect(items(wrapper)).toEqual([]);
        expect(count(wrapper)).toBe('0 of 1 shown');
        expect(wrapper.get('.empty h4').text()).toBe('Nothing matches “batch”');
    });

    it('puts what its slot holds on the controls row', () => {
        const wrapper = mount(FlowSuggestions, {
            props: { graph: drawnOf(), now: NOW },
            slots: { default: '<select aria-label="Scope" />' },
        });

        expect(wrapper.find('.controls select[aria-label="Scope"]').exists()).toBe(true);
    });

    it('counts the rows of each filter, with all chosen', () => {
        const wrapper = mountSuggestions(drawnOf({ topicsWithoutWriter: [INVOICES.id] }));

        expect(filters(wrapper).map((f) => [f.attributes('data-filter'), f.text()])).toEqual([
            ['all', 'All 10'],
            ['no-reader', 'Topics nobody reads 1'],
            ['no-writer', 'Topics nobody writes 1'],
            ['unidentified', 'Unnamed clients 1'],
        ]);
        expect(pressed(wrapper)).toEqual(['all']);
    });

    it('shows only the rows of the chosen filter', async () => {
        const wrapper = mountSuggestions();

        await choose(wrapper, 'no-reader');
        expect(pressed(wrapper)).toEqual(['no-reader']);
        expect(await rowIds(wrapper)).toEqual([ORDERS_V1.id]);

        await choose(wrapper, 'unidentified');
        expect(await rowIds(wrapper)).toEqual([UNKNOWN.id]);

        await choose(wrapper, 'all');
        expect(items(wrapper)).toHaveLength(10);
    });

    it('leaves out a filter without rows', () => {
        expect(filterIds(mountSuggestions())).toEqual(['all', 'no-reader', 'unidentified']);
    });

    it('has no filters at all without findings', () => {
        const wrapper = mountSuggestions(drawnOf(
            { topicsWithoutReader: [] },
            graph([ORDERS, INVOICES], []),
        ));

        expect(filters(wrapper)).toEqual([]);
        expect(items(wrapper)).toHaveLength(2);
        expect(count(wrapper)).toBe('2 of 2 shown');
    });

    it('goes back to all when the chosen filter disappears', async () => {
        const wrapper = mountSuggestions();
        await choose(wrapper, 'no-reader');

        await wrapper.setProps({ graph: drawnOf({ topicsWithoutReader: [] }) });

        expect(pressed(wrapper)).toEqual(['all']);
        expect(items(wrapper)).toHaveLength(10);
    });

    it('shows 50 rows until all are asked for, again for each tab and search', async () => {
        const wrapper = mountSuggestions(many());
        const all = () => wrapper.get('button[data-all]');
        expect(items(wrapper)).toHaveLength(50);
        expect(count(wrapper)).toBe('50 of 55 shown');
        expect(all().text()).toBe('Show all 55');

        await all().trigger('click');
        expect(items(wrapper)).toHaveLength(55);
        expect(wrapper.find('button[data-all]').exists()).toBe(false);

        await choose(wrapper, 'no-reader');
        expect(items(wrapper)).toHaveLength(50);
        expect(all().text()).toBe('Show all 52');

        await all().trigger('click');
        await search(wrapper, 't');
        expect(items(wrapper)).toHaveLength(50);
        expect(all().text()).toBe('Show all 52');
    });
});
