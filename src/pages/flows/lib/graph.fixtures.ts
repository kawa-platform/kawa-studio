/// The scenario of DESIGN §10.1, shaped as `GET /flows/graph` and `GET /flows/summary` answer it.
import type { FlowEdgeView, FlowGraphView, FlowNodeView, FlowSummaryView, TopicFlowsView } from '@/api/types';

export const FIRST_SEEN = '2026-12-20T08:00:00Z';
export const LAST_SEEN = '2026-12-25T10:00:00Z';

export function topic(name: string, extra: Partial<FlowNodeView> = {}): FlowNodeView {
    const { virtualCluster = 'default' } = extra;
    return { id: `topic:${virtualCluster}:${name}`, kind: 'topic', label: name, virtualCluster, ...extra };
}

export function application(
    principal: string, label: string, clientIds: string[] = [label], virtualCluster = 'default',
): FlowNodeView {
    return {
        id: `app:${virtualCluster}:${principal}:${label}`,
        kind: 'application',
        label,
        virtualCluster,
        unidentified: false,
        identities: clientIds.map((clientId) => ({ principal, clientId })),
    };
}

export function edge(
    kind: FlowEdgeView['kind'], from: string, to: string, extra: Partial<FlowEdgeView> = {},
): FlowEdgeView {
    return { from, to, kind, recordsPerSec: 0, bytesPerSec: 0, firstSeen: FIRST_SEEN, lastSeen: LAST_SEEN, ...extra };
}

export const ORDERS = topic('orders', { virtual: false });
export const EU_ORDERS = topic('eu.orders', { virtual: true, physical: ORDERS.id });
export const INVOICES = topic('invoices', { virtual: false });
export const ORDERS_V1 = topic('orders-v1', { virtual: false });
export const CHECKOUT = application('checkout', 'checkout-svc', ['checkout-svc-1', 'checkout-svc-2']);
export const BILLING = application('billing', 'billing');
export const EMAIL = application('email', 'email-svc');
export const ANALYTICS = application('analytics', 'analytics');
export const LEGACY = application('batch', 'legacy-job');
export const UNKNOWN: FlowNodeView = {
    id: 'unidentified:default:batch',
    kind: 'application',
    label: 'batch',
    virtualCluster: 'default',
    unidentified: true,
    identities: [{ principal: 'batch', clientId: 'rdkafka' }],
};

export const CHECKOUT_WRITES = edge('writes', CHECKOUT.id, ORDERS.id, {
    recordsPerSec: 2100, bytesPerSec: 530112, firstSeen: '2026-12-01T08:00:00Z',
});
export const BILLING_READS = edge('reads', ORDERS.id, BILLING.id, { group: 'billing', recordsPerSec: 2000, bytesPerSec: 500000 });
export const BILLING_WRITES = edge('writes', BILLING.id, INVOICES.id, { recordsPerSec: 800, bytesPerSec: 200000 });
export const BILLING_LINEAGE = edge('lineage', ORDERS.id, INVOICES.id, { basis: 'transaction', via: BILLING.id });
export const EMAIL_READS = edge('reads', INVOICES.id, EMAIL.id, { group: 'email-svc', recordsPerSec: 800, bytesPerSec: 200000 });
export const ANALYTICS_READS_EU = edge('reads', EU_ORDERS.id, ANALYTICS.id, { group: 'analytics', recordsPerSec: 900, bytesPerSec: 210000 });
export const ANALYTICS_READS_INVOICES = edge('reads', INVOICES.id, ANALYTICS.id, { group: 'analytics', recordsPerSec: 800, bytesPerSec: 200000 });
export const LEGACY_WRITES = edge('writes', LEGACY.id, ORDERS_V1.id, { recordsPerSec: 3, bytesPerSec: 900 });
export const UNKNOWN_READS = edge('reads', ORDERS.id, UNKNOWN.id, {
    recordsPerSec: 100, bytesPerSec: 30000, lastSeen: '2026-12-25T11:00:00Z',
});
/// Not part of the scenario, whose lineage is all transactional: added where inferred lineage is needed.
export const INFERRED_LINEAGE = edge('lineage', INVOICES.id, ORDERS_V1.id, { basis: 'inferred', via: ANALYTICS.id });

export function graph(
    nodes: FlowNodeView[], edges: FlowEdgeView[], extra: Partial<FlowGraphView> = {},
): FlowGraphView {
    return { window: '1h', generatedAt: LAST_SEEN, warnings: [], nodes, edges, ...extra };
}

export const SCENARIO = graph(
    [ORDERS, EU_ORDERS, INVOICES, ORDERS_V1, CHECKOUT, BILLING, EMAIL, ANALYTICS, LEGACY, UNKNOWN],
    [
        CHECKOUT_WRITES, BILLING_READS, BILLING_WRITES, BILLING_LINEAGE, EMAIL_READS,
        ANALYTICS_READS_EU, ANALYTICS_READS_INVOICES, LEGACY_WRITES, UNKNOWN_READS,
    ],
);

export function summary(extra: Partial<FlowSummaryView> = {}): FlowSummaryView {
    return {
        window: '1h',
        generatedAt: LAST_SEEN,
        warnings: [],
        topFlows: [CHECKOUT_WRITES],
        unidentifiedClients: [{ node: UNKNOWN, edges: [UNKNOWN_READS] }],
        topicsWithoutReader: [ORDERS_V1.id],
        topicsWithoutWriter: [],
        ...extra,
    };
}

/// `GET /topics/orders/flows`: analytics reads through the virtual topic, the unknown client without a group.
export function topicFlows(extra: Partial<TopicFlowsView> = {}): TopicFlowsView {
    return {
        topic: 'orders',
        window: '1h',
        generatedAt: LAST_SEEN,
        warnings: [],
        writers: [{ node: CHECKOUT, edge: CHECKOUT_WRITES }],
        readers: [
            { node: BILLING, edge: BILLING_READS },
            { node: ANALYTICS, edge: ANALYTICS_READS_EU },
            { node: UNKNOWN, edge: UNKNOWN_READS },
        ],
        impact: {
            readers: 3,
            writers: 1,
            downstream: [
                [BILLING.id, INVOICES.id, EMAIL.id],
                [BILLING.id, INVOICES.id, ANALYTICS.id],
            ],
        },
        ...extra,
    };
}
