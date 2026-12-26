/// One place for the cache keys, so an invalidation after a write cannot miss a screen.
export const keys = {
    topics: () => ['topics'] as const,
    topic: (name: string, type: string) => ['topics', name, type] as const,
    clusters: () => ['clusters'] as const,
    clients: () => ['clients'] as const,
    schemas: (topic: string) => ['schemas', topic] as const,
    rbacRoles: () => ['rbac', 'roles'] as const,
    rbacGroups: () => ['rbac', 'groups'] as const,
    rbacAuthClients: () => ['rbac', 'auth-clients'] as const,
    governance: () => ['governance'] as const,
    adminUsers: () => ['admin-users'] as const,
    modules: () => ['modules'] as const,
    flowGraph: (window: string, cluster?: string) => ['flows', 'graph', window, cluster ?? null] as const,
    flowSummary: (window: string) => ['flows', 'summary', window] as const,
    topicFlows: (name: string, window: string) => ['flows', 'topic', name, window] as const,
    flowSettings: () => ['flows', 'settings'] as const,
    oauthClients: () => ['oauth-clients'] as const,
};
