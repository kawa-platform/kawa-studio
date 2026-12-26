import { formatBytes, formatCount } from '@/lib/topics';
import type { DrawnEdge } from './graph';

export type RateUnit = 'records' | 'bytes';

export type EdgeLook = { width: number; label: string };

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

export function edgeLook(edge: DrawnEdge, max: number): EdgeLook {
    const group = edge.kind === 'reads' ? edge.group : undefined;
    return {
        width: strokeWidth(edge.bytesPerSec, max),
        label: [formatRate(edge.bytesPerSec, 'bytes'), group].filter(Boolean).join(' · '),
    };
}
