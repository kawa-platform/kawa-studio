export type TopicType = 'virtual' | 'physical';
export type FilterKind = 'cel' | 'header' | 'headerContains' | 'headerStartsWith' | 'headerMatches';
export type ResourceType = 'topic' | 'group' | 'cluster';
export type PermissionType = 'allow' | 'deny';
export type FieldType = 'string' | 'uuid' | 'timestamp' | 'double' | 'int' | 'boolean' | 'enum';

/// GET /cluster: the upstream Kafka cluster as the gateway currently sees it.
export interface ClusterView {
    /// The cluster's name in the gateway's bootstrap config.
    name: string;
    /// Kafka's own cluster id; `null` while unknown.
    clusterId: string | null;
    /// Whether the gateway has a fresh view of the cluster.
    connected: boolean;
}

export interface TopicFilter {
    kind: FilterKind;
    expression: string;
    /// `false` when the filter turns the `kawa-error` headers off; absent (the default) when on.
    errorHeader?: boolean;
}

/// POST /topics body. Omitted partitions/replicationFactor mean the broker applies its
/// default (-1 on the wire). The `type` discriminator is added by the transport layer.
export interface CreatePhysicalTopicRequest {
    name: string;
    partitions?: number;
    replicationFactor?: number;
    configs?: Record<string, string>;
}

/// POST /topics response — the created topic as the broker reports it back.
export interface CreatePhysicalTopicResult {
    name: string;
    partitions: number;
    replicationFactor: number;
    configs?: Record<string, string>;
}

/// Set by the gateway when a record is owned by another writer (the Kubernetes operator).
/// Studio cannot change such a record; the gateway answers 409 if it tries.
export interface ManagedByView {
    principal: string;
}

export interface Topic {
    type: TopicType;
    name: string;
    partitions: number;
    replicationFactor: number;
    /// Null for virtual topics: the gateway cannot attribute counts per alias.
    /// Absent entirely when the gateway does not report them at all.
    messageCount?: number | null;
    sizeBytes?: number | null;
    /// Virtual topics only.
    physicalTopic?: string;
    filter?: TopicFilter | null;
    valueFormat?: PayloadFormatConfig | null;
    /// Virtual topics only, `[]` when none; null for physical topics.
    transformations?: TransformationConfig[] | null;
    config?: Record<string, string>;
    /// Virtual topics only; null when Studio may edit the topic.
    managedBy?: ManagedByView | null;
}

export interface Client {
    username: string;
    mechanism: string;
    role: string | null;
    createdAt: string;
    managedBy: ManagedByView | null;
}

/// PUT /auth/clients/{name} body — the ClientConfig shape. The username lives in the
/// path, not the body. Group membership is not part of it: it is edited on the group
/// (PUT /rbac/groups/{name}).
export interface CreateClientRequest {
    mechanism: string;
    password: string;
}

/// PATCH /auth/clients/{name} body — a partial credential update. Omitted fields keep
/// their stored value; the password is write-only and never returned by the API.
export interface ClientConfigPatch {
    mechanism?: string;
    password?: string;
}

export interface SchemaField {
    name: string;
    type: FieldType;
    required: boolean;
    symbols?: string[];
    default?: string;
    doc?: string;
}

export interface SubjectSummary {
    subject: string;
    recordName: string;
    version: number;
}

export interface SchemaListing {
    physicalTopic: string;
    strategy: 'TopicRecordName';
    subjects: SubjectSummary[];
}

export interface SchemaDetail extends SubjectSummary {
    fields: SchemaField[];
}

export interface PublishRequest {
    topic: string;
    key: string | null;
    subject?: string;
    schemaVersion?: number;
    headers: Record<string, string>;
    value: unknown;
}

export interface PublishResult {
    topic: string;
    partition: number;
    offset: number;
    subject?: string;
    schemaVersion?: number;
}

export interface TopicAlias {
    name: string;
    physical: string;
    cluster: string;
    filter: TopicFilter | null;
}

