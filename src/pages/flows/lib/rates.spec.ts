import { describe, expect, it } from 'vitest';
import { edgeKey, type DrawnEdge } from './graph';
import { edgeLook, formatRate, strokeWidth } from './rates';
import { BILLING_LINEAGE, BILLING_READS, CHECKOUT_WRITES, INFERRED_LINEAGE, UNKNOWN_READS } from './graph.fixtures';
import type { FlowEdgeView } from '@/api/types';

const drawn = (edge: FlowEdgeView, idle = false): DrawnEdge => ({ ...edge, key: edgeKey(edge), idle });

describe('formatRate', () => {
    it.each([
        [0, 'records', '0/s'],
        [0.4, 'records', '<1/s'],
        [812.4, 'records', '812/s'],
        [2100, 'records', '2.1k/s'],
        [0, 'bytes', '0 B/s'],
        [530112, 'bytes', '530 kB/s'],
    ] as const)('writes %s %s as %s', (value, unit, expected) => {
        expect(formatRate(value, unit)).toBe(expected);
    });
});

describe('strokeWidth', () => {
    it('grows logarithmically from 1.5 to 8 at the largest rate', () => {
        expect(strokeWidth(0, 9999)).toBe(1.5);
        expect(strokeWidth(5, 0)).toBe(1.5);
        expect(strokeWidth(9999, 9999)).toBeCloseTo(8);
        expect(strokeWidth(99, 9999)).toBeCloseTo(4.75);
    });
});

describe('edgeLook', () => {
    it('draws writes solid, as thick as the rate in the chosen unit', () => {
        expect(edgeLook(drawn(CHECKOUT_WRITES), 'records', 2100)).toEqual({ line: 'solid', width: 8, label: '2.1k/s' });
        expect(edgeLook(drawn(CHECKOUT_WRITES), 'bytes', 530112)).toEqual({ line: 'solid', width: 8, label: '530 kB/s' });
    });

    it('labels reads with their group, if they have one', () => {
        expect(edgeLook(drawn(BILLING_READS), 'records', 2000).label).toBe('2k/s · billing');
        expect(edgeLook(drawn(UNKNOWN_READS), 'records', 2000).label).toBe('100/s');
    });

    it.each([
        ['transaction', BILLING_LINEAGE, 'double', 'EOS'],
        ['inferred', INFERRED_LINEAGE, 'dotted', 'inferred'],
    ])('draws %s lineage thin and without a rate', (_basis, edge, line, label) => {
        expect(edgeLook(drawn(edge), 'records', 2100)).toEqual({ line, width: 1.5, label });
    });

    it('leaves the rate off idle edges', () => {
        expect(edgeLook(drawn(BILLING_READS, true), 'records', 2000).label).toBe('billing');
        expect(edgeLook(drawn(CHECKOUT_WRITES, true), 'records', 2100).label).toBe('');
    });
});
