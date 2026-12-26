import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { fetchApi } from './fetchApi';
import { ApiError } from './error';
import { useAuthStore } from '@/stores/auth';

/// An in-memory `localStorage`: Node's own global shadows jsdom's and is unusable without a file.
function memoryStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
    const items = new Map<string, string>();
    return {
        getItem: (key) => items.get(key) ?? null,
        setItem: (key, value) => void items.set(key, value),
        removeItem: (key) => void items.delete(key),
    };
}

beforeEach(() => {
    vi.stubGlobal('localStorage', memoryStorage());
    setActivePinia(createPinia());
});

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

/// A token response as the admin server's `POST /oauth/token` returns it.
function tokens(access: string, refresh: string, expiresIn = 900): Response {
    return new Response(JSON.stringify({
        access_token: access, token_type: 'Bearer', expires_in: expiresIn, refresh_token: refresh,
    }), { status: 200 });
}

function json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

describe('admin session', () => {
    const ADMIN = 'http://localhost:8080';

    /// A signed-in session, as a returning user has it in storage.
    async function signIn(expiresIn = 900): Promise<void> {
        localStorage.setItem('kawa.auth', JSON.stringify({
            accessToken: 'access-1', refreshToken: 'refresh-1', accessExpiresAt: Date.now() + expiresIn * 1000, username: 'admin',
        }));
    }

    it('sends no Authorization header without a session', async () => {
        // given
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(json([]));

        // when
        await fetchApi.listClients();

        // then
        const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
        expect(init.headers).not.toHaveProperty('authorization');
    });

    it('sends the access token as a bearer token', async () => {
        // given
        await signIn();
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(json([]));

        // when
        await fetchApi.listClients();

        // then
        expect(fetchMock).toHaveBeenCalledWith(`${ADMIN}/auth/clients`, expect.objectContaining({
            headers: expect.objectContaining({ authorization: 'Bearer access-1' }),
        }));
    });

    it('refreshes and retries once when the gateway answers 401', async () => {
        // given
        await signIn();
        const fetchMock = vi.spyOn(globalThis, 'fetch')
            .mockResolvedValueOnce(json({ error: 'unauthorized' }, 401))
            .mockResolvedValueOnce(tokens('access-2', 'refresh-2'))
            .mockResolvedValueOnce(json([]));

        // when
        const result = await fetchApi.listClients();

        // then
        expect(result).toEqual([]);
        expect(fetchMock).toHaveBeenNthCalledWith(2, `${ADMIN}/oauth/token`, expect.objectContaining({
            body: 'grant_type=refresh_token&refresh_token=refresh-1',
        }));
        expect(fetchMock).toHaveBeenNthCalledWith(3, `${ADMIN}/auth/clients`, expect.objectContaining({
            headers: expect.objectContaining({ authorization: 'Bearer access-2' }),
        }));
    });

    it('refreshes an access token that is about to expire before sending', async () => {
        // given
        await signIn(10);
        const fetchMock = vi.spyOn(globalThis, 'fetch')
            .mockResolvedValueOnce(tokens('access-2', 'refresh-2'))
            .mockResolvedValueOnce(json([]));

        // when
        await fetchApi.listClients();

        // then
        expect(fetchMock).toHaveBeenNthCalledWith(1, `${ADMIN}/oauth/token`, expect.anything());
        expect(fetchMock).toHaveBeenNthCalledWith(2, `${ADMIN}/auth/clients`, expect.objectContaining({
            headers: expect.objectContaining({ authorization: 'Bearer access-2' }),
        }));
    });

    it('drops the session and asks for a login when the refresh fails', async () => {
        // given
        await signIn();
        const auth = useAuthStore();
        vi.spyOn(globalThis, 'fetch')
            .mockResolvedValueOnce(json({ error: 'unauthorized' }, 401))
            .mockResolvedValueOnce(json({ error: 'invalid_grant' }, 400));

        // when
        const failure = fetchApi.listClients();

        // then
        await expect(failure).rejects.toEqual(new ApiError('401', 'Your session has expired. Sign in again.'));
        expect(auth.isAuthenticated).toBe(false);
        expect(auth.loginRequests).toBe(1);
    });

    it('asks for a login when the gateway requires one and there is no session', async () => {
        // given
        const auth = useAuthStore();
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ error: 'unauthorized' }, 401));

        // when
        const failure = fetchApi.listClients();

        // then
        await expect(failure).rejects.toBeInstanceOf(ApiError);
        expect(auth.loginRequests).toBe(1);
    });
});

