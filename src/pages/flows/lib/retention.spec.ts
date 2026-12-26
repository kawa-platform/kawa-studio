import { describe, expect, it } from 'vitest';
import { isShorter, parseRetention } from './retention';

describe('parseRetention', () => {
    it.each([
        ['15m', { amount: 15, unit: 'm' }],
        ['24h', { amount: 24, unit: 'h' }],
        ['30d', { amount: 30, unit: 'd' }],
    ])('splits %s into amount and unit', (value, expected) => {
        expect(parseRetention(value)).toEqual(expected);
    });

    it.each(['', 'd', '10', '0d', '01d', '-1d', '1.5h', '10s', '1w', '10D', '10 d'])(
        'refuses "%s" as the gateway would',
        (value) => {
            expect(parseRetention(value)).toBeNull();
        },
    );
});

describe('isShorter', () => {
    it.each([
        ['7d', '30d', true],
        ['30d', '7d', false],
        ['48h', '30d', true],
        ['59m', '1h', true],
        ['25h', '1d', false],
        ['24h', '1d', false],
        ['1d', '24h', false],
    ])('%s shorter than %s: %s', (next, current, expected) => {
        expect(isShorter(next, current)).toBe(expected);
    });
});
