import { describe, expect, it } from 'vitest';
import { edgeKey, type DrawnEdge } from './graph';
import { edgeLook, formatRate, strokeWidth } from './rates';
import { BILLING_READS, CHECKOUT_WRITES, UNKNOWN_READS } from './graph.fixtures';
import type { FlowEdgeView } from '@/api/types';

const drawn = (edge: FlowEdgeView): DrawnEdge => ({ ...edge, key: edgeKey(edge) });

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
    it('makes writes as thick as the bytes rate', () => {
        expect(edgeLook(drawn(CHECKOUT_WRITES), 530112)).toEqual({ width: 8, label: '530 kB/s' });
    });

    it('labels reads with their group, if they have one', () => {
        expect(edgeLook(drawn(BILLING_READS), 500000).label).toBe('500 kB/s · billing');
        expect(edgeLook(drawn(UNKNOWN_READS), 500000).label).toBe('30 kB/s');
    });
});
