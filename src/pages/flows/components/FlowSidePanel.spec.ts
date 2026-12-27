import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import FlowSidePanel from './FlowSidePanel.vue';
import { edgeKey, UNNAMED_HINT, type NodeDetails } from '../lib/graph';
import { BILLING_READS, CHECKOUT, CHECKOUT_WRITES, ORDERS } from '../lib/graph.fixtures';

const details: NodeDetails = {
    node: { ...ORDERS, badges: [] },
    principals: ['billing', 'checkout'],
    clientIds: ['checkout-svc-1', 'checkout-svc-2'],
    groups: ['billing'],
    firstSeen: CHECKOUT_WRITES.firstSeen,
    lastSeen: CHECKOUT_WRITES.lastSeen,
    edges: [CHECKOUT_WRITES, BILLING_READS].map((edge) => ({ ...edge, key: edgeKey(edge) })),
};

const mountPanel = () => mount(FlowSidePanel, { props: { details } });

/// The row of the edge whose other end is named so.
const rowOf = (wrapper: ReturnType<typeof mountPanel>, name: string) =>
    wrapper.findAll('[data-edge]').find((row) => row.get('button').text().includes(name))!;

describe('FlowSidePanel', () => {
    it('lists who uses the node and when it was seen, without rates', () => {
        const wrapper = mountPanel();
        const text = wrapper.get('aside[data-node-panel]').text();

        for (const expected of ['billing', 'checkout', 'checkout-svc-1', 'checkout-svc-2']) {
            expect(text).toContain(expected);
        }
        expect(wrapper.findAll('dt').map((term) => term.text()))
            .toEqual(['Principals', 'Client ids', 'Consumer groups', 'First seen', 'Last seen']);
        expect(text).not.toMatch(/\/s\b/);
    });

    it('puts the actions it is given under the header', () => {
        const wrapper = mount(FlowSidePanel, {
            props: { details },
            slots: { actions: '<button data-action>Act</button>' },
        });

        const action = wrapper.get('[data-node-panel] button[data-action]').element;
        const follows = (first: Element, second: Element) =>
            !!(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
        expect(follows(wrapper.get('header').element, action)).toBe(true);
        expect(wrapper.get('header').element.contains(action)).toBe(false);
        expect(follows(action, wrapper.get('dl').element)).toBe(true);
    });

    it('explains an unnamed client between the header and the actions, and no other node', () => {
        expect(mountPanel().find('[data-hint]').exists()).toBe(false);

        const wrapper = mount(FlowSidePanel, {
            props: { details: { ...details, node: { ...details.node, unidentified: true } } },
            slots: { actions: '<button data-action>Act</button>' },
        });

        const hint = wrapper.get('[data-hint]');
        expect(hint.text()).toBe(UNNAMED_HINT);
        expect(wrapper.get('header').element.nextElementSibling).toBe(hint.element);
        expect(hint.element.nextElementSibling?.querySelector('[data-action]')).not.toBeNull();
    });

    it('has a row per edge with the other node, its group and when it was seen', () => {
        const wrapper = mountPanel();
        const checkout = rowOf(wrapper, CHECKOUT.label).text();
        const billing = rowOf(wrapper, 'billing').text();

        expect(wrapper.findAll('[data-edge]')).toHaveLength(2);
        expect(billing).toContain('consumer group billing');
        expect(checkout).not.toContain('consumer group');
        for (const row of [checkout, billing]) {
            expect(row).toContain('first ');
            expect(row).toContain('last ');
            expect(row).not.toMatch(/\/s\b/);
        }
    });

    it('says when the consumer group of a read is not known', () => {
        const read = { ...BILLING_READS, group: undefined };
        const wrapper = mount(FlowSidePanel, {
            props: { details: { ...details, edges: [{ ...read, key: edgeKey(read) }] } },
        });

        expect(wrapper.get('[data-edge]').text()).toContain('consumer group not known');
    });

    it('selects the node at the other end and closes', async () => {
        const wrapper = mountPanel();

        await rowOf(wrapper, CHECKOUT.label).get('button').trigger('click');
        await wrapper.get('button[aria-label="Close"]').trigger('click');

        expect(wrapper.emitted('select')).toEqual([[CHECKOUT.id]]);
        expect(wrapper.emitted('close')).toHaveLength(1);
    });
});
