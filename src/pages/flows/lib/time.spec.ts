import { describe, expect, it } from 'vitest';
import { formatAgo } from './time';

const NOW = '2026-12-25T10:00:00.000Z';
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const before = (ms: number) => new Date(Date.parse(NOW) - ms).toISOString();

describe('formatAgo', () => {
    it.each([
        ['now', 0, 'just now'],
        ['just under a minute', MINUTE - 1, 'just now'],
        ['a minute', MINUTE, '1 min ago'],
        ['just under 2 minutes', 2 * MINUTE - 1, '1 min ago'],
        ['just under an hour', HOUR - 1, '59 min ago'],
        ['an hour', HOUR, '1 h ago'],
        ['just under 2 hours', 2 * HOUR - 1, '1 h ago'],
        ['just under a day', DAY - 1, '23 h ago'],
        ['a day', DAY, '1 d ago'],
        ['just under 2 days', 2 * DAY - 1, '1 d ago'],
        ['40 days', 40 * DAY, '40 d ago'],
        ['later than now', -5 * MINUTE, 'just now'],
    ])('tells %s', (_what, ms, text) => {
        expect(formatAgo(before(ms), NOW)).toBe(text);
    });

    it('is a dash without a timestamp', () => {
        expect(formatAgo(undefined, NOW)).toBe('—');
    });
});