export interface VirtualCluster {
    name: string;
    bootstrap: string;
    topics: number;
    state: 'live' | 'next';
}

/// What the gateway does with a record whose value does not decode: drop it, deliver it as is, or
/// fail the fetch. Unset means `skip`.
export type OnDecodeError = 'skip' | 'include' | 'fail';

/// The wire representation of a record value encoding — the gateway's sealed `PayloadFormat`.
/// As a virtual topic's `valueFormat` it decodes values for CEL filters and transformations; as a
/// `convert` step's format it picks the encoding of the transformed value. Unset optional fields
/// are omitted, never null.
export type PayloadFormatConfig =
    | { type: 'json'; onDecodeError?: OnDecodeError }
    /// `subject` names the schema transformed values are written with (required when this is the
    /// output format); `version` pins a subject version (latest when omitted) and needs `subject`.
    | { type: 'avro'; onDecodeError?: OnDecodeError; subject?: string; version?: number }
    /// `root` names the root element (required when this is the output format).
    | { type: 'xml'; onDecodeError?: OnDecodeError; root?: string };

/// The decode format kinds of a virtual topic's record values.
export type ValueFormat = PayloadFormatConfig['type'];

/// Any JSON value: a `defaultField` step's default.
export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

/// Whether a record delivered anyway under `onDecodeError: include` carries the `kawa-error`
/// headers that say why. Only `false` is sent and listed: absent means on, the default.
export interface ErrorHeaderSetting {
    errorHeader?: boolean;
}

/// One step of a virtual topic's value transformation pipeline — the gateway's sealed
/// `Transformation`. Steps run in order on the decoded value, on fetch only. Field paths are
/// dotted (`customer.name`); a list on a path applies the step to every element. A value that
/// does not decode counts as a failure of the first value step, one that does not encode of the
/// `convert` step (the last value step without one); header steps never fail.
export type TransformationConfig = ErrorHeaderSetting & (
    | { type: 'dropFields'; fields: string[] }
    | { type: 'renameField'; from: string; to: string }
    | { type: 'defaultField'; field: string; value: JsonValue }
    /// The expression's result replaces the whole value.
    | { type: 'cel'; expression: string }
    /// At most one, after every value step: the format the transformed value is encoded in.
    | { type: 'convert'; format: PayloadFormatConfig }
    /// Header steps rewrite the headers of the records a topic delivers; names are case-sensitive.
    | { type: 'dropHeaders'; headers: string[] }
    /// Replaces every header named `header` by one with `value` (UTF-8).
    | { type: 'setHeader'; header: string; value: string });

export type TransformationType = TransformationConfig['type'];

/// The single read filter of a virtual topic: one header test or one CEL expression. The
/// kinds mirror the gateway's sealed `VirtualTopicFilterConfig` exactly; CEL is the only
/// filter that inspects record values (decoded per `valueFormat`).
export type VirtualTopicConfigFilter = ErrorHeaderSetting & (
    | { type: 'headerEquals'; header: string; value: string }
    | { type: 'headerContains'; header: string; value: string }
    | { type: 'headerStartsWith'; header: string; value: string }
    | { type: 'headerMatches'; header: string; value: string }
    | { type: 'cel'; expression: string });

export interface VirtualTopicConfig {
    topic: string;
    valueFormat?: PayloadFormatConfig;
    filter?: VirtualTopicConfigFilter;
    /// Omitted means none; the gateway's responses always carry it, `[]` when none.
    transformations?: TransformationConfig[];
}

/// PATCH /topics/{name} body. An omitted field keeps its current value: `filter` and `valueFormat`
/// are cleared only with an explicit null; `transformations` is kept when omitted or null, removed
/// with `[]` and replaced by a list.
export interface VirtualTopicPatch {
    name?: string;
    topic?: string;
    valueFormat?: PayloadFormatConfig | null;
    filter?: VirtualTopicConfigFilter | null;
    transformations?: TransformationConfig[] | null;
}

