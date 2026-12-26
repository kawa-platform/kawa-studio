import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import FlowSidePanel from './FlowSidePanel.vue';
import { edgeKey, type NodeDetails } from '../lib/graph';
import { BILLING_READS, CHECKOUT, CHECKOUT_WRITES, ORDERS } from '../lib/graph.fixtures';

const details: NodeDetails = {
    node: { ...ORDERS, idle: false, badges: [] },
    principals: ['billing', 'checkout'],
    clientIds: ['checkout-svc-1', 'checkout-svc-2'],
    groups: ['billing'],
    firstSeen: CHECKOUT_WRITES.firstSeen,
    lastSeen: CHECKOUT_WRITES.lastSeen,
    written: { recordsPerSec: 2100, bytesPerSec: 530112 },
    read: { recordsPerSec: 812, bytesPerSec: 7000 },
    edges: [CHECKOUT_WRITES, BILLING_READS].map((edge) => ({ ...edge, key: edgeKey(edge), idle: false })),
};

const mountPanel = () => mount(FlowSidePanel, { props: { details } });

/// The row of the edge whose other end is named so.
const rowOf = (wrapper: ReturnType<typeof mountPanel>, name: string) =>
    wrapper.findAll('[data-edge]').find((row) => row.get('button').text().includes(name))!;

describe('FlowSidePanel', () => {
    it('lists who uses the node and its rates in both units', () => {
        const text = mountPanel().get('aside[data-node-panel]').text();

        for (const expected of [
            'billing', 'checkout', 'checkout-svc-1', 'checkout-svc-2',
            '2.1k/s', '530 kB/s', '812/s', '7.0 kB/s',
        ]) {
            expect(text).toContain(expected);
        }
    });

    it('has a row per edge with the other node, its rates and group', () => {
        const wrapper = mountPanel();
        const checkout = rowOf(wrapper, CHECKOUT.label).text();
        const billing = rowOf(wrapper, 'billing').text();

        expect(wrapper.findAll('[data-edge]')).toHaveLength(2);
        expect(checkout).toContain('2.1k/s');
        expect(checkout).toContain('530 kB/s');
        expect(billing).toContain('2k/s');
        expect(billing).toContain('500 kB/s');
        expect(billing).toContain('billing');
    });

    it('selects the node at the other end and closes', async () => {
        const wrapper = mountPanel();

        await rowOf(wrapper, CHECKOUT.label).get('button').trigger('click');
        await wrapper.get('button[aria-label="Close"]').trigger('click');

        expect(wrapper.emitted('select')).toEqual([[CHECKOUT.id]]);
        expect(wrapper.emitted('close')).toHaveLength(1);
    });
});