describe('cluster', () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it('reads GET /cluster from the admin base and returns the body', async () => {
        // given an admin base that differs from the gateway base
        vi.stubEnv('VITE_API_BASE', 'http://gateway.test');
        vi.stubEnv('VITE_ADMIN_API_BASE', 'http://admin.test');
        vi.resetModules();
        const { fetchApi: api } = await import('./fetchApi');
        const cluster = { name: 'default', clusterId: null, connected: false };
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(json(cluster));

        // when
        const result = await api.getCluster();

        // then
        expect(result).toEqual(cluster);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(fetchMock.mock.calls[0]?.[0]).toBe('http://admin.test/cluster');
        expect((fetchMock.mock.calls[0]?.[1] as RequestInit).method ?? 'GET').toBe('GET');
    });
});

describe('auth clients', () => {
    const ADMIN = 'http://localhost:8080';

    it('creates a client through PUT /auth/clients/{name} on the admin API', async () => {
        const client = { mechanism: 'PLAIN', password: 'secret' };
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
            new Response(JSON.stringify(client), { status: 200, headers: { 'content-type': 'application/json' } }),
        );

        const result = await fetchApi.upsertClient('alice', client);

        expect(result).toEqual(client);
        expect(fetchMock).toHaveBeenCalledWith(
            `${ADMIN}/auth/clients/alice`,
            {
                method: 'PUT',
                body: JSON.stringify(client),
                headers: { 'content-type': 'application/json' },
            },
        );
    });

    it('resets a password through PATCH /auth/clients/{name} with a password-only body', async () => {
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
            new Response(JSON.stringify({}), { status: 200, headers: { 'content-type': 'application/json' } }),
        );

        await fetchApi.resetPassword('alice', 'new-secret');

        expect(fetchMock).toHaveBeenCalledWith(
            `${ADMIN}/auth/clients/alice`,
            {
                method: 'PATCH',
                body: JSON.stringify({ password: 'new-secret' }),
                headers: { 'content-type': 'application/json' },
            },
        );
    });

    it('patches a client mechanism through PATCH /auth/clients/{name}', async () => {
        const client = { username: 'alice', mechanism: 'SCRAM-SHA-256' };
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
            new Response(JSON.stringify(client), { status: 200, headers: { 'content-type': 'application/json' } }),
        );

        const result = await fetchApi.patchClient('alice', { mechanism: 'SCRAM-SHA-256' });

        expect(result).toEqual(client);
        expect(fetchMock).toHaveBeenCalledWith(
            `${ADMIN}/auth/clients/alice`,
            {
                method: 'PATCH',
                body: JSON.stringify({ mechanism: 'SCRAM-SHA-256' }),
                headers: { 'content-type': 'application/json' },
            },
        );
    });

    it('deletes a client through DELETE /auth/clients/{name}', async () => {
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 204 }));

        await fetchApi.deleteClient('alice');

        expect(fetchMock).toHaveBeenCalledWith(
            `${ADMIN}/auth/clients/alice`,
            { method: 'DELETE', headers: { 'content-type': 'application/json' } },
        );
    });
});