export interface Clusters {
    aliases: TopicAlias[];
    clusters: VirtualCluster[];
}

/// The one error envelope every non-2xx carries; `field` drives inline form errors.
export interface ApiErrorBody {
    error: { code: string; message: string; field?: string };
}

// ── RBAC ———————————————————————————————————————————————————————————
// Uppercase enum spellings match the admin API wire format exactly (see
// openapi.yaml in kawa-http-admin). They never share space with the
// lowercase legacy principal-based ACL types above.

export type PatternType = 'UNKNOWN' | 'ANY' | 'MATCH' | 'LITERAL' | 'PREFIXED';
export type ResourceKind = 'UNKNOWN' | 'ANY' | 'TOPIC' | 'GROUP' | 'CLUSTER' | 'TRANSACTIONAL_ID' | 'DELEGATION_TOKEN' | 'USER';
export type AclOperation = 'UNKNOWN' | 'ANY' | 'ALL' | 'READ' | 'WRITE' | 'CREATE' | 'DELETE' | 'ALTER' | 'DESCRIBE' | 'CLUSTER_ACTION' | 'DESCRIBE_CONFIGS' | 'ALTER_CONFIGS' | 'IDEMPOTENT_WRITE';
export type Permission = 'ALLOW' | 'DENY';

export interface RbacResourceConfig {
    type: ResourceKind;
    /** Null for CLUSTER: the config record coerces any supplied pattern to null. */
    pattern?: string | null;
    patternType?: PatternType | null;
}

export interface RbacAclConfig {
    resource: RbacResourceConfig;
    operation: AclOperation;
    permission?: Permission | null;
}

export interface RoleView {
    name: string;
    acls: RbacAclConfig[];
    managedBy: ManagedByView | null;
}

export interface RoleConfig {
    acls: RbacAclConfig[];
}

export interface GroupView {
    name: string;
    clients: string[];
    roles: string[];
    managedBy: ManagedByView | null;
}

export interface GroupConfig {
    clients: string[];
    roles: string[];
}

export interface GroupConfigPatch {
    name: string;
}

export interface AuthClientView {
    username: string;
    mechanism: string;
    password: string;
}

// ── Governance (admin server, /governance/*) ──
// Wire shapes of the gateway's governance section. The governance pages convert them to their
// own model in pages/governance/lib/apiMapper.ts.

export interface GovernanceExpression {
    type: 'CEL';
    value: string;
}

export type GovernanceResourceType = 'TOPIC' | 'GROUP' | 'TRANSACTIONAL_ID';
export type GovernanceTopicScope = 'BOTH' | 'PHYSICAL' | 'VIRTUAL';
export type GovernanceMatch = 'ALL' | 'ANY';

export interface GovernanceSelector {
    resourceType: GovernanceResourceType;
    /// null selects every resource of the type.
    expression: GovernanceExpression | null;
    scope?: GovernanceTopicScope;
    operations?: ('CREATE' | 'ALTER' | 'DELETE')[];
}

export interface GovernanceCheck {
    kind: 'check';
    name: string;
    errorMessage: string | null;
    expression: GovernanceExpression;
}

export interface GovernanceGroup {
    kind: 'group';
    name: string;
    errorMessage: string | null;
    match: GovernanceMatch;
    checks: GovernanceCheck[];
}

export type GovernanceSubRule = GovernanceCheck | GovernanceGroup;

export interface GovernanceExemptionView {
    name: string;
    description: string | null;
    expression: GovernanceExpression;
}

/// GET /governance/rules/{name}, and the PUT body (name optional there).
export interface GovernanceRuleView {
    name: string;
    errorMessage: string;
    description: string | null;
    selector: GovernanceSelector;
    match: GovernanceMatch;
    subRules: GovernanceSubRule[];
    exemptions: GovernanceExemptionView[];
}

export type GovernanceVariableType = 'string' | 'int' | 'double' | 'bool' | 'list<string>' | 'list<int>';

