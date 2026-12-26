export type RetentionUnit = 'm' | 'h' | 'd';

const MINUTES: Record<RetentionUnit, number> = { m: 1, h: 60, d: 24 * 60 };

/// Reads a retention such as `30d`; null unless it is a positive whole number followed by a unit.
export function parseRetention(value: string): { amount: number; unit: RetentionUnit } | null {
    const match = /^([1-9][0-9]*)([mhd])$/.exec(value);
    return match ? { amount: Number(match[1]), unit: match[2] as RetentionUnit } : null;
}

/// Whether `next` keeps flows for less time than `current`, whatever units the two are written in.
export function isShorter(next: string, current: string): boolean {
    const a = parseRetention(next);
    const b = parseRetention(current);
    return !!a && !!b && a.amount * MINUTES[a.unit] < b.amount * MINUTES[b.unit];
}
