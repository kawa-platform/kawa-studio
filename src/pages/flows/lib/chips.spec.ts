import { describe, expect, it } from 'vitest';
import { chipOf, itemsOf, searchItems, type Item } from './chips';
import { toDrawnGraph } from './graph';
import {
    ANALYTICS, application, BILLING, CHECKOUT, EMAIL, EU_ORDERS, graph, INVOICES, LEGACY, ORDERS, ORDERS_V1, SCENARIO,
    UNKNOWN,
} from './graph.fixtures';

const items = itemsOf(toDrawnGraph(SCENARIO).nodes);
const byId = (list: Item[]) => [...list].sort((a, b) => a.id.localeCompare(b.id));
const found = (query: string, list: Item[] = items) => searchItems(list, query).map((item) => item.id);

describe('itemsOf', () => {
    it('has every topic and application, and each principal once', () => {
        const topics = [ORDERS, EU_ORDERS, INVOICES, ORDERS_V1]
            .map((node): Item => ({ id: node.id, kind: 'topic', name: node.label }));
        const applications = ([
            [CHECKOUT, 'checkout'], [BILLING, 'billing'], [EMAIL, 'email'], [ANALYTICS, 'analytics'], [LEGACY, 'batch'],
            [UNKNOWN, 'batch'],
        ] as const).map(([node, principal]): Item => ({ id: node.id, kind: 'application', name: node.label, principal }));
        const principals = ['analytics', 'batch', 'billing', 'checkout', 'email']
            .map((name): Item => ({ id: `principal:${name}`, kind: 'principal', name }));

        expect(byId(items)).toEqual(byId([...topics, ...applications, ...principals]));
    });
});

describe('searchItems', () => {
    it('lists names starting with the trimmed query first, ignoring case, each group by name', () => {
        expect(found('  ORD ')).toEqual([ORDERS.id, ORDERS_V1.id, EU_ORDERS.id]);
    });

    it('matches applications by their principal', () => {
        const ids = found('batch');

        expect(ids).toHaveLength(3);
        expect(ids.slice(0, 2).sort()).toEqual(['principal:batch', UNKNOWN.id].sort());
        expect(ids[2]).toBe(LEGACY.id);
    });

    it('puts a topic before an application before a principal of the same name', () => {
        const same: Item[] = [
            { id: 'principal:pay', kind: 'principal', name: 'pay' },
            { id: 'app:default:pay:pay', kind: 'application', name: 'pay', principal: 'pay' },
            { id: 'topic:default:pay', kind: 'topic', name: 'pay' },
        ];

        expect(found('pay', same)).toEqual(['topic:default:pay', 'app:default:pay:pay', 'principal:pay']);
    });

    it('matches a principal with a colon, but not the virtual cluster before it', () => {
        const other = itemsOf(toDrawnGraph(graph([application('User:alice', 'billing', ['c'], 'eu')], [])).nodes);

        expect(found('user:alice', other).sort()).toEqual(['app:eu:User:alice:billing', 'principal:User:alice']);
        expect(found('eu:', other)).toEqual([]);
    });

    it.each(['', '   ', 'nothing'])('finds nothing for "%s"', (query) => {
        expect(found(query)).toEqual([]);
    });
});

describe('chipOf', () => {
    it('is the item with that id', () => {
        expect(chipOf(CHECKOUT.id, items)).toEqual(
            { id: CHECKOUT.id, kind: 'application', name: 'checkout-svc', principal: 'checkout', missing: false });
        expect(chipOf('principal:batch', items)).toEqual(
            { id: 'principal:batch', kind: 'principal', name: 'batch', missing: false });
    });

    it.each([
        ['topic:default:gone', 'topic', 'gone'],
        ['app:eu:User:a:billing', 'application', 'User:a:billing'],
        ['unidentified:eu:User:alice', 'application', 'User:alice'],
        ['principal:User:alice', 'principal', 'User:alice'],
    ])('reads kind and name of the missing %s from its id', (id, kind, name) => {
        expect(chipOf(id, items)).toEqual({ id, kind, name, missing: true });
    });
});