/// GET/PUT /governance/variables/{name}. `value` is the literal in JSON syntax.
export interface GovernanceVariableView {
    name: string;
    type: GovernanceVariableType;
    value: string;
    note: string | null;
    samples?: Record<string, string>;
    notes?: Record<string, string>;
    extraExamples?: Record<string, string[]>;
}

/// GET /governance/rules: the whole section.
export interface GovernanceView {
    rules: GovernanceRuleView[];
    exemptions: GovernanceExemptionView[];
    variables: GovernanceVariableView[];
}

/// POST /governance/dry-run. `rule` evaluates that unsaved rule alone instead of the stored ones.
export interface GovernanceDryRunRequest {
    resourceType: GovernanceResourceType;
    operation?: 'CREATE' | 'ALTER' | 'DELETE';
    virtual?: boolean;
    resource: Record<string, unknown>;
    principal: string;
    service: string;
    rule?: GovernanceRuleView;
}

export type GovernanceTraceOutcome = 'PASS' | 'FAIL' | 'ERROR' | 'SKIPPED' | 'EXEMPTED';

export interface GovernanceNodeTraceView {
    name: string;
    outcome: GovernanceTraceOutcome;
    detail: string | null;
    checks: GovernanceNodeTraceView[];
}

export interface GovernanceRuleTraceView {
    rule: string;
    outcome: GovernanceTraceOutcome;
    detail: string | null;
    exemptedBy: string | null;
    path: string[];
    message: string | null;
    subRules: GovernanceNodeTraceView[];
}

export interface GovernanceDryRunView {
    allowed: boolean;
    exemptedBy: string | null;
    rules: GovernanceRuleTraceView[];
}

// ── Admin authentication ———————————————————————

/// The admin server's `POST /oauth/token` success response (RFC 6749 §5.1).
export interface TokenResponse {
    access_token: string;
    token_type: 'Bearer';
    /// Access token lifetime in seconds.
    expires_in: number;
    refresh_token: string;
}

/// GET /oauth/login-challenge: who is asking behind a login challenge, as the gateway verified it.
export interface LoginClientView {
    clientId: string;
    /// The client's display name: its metadata document's `client_name`, else its client id.
    clientName: string;
    /// The host the browser returns to after the login.
    redirectHost: string;
    /// What the client's tokens are accepted for: `mcp` only on the MCP endpoint, `admin` on the whole admin API.
    audience: 'mcp' | 'admin';
    /// Whether an admin registered the client; `false` for a client identifying itself with a metadata document.
    registered: boolean;
}

/// The admin server's `POST /oauth/token` error response (RFC 6749 §5.2).
export interface TokenErrorBody {
    error: string;
    error_description?: string;
}

// ── Admin users (admin server, /admin/users) ———————————————————————————
// Accounts that sign in to the admin API. The password is write-only: no view ever carries
// it or its hash.

/// GET /admin/users item. `id` is a gateway-assigned UUID; `email` is the login name.
export interface AdminUserView {
    id: string;
    email: string;
    displayName: string | null;
    enabled: boolean;
    createdAt: string;
}

/// POST /admin/users body. A new admin user is always enabled; the gateway rejects any other field.
export interface CreateAdminUserRequest {
    email: string;
    password: string;
    displayName?: string;
}

/// PATCH /admin/users/{id} body. Absent fields keep their value; an empty `displayName` clears it.
export interface UpdateAdminUserRequest {
    email?: string;
    password?: string;
    displayName?: string;
    enabled?: boolean;
}

// ── First-run setup (admin server, /admin/setup) ——————————————————————
// Public routes: on a gateway with no admin user yet, the first one is created with a one-time
// setup token from the gateway log (or `KAWA_SETUP_TOKEN`).

/// GET /admin/setup: whether the gateway still waits for its first admin user.
export interface SetupStatusView {
    required: boolean;
}

/// POST /admin/setup body; answers `201` with the created [AdminUserView].
export interface SetupRequest {
    token: string;
    email: string;
    password: string;
}

