import { inject, type InjectionKey } from 'vue';
import type {
    AdminUserView, AuthClientView, Client, CreateClientRequest,
    CreateAdminUserRequest, CreatePhysicalTopicRequest, CreatePhysicalTopicResult,
    GovernanceDryRunRequest, GovernanceDryRunView,
    GovernanceExemptionView, GovernanceRuleView, GovernanceVariableView, GovernanceView,
    GroupConfig, GroupConfigPatch, GroupView, PublishRequest, PublishResult, RoleConfig, RoleView,
    SchemaDetail, SchemaListing, Topic, TopicType, ClientConfigPatch, Clusters, UpdateAdminUserRequest,
    VirtualTopicConfig, VirtualTopicPatch, ModuleView, UpdateModuleRequest,
    FlowSettingsView, UpdateFlowSettingsRequest,
    FlowGraphView, FlowSummaryView, FlowWindow, TopicFlowsView,
    OAuthClientConfigView, OAuthClientRequest, ClusterView,
} from './types';

/// The whole backend surface the UI depends on. One implementation (fetchApi.ts), a fetch
/// client proxied to the gateway.
export interface KawaApi {
    listTopics(): Promise<Topic[]>;
    getTopic(name: string, type: TopicType): Promise<Topic>;

    listSchemas(topic: string): Promise<SchemaListing>;
    getSchema(subject: string, version: number): Promise<SchemaDetail>;
    publish(request: PublishRequest): Promise<PublishResult>;

    listClients(): Promise<Client[]>;
    upsertClient(username: string, request: CreateClientRequest): Promise<Client>;
    patchClient(username: string, request: ClientConfigPatch): Promise<Client>;
    resetPassword(username: string, password: string): Promise<void>;
    deleteClient(username: string): Promise<void>;

    /** RBAC — talks directly to the admin server (root paths via CORS), not the `/api` proxy. */
    listRbacRoles(): Promise<RoleView[]>;
    upsertRbacRole(name: string, request: RoleConfig): Promise<RoleView>;
    deleteRbacRole(name: string): Promise<void>;
    listRbacGroups(): Promise<GroupView[]>;
    upsertRbacGroup(name: string, request: GroupConfig): Promise<GroupView>;
    renameRbacGroup(name: string, request: GroupConfigPatch): Promise<GroupView>;
    deleteRbacGroup(name: string): Promise<void>;
    listAuthClients(): Promise<AuthClientView[]>;


    getCluster(): Promise<ClusterView>;
    getClusters(): Promise<Clusters>;
    upsertVirtualTopic(name: string, request: VirtualTopicConfig): Promise<VirtualTopicConfig>;
    patchVirtualTopic(name: string, request: VirtualTopicPatch): Promise<VirtualTopicConfig>;
    deleteVirtualTopic(name: string): Promise<void>;
    createPhysicalTopic(request: CreatePhysicalTopicRequest): Promise<CreatePhysicalTopicResult>;

    getGovernance(): Promise<GovernanceView>;
    upsertGovernanceRule(name: string, request: GovernanceRuleView): Promise<GovernanceRuleView>;
    deleteGovernanceRule(name: string): Promise<void>;
    upsertGovernanceExemption(name: string, request: GovernanceExemptionView): Promise<GovernanceExemptionView>;
    deleteGovernanceExemption(name: string): Promise<void>;
    upsertGovernanceVariable(name: string, request: GovernanceVariableView): Promise<GovernanceVariableView>;
    deleteGovernanceVariable(name: string): Promise<void>;
    dryRunGovernance(request: GovernanceDryRunRequest): Promise<GovernanceDryRunView>;

    /** Admin users — the accounts that sign in to the admin API, keyed by a gateway-assigned id. */
    listAdminUsers(): Promise<AdminUserView[]>;
    createAdminUser(request: CreateAdminUserRequest): Promise<AdminUserView>;
    updateAdminUser(id: string, request: UpdateAdminUserRequest): Promise<AdminUserView>;
    deleteAdminUser(id: string): Promise<void>;

    listModules(): Promise<ModuleView[]>;
    updateModule(id: string, request: UpdateModuleRequest): Promise<ModuleView>;

    /** Who writes and reads what. Both fail with a 404 while the data-flows module is off. */
    getFlowGraph(query: { window: FlowWindow; cluster?: string }): Promise<FlowGraphView>;
    getFlowSummary(query: { window: FlowWindow; cluster?: string }): Promise<FlowSummaryView>;

    /** One topic's writers, readers and impact; `hops` bounds the downstream chains. */
    getTopicFlows(name: string, query: { window: FlowWindow; hops: number }): Promise<TopicFlowsView>;

    /** Settings of the data-flows module, readable and writable also while it is off. */
    getFlowSettings(): Promise<FlowSettingsView>;
    updateFlowSettings(request: UpdateFlowSettingsRequest): Promise<FlowSettingsView>;

    /** OAuth clients of the built-in authorization server; PUT is a full replace. */
    listOAuthClients(): Promise<OAuthClientConfigView[]>;
    upsertOAuthClient(id: string, request: OAuthClientRequest): Promise<OAuthClientConfigView>;
    deleteOAuthClient(id: string): Promise<void>;
}

export const apiKey: InjectionKey<KawaApi> = Symbol('kawa-api');

export function useApi(): KawaApi {
    const api = inject(apiKey);
    if (!api) throw new Error('No KawaApi provided — did main.ts call app.provide(apiKey, …)?');
    return api;
}
