import { describe, expect, it } from 'vitest';
import { brokenBy, impactCounts } from './impact';
import { ANALYTICS, ANALYTICS_READS_INVOICES, SCENARIO, topicFlows } from './graph.fixtures';

const labels = Object.fromEntries(SCENARIO.nodes.map((node) => [node.id, node.label]));

describe('impactCounts', () => {
    it.each([
        [3, 1, '3 readers, 1 writer'],
        [1, 0, '1 reader, 0 writers'],
        [0, 2, '0 readers, 2 writers'],
    ])('counts %i readers and %i writers', (readers, writers, text) => {
        expect(impactCounts({ readers, writers, downstream: [] })).toBe(text);
    });
});

describe('brokenBy', () => {
    it('lists the chains in order, then each reader application that starts none, once', () => {
        // given
        const flows = topicFlows();
        flows.readers.push({ node: ANALYTICS, edge: ANALYTICS_READS_INVOICES });

        // then
        expect(brokenBy(flows, labels)).toEqual([
            'billing → invoices → email-svc',
            'billing → invoices → analytics',
            'analytics',
            'batch',
        ]);
    });

    it('names ids the labels do not know without their kind and virtual cluster', () => {
        const flows = topicFlows({
            readers: [],
            impact: {
                readers: 1,
                writers: 0,
                downstream: [['app:eu:User:a:billing', 'topic:eu:invoices', 'unidentified:eu:User:b']],
            },
        });

        expect(brokenBy(flows, {})).toEqual(['User:a:billing → invoices → User:b']);
    });
});
