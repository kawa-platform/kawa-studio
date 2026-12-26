import { formatBytes, formatCount } from '@/lib/topics';
import type { DrawnEdge } from './graph';

export type RateUnit = 'records' | 'bytes';

export type EdgeLook = { line: 'solid' | 'double' | 'dotted'; width: number; label: string };

const MIN_WIDTH = 1.5;
const MAX_WIDTH = 8;

export function formatRate(value: number, unit: RateUnit): string {
    if (unit === 'bytes') return `${formatBytes(value)}/s`;
    if (value > 0 && value < 1) return '<1/s';
    return `${formatCount(Math.round(value)).replace(' ', '')}/s`;
}

/// Logarithmic, so that a quiet flow stays visible beside a busy one.
export function strokeWidth(value: number, max: number): number {
    if (value <= 0 || max <= 0) return MIN_WIDTH;
    return MIN_WIDTH + (MAX_WIDTH - MIN_WIDTH) * Math.min(1, Math.log1p(value) / Math.log1p(max));
}

export function edgeLook(edge: DrawnEdge, unit: RateUnit, max: number): EdgeLook {
    if (edge.kind === 'lineage') {
        return edge.basis === 'transaction'
            ? { line: 'double', width: MIN_WIDTH, label: 'EOS' }
            : { line: 'dotted', width: MIN_WIDTH, label: 'inferred' };
    }
    const value = unit === 'records' ? edge.recordsPerSec : edge.bytesPerSec;
    const group = edge.kind === 'reads' ? edge.group : undefined;
    const label = edge.idle
        ? group ?? ''
        : [formatRate(value, unit), group].filter(Boolean).join(' · ');
    return { line: 'solid', width: strokeWidth(value, max), label };
}