describe('virtual topics', () => {
    const ADMIN = 'http://localhost:8080';

    it('patches an existing virtual topic through the admin API without a type discriminator', async () => {
        const request = {
            name: 'orders-eu',
            topic: 'orders-v2',
            valueFormat: { type: 'json' as const },
            filter: { type: 'headerEquals' as const, header: 'region', value: 'eu' },
        };
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
            new Response(JSON.stringify(request), { status: 200 }),
        );

        await fetchApi.patchVirtualTopic('orders', request);

        expect(fetchMock).toHaveBeenCalledWith(
            `${ADMIN}/topics/orders`,
            {
                method: 'PATCH',
                // The admin deserializes PATCH bodies into VirtualTopicConfigPatch,
                // which has no `type` field — sending one would 400.
                body: JSON.stringify(request),
                headers: { 'content-type': 'application/json' },
            },
        );
    });

    it('sends filter: null to clear a virtual topic filter on patch', async () => {
        const request = { topic: 'orders-v2', filter: null, valueFormat: null };
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
            new Response(JSON.stringify(request), { status: 200 }),
        );

        await fetchApi.patchVirtualTopic('orders', request);

        expect(fetchMock).toHaveBeenCalledWith(
            `${ADMIN}/topics/orders`,
            {
                method: 'PATCH',
                body: '{"topic":"orders-v2","filter":null,"valueFormat":null}',
                headers: { 'content-type': 'application/json' },
            },
        );
    });

    it('puts the virtual-topic configuration to PUT /topics/{name} on the admin API', async () => {
        const response = {
            topic: 'orders-v2',
            valueFormat: { type: 'json' as const },
            filter: { type: 'headerMatches' as const, header: 'tenant', value: 'eu.*' },
        };
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
            new Response(JSON.stringify(response), {
                status: 200,
                headers: { 'content-type': 'application/json' },
            }),
        );

        const result = await fetchApi.upsertVirtualTopic('orders eu', response);

        expect(result).toEqual(response);
        expect(fetchMock).toHaveBeenCalledWith(
            `${ADMIN}/topics/orders%20eu`,
            {
                method: 'PUT',
                body: JSON.stringify({ type: 'virtual', ...response }),
                headers: { 'content-type': 'application/json' },
            },
        );
    });

    it('carries the type discriminator and omits the filter when not requested', async () => {
        const request = { topic: 'orders-v2' };
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
            new Response(JSON.stringify(request), { status: 200 }),
        );

        await fetchApi.upsertVirtualTopic('orders.eu', request);

        expect(fetchMock).toHaveBeenCalledWith(
            `${ADMIN}/topics/orders.eu`,
            {
                method: 'PUT',
                body: '{"type":"virtual","topic":"orders-v2"}',
                headers: { 'content-type': 'application/json' },
            },
        );
    });

    it('deletes through DELETE /topics/{name} on the admin API', async () => {
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 204 }));

        await fetchApi.deleteVirtualTopic('orders.eu');

        expect(fetchMock).toHaveBeenCalledWith(
            `${ADMIN}/topics/orders.eu`,
            { method: 'DELETE', headers: { 'content-type': 'application/json' } },
        );
    });
});

describe('physical topics', () => {
    const ADMIN = 'http://localhost:8080';

    it('creates through POST /topics on the admin API with the physical type discriminator', async () => {
        const request = {
            name: 'orders',
            partitions: 3,
            replicationFactor: 3,
            configs: { 'cleanup.policy': 'compact' },
        };
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
            new Response(JSON.stringify(request), { status: 201 }),
        );

        const result = await fetchApi.createPhysicalTopic(request);

        expect(result).toEqual(request);
        expect(fetchMock).toHaveBeenCalledWith(
            `${ADMIN}/topics`,
            {
                method: 'POST',
                body: JSON.stringify({ type: 'physical', ...request }),
                headers: { 'content-type': 'application/json' },
            },
        );
    });

    it('omits partitions and replication factor from the body when not supplied', async () => {
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
            new Response(JSON.stringify({ name: 'orders' }), { status: 201 }),
        );

        await fetchApi.createPhysicalTopic({ name: 'orders' });

        expect(fetchMock).toHaveBeenCalledWith(
            `${ADMIN}/topics`,
            {
                method: 'POST',
                body: '{"type":"physical","name":"orders"}',
                headers: { 'content-type': 'application/json' },
            },
        );
    });
});