// ── Admin Modules ———————————————————————

/// GET /modules: a gateway module, whether it is switched on and whether this gateway can run it.
export interface ModuleView {
    id: string;
    enabled: boolean;
    /// Whether this gateway can run the module, independent of `enabled`.
    available: boolean;
    /// Why the module cannot run; only while `available` is false.
    unavailableReason?: string;
    /// The URL agents connect to; only on `mcp` while it is enabled and available.
    connectUrl?: string;
}

/// PUT /modules/{id} body: switches the module on or off on every gateway replica.
export interface UpdateModuleRequest {
    enabled: boolean;
}

// ── Data flows (admin server, /flows) ———————————————————————

/// Only flows seen this recently are returned; rates do not depend on it.
export type FlowWindow = '15m' | '1h' | '24h' | '7d' | '30d';

export interface FlowIdentityView {
    principal: string;
    clientId: string;
}

export interface FlowNodeView {
    id: string;
    kind: 'application' | 'topic';
    label: string;
    virtualCluster: string;
    /// Topics only; `physical` is the node id of the physical topic behind a virtual one.
    virtual?: boolean;
    physical?: string;
    /// Applications only.
    unidentified?: boolean;
    identities?: FlowIdentityView[];
}

export interface FlowEdgeView {
    from: string;
    to: string;
    kind: 'writes' | 'reads' | 'lineage';
    recordsPerSec: number;
    bytesPerSec: number;
    firstSeen?: string;
    lastSeen?: string;
    group?: string;
    /// Lineage only, as is `via`: the node id of the application that carries the data over.
    basis?: 'transaction' | 'inferred';
    via?: string;
}

/// GET /flows/graph
export interface FlowGraphView {
    window: string;
    generatedAt: string;
    warnings: string[];
    nodes: FlowNodeView[];
    edges: FlowEdgeView[];
}

/// GET /flows/summary. The topic lists hold node ids, such as `topic:default:orders`.
export interface FlowSummaryView {
    window: string;
    generatedAt: string;
    warnings: string[];
    topFlows: FlowEdgeView[];
    unidentifiedClients: { node: FlowNodeView; edges: FlowEdgeView[] }[];
    topicsWithoutReader: string[];
    topicsWithoutWriter: string[];
}

export interface FlowNodeEdgeView {
    node: FlowNodeView;
    edge: FlowEdgeView;
}

/// The gateway's counts of distinct applications, and the chains of node ids a change reaches.
export interface FlowImpactView {
    readers: number;
    writers: number;
    downstream: string[][];
}

/// GET /topics/{name}/flows
export interface TopicFlowsView {
    topic: string;
    window: string;
    generatedAt: string;
    warnings: string[];
    writers: FlowNodeEdgeView[];
    readers: FlowNodeEdgeView[];
    impact: FlowImpactView;
}

/// GET and PUT /flows/settings: how long a flow is remembered, such as `30d`, `12h` or `45m`.
export interface FlowSettingsView {
    retention: string;
}

export interface UpdateFlowSettingsRequest {
    retention: string;
}

// ── OAuth clients (admin server, /admin/oauth-clients) ——————————————————
// Pre-registered public PKCE clients of the gateway's built-in authorization server, e.g. MCP
// tools. They have no secret.

/// Where an OAuth client's tokens are accepted: `mcp` only on `POST /mcp`, `admin` on the whole admin API.
export type OAuthClientAudience = 'mcp' | 'admin';

/// GET /admin/oauth-clients item. `id` is the `client_id` the client signs in with.
export interface OAuthClientConfigView {
    id: string;
    name: string | null;
    enabled: boolean;
    redirectUris: string[];
    audience: OAuthClientAudience;
}

/// PUT /admin/oauth-clients/{id} body, a full replace: a field left out takes its default. The id
/// comes from the path.
export interface OAuthClientRequest {
    name?: string | null;
    enabled?: boolean;
    redirectUris: string[];
    audience: OAuthClientAudience;
}