describe('rbac groups', () => {
    const ADMIN = 'http://localhost:8080';

    it('renames a group through PATCH /rbac/groups/{name}', async () => {
        const response = { name: 'publishers', clients: ['alice'], roles: ['admin'] };
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
            new Response(JSON.stringify(response), {
                status: 200,
                headers: { 'content-type': 'application/json' },
            }),
        );

        const result = await fetchApi.renameRbacGroup('producers', { name: 'publishers' });

        expect(result).toEqual(response);
        expect(fetchMock).toHaveBeenCalledWith(
            `${ADMIN}/rbac/groups/producers`,
            {
                method: 'PATCH',
                body: JSON.stringify({ name: 'publishers' }),
                headers: { 'content-type': 'application/json' },
            },
        );
    });
});

describe('data flows settings', () => {
    const ADMIN = 'http://localhost:8080';

    it('reads the settings through GET /flows/settings', async () => {
        // given
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ retention: '30d' }));

        // when
        const result = await fetchApi.getFlowSettings();

        // then
        expect(result).toEqual({ retention: '30d' });
        expect(fetchMock).toHaveBeenCalledWith(`${ADMIN}/flows/settings`, expect.anything());
    });

    it('replaces the settings with PUT /flows/settings?consistency=applied', async () => {
        // given
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ retention: '7d' }));

        // when
        const result = await fetchApi.updateFlowSettings({ retention: '7d' });

        // then
        expect(result).toEqual({ retention: '7d' });
        expect(fetchMock).toHaveBeenCalledWith(
            `${ADMIN}/flows/settings?consistency=applied`,
            expect.objectContaining({ method: 'PUT', body: '{"retention":"7d"}' }),
        );
    });

    it('surfaces the admin server\'s refusal message', async () => {
        // given
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ error: 'retention must be positive' }, 400));

        // when
        const result = fetchApi.updateFlowSettings({ retention: '0d' });

        // then
        await expect(result).rejects.toThrow('retention must be positive');
    });
});

describe('data flows graph and summary', () => {
    const ADMIN = 'http://localhost:8080';

    it('reads the graph of a window, without a cluster unless one is set', async () => {
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({}));

        await fetchApi.getFlowGraph({ window: '1h' });

        expect(fetchMock).toHaveBeenCalledWith(`${ADMIN}/flows/graph?window=1h`, expect.anything());
    });

    it('URL-encodes the cluster', async () => {
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({}));

        await fetchApi.getFlowGraph({ window: '7d', cluster: 'eu&west' });

        const url = new URL(fetchMock.mock.calls[0]![0] as string);
        expect(url.origin + url.pathname).toBe(`${ADMIN}/flows/graph`);
        expect([...url.searchParams]).toEqual([['window', '7d'], ['cluster', 'eu&west']]);
    });

    it('reads the summary of a window', async () => {
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({}));

        await fetchApi.getFlowSummary({ window: '24h' });

        expect(fetchMock).toHaveBeenCalledWith(`${ADMIN}/flows/summary?window=24h`, expect.anything());
    });

    it('asks for the summary of one cluster, URL-encoded', async () => {
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({}));

        await fetchApi.getFlowSummary({ window: '7d', cluster: 'eu&west' });

        const url = new URL(fetchMock.mock.calls[0]![0] as string);
        expect(url.origin + url.pathname).toBe(`${ADMIN}/flows/summary`);
        expect([...url.searchParams]).toEqual([['window', '7d'], ['cluster', 'eu&west']]);
    });
});

describe('data flows of a topic', () => {
    const ADMIN = 'http://localhost:8080';

    it('reads them through GET /topics/{name}/flows with the name encoded', async () => {
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({}));

        await fetchApi.getTopicFlows('eu orders/v1', { window: '7d', hops: 5 });

        expect(fetchMock).toHaveBeenCalledWith(
            `${ADMIN}/topics/eu%20orders%2Fv1/flows?window=7d&hops=5`, expect.anything());
    });
});
