export interface I18nText {
  "zh-CN": string;
  "en-US": string;
}

export interface DatabaseHealth {
  dialect: string;
  mode: string;
  status: string;
  latencyMs: number;
}

export interface RuntimeInfo {
  goos: string;
  goarch: string;
  goVersion: string;
  cgoEnabled: boolean;
}

export interface BundleHealthSummary {
  id: string;
  version: string;
  category: string;
  schemaValid: boolean;
  displayName: I18nText;
}

export interface SystemHealthResponse {
  status: string;
  version: string;
  tenantId: number;
  database: DatabaseHealth;
  runtime: RuntimeInfo;
  bundles: BundleHealthSummary[];
  serverTimeUtc: string;
}

export interface FieldSpec {
  name: string;
  type: string;
  label: I18nText;
  required?: boolean;
  indexed?: boolean;
  targetRef?: string;
}

export interface ProgressiveViews {
  desktop: string;
  mobile: string;
}

export interface EntitySpec {
  key: string;
  ref: string;
  displayName: I18nText;
  description: I18nText;
  storageMode: string;
  systemFields: FieldSpec[];
  customFields?: FieldSpec[];
  progressiveViews: ProgressiveViews;
}

export interface BundleDetailItem {
  id: string;
  version: string;
  category: string;
  license: string;
  displayName: I18nText;
  description: I18nText;
  dependencies: string[];
  capabilities: string[];
  entities: EntitySpec[];
  checksum: string;
  schemaValid: boolean;
  lintErrors: string[];
}

export interface SystemBundlesResponse {
  version: string;
  tenantId: number;
  total: number;
  allValid: boolean;
  bundles: BundleDetailItem[];
  serverTimeUtc: string;
}

// --- M1 IAM, Org/Timezone, China Work Calendar & ScopeWeaver DTOs ---

export interface RoleBindingDTO {
  id: number;
  tenantId: number;
  subjectType: "USER" | "SUPPORT_GROUP";
  subjectId: number;
  roleCode: string;
  scopeType: string;
  scopeValue: string;
}

export interface TimezoneResolutionDTO {
  effectiveTimezone: string;
  source: "USER_PREFERENCE" | "SITE" | "TENANT_DEFAULT" | "UTC_FALLBACK";
  utcOffset: string;
}

export interface UserProfileDTO {
  tenantId: number;
  tenantCode: string;
  tenantName: I18nText;
  userId: number;
  username: string;
  email: string;
  displayName: I18nText;
  orgUnitId: number;
  orgPath: string;
  siteId: number;
  siteRegion: string;
  preferredTimezone: string;
  siteTimezone: string;
  tenantTimezone: string;
  timezoneResolved: TimezoneResolutionDTO;
  locale: string;
  bindings: RoleBindingDTO[];
}

export interface LoginResponse {
  accessToken: string;
  tokenType: string;
  expiresInSec: number;
  profile: UserProfileDTO;
  serverTimeUtc: string;
}

export interface DemoAccountItem {
  tenantCode: string;
  tenantId: number;
  username: string;
  demoHint: string;
  roleSummary: I18nText;
  scopeHint: string;
}

export interface OIDCProviderItem {
  id: number;
  code: string;
  displayName: I18nText;
  issuerUrl: string;
  clientId: string;
  redirectUrl: string;
  scopes: string;
  enabled: boolean;
  authorizationUrl: string;
  discoveryUsed: boolean;
}

export interface OrgOverviewResponse {
  tenantId: number;
  tenantCode: string;
  tenantName: I18nText;
  defaultTimezone: string;
  sites: { id: number; code: string; name: I18nText; regionCode: string; timezone: string }[];
  orgUnits: { id: number; parentId: number; orgPath: string; code: string; name: I18nText; siteId: number }[];
  supportGroups: { id: number; orgUnitId: number; code: string; name: I18nText; siteId: number; scheduleId: number }[];
  serverTimeUtc: string;
}

export interface ShiftSegmentDTO {
  start: string;
  end: string;
}

export interface CalendarOverrideDTO {
  id: number;
  scheduleId: number;
  overrideDate: string;
  overrideType: "HOLIDAY" | "MAKEUP_WORKDAY" | "CUSTOM_SHIFT";
  shifts: ShiftSegmentDTO[];
  reason: I18nText;
}

export interface CalendarScheduleDTO {
  id: number;
  code: string;
  name: I18nText;
  timezone: string;
  weeklyShifts: Record<string, ShiftSegmentDTO[]>;
  overrides: CalendarOverrideDTO[];
}

export interface CalendarsResponse {
  tenantId: number;
  schedules: CalendarScheduleDTO[];
  serverTimeUtc: string;
}

export interface SimulationDayTraceDTO {
  dateLocal: string;
  kind: string;
  workMinutesUsed: number;
  reasonZhCn?: string;
  reasonEnUs?: string;
}

export interface CalendarSimulationResponse {
  result: {
    startUtc: string;
    targetUtc: string;
    scheduleTimezone: string;
    displayTimezone: string;
    targetLocalDisplay: string;
    requestedSeconds: number;
    appliedOverrides: { overrideDate: string; overrideType: string; reasonZhCn?: string; reasonEnUs?: string }[];
    dayTraces: SimulationDayTraceDTO[];
  };
  serverTimeUtc: string;
}

export interface ScopeDemoRecordDTO {
  id: number;
  tenantId: number;
  recordNo: string;
  titleZhCn: string;
  titleEnUs: string;
  state: string;
  orgPath: string;
  supportGroupId: number;
  siteRegion: string;
  cmdbClassPath: string;
  cmdbCiId: number;
  ownerPhone: string;
  internalCost: string;
  createdAtUtc: string;
  fieldPolicies: Record<string, "WRITE" | "READ" | "MASK" | "HIDDEN">;
}

export interface ScopePreviewResponse {
  tenantId: number;
  userId: number;
  username: string;
  requestedAction: string;
  allowed: boolean;
  denyReason?: string;
  authorizedRoles: string[];
  activeScopeBranches: string[];
  l3ParticipantUsed: boolean;
  compiledCteSql: string;
  queryLatencyMs: number;
  records: ScopeDemoRecordDTO[];
  serverTimeUtc: string;
}

async function requestJSON<T>(
  url: string,
  options: {
    method?: string;
    tenantId?: number;
    token?: string | null;
    body?: unknown;
  } = {},
): Promise<{ data: T; clientRttMs: number }> {
  const started = performance.now();
  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  if (options.tenantId) {
    headers["X-Tenant-ID"] = String(options.tenantId);
  }
  if (options.token) {
    headers["Authorization"] = `Bearer ${options.token}`;
  }
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  const res = await fetch(url, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(errText || `HTTP ${res.status} on ${url}`);
  }
  const data = (await res.json()) as T;
  const clientRttMs = Math.round((performance.now() - started) * 100) / 100;
  return { data, clientRttMs };
}

export function fetchSystemHealth(tenantId = 1001) {
  return requestJSON<SystemHealthResponse>("/api/v1/system/health", { tenantId });
}

export function fetchSystemBundles(tenantId = 1001) {
  return requestJSON<SystemBundlesResponse>("/api/v1/system/bundles", { tenantId });
}

export function fetchDemoAccounts() {
  return requestJSON<{ accounts: DemoAccountItem[] }>("/api/v1/auth/demo-accounts");
}

export function loginWithCredentials(tenantCode: string, username: string, password: string) {
  return requestJSON<LoginResponse>("/api/v1/auth/login", {
    method: "POST",
    body: { tenantCode, username, password },
  });
}

export function fetchAuthMe(token: string) {
  return requestJSON<{ profile: UserProfileDTO; serverTimeUtc: string }>("/api/v1/auth/me", { token });
}

export function updateUserPreferences(token: string, preferredTimezone: string, preferredLocale: string) {
  return requestJSON<{ profile: UserProfileDTO; serverTimeUtc: string }>("/api/v1/auth/me/preferences", {
    method: "PATCH",
    token,
    body: { preferredTimezone, preferredLocale },
  });
}

export function fetchOIDCProviders(token: string) {
  return requestJSON<{ tenantId: number; providers: OIDCProviderItem[] }>("/api/v1/auth/oidc/providers", { token });
}

export function fetchOrgOverview(token: string) {
  return requestJSON<OrgOverviewResponse>("/api/v1/org/overview", { token });
}

export function fetchWorkCalendars(token: string) {
  return requestJSON<CalendarsResponse>("/api/v1/calendars", { token });
}

export function createCalendarOverride(
  token: string,
  payload: {
    scheduleId: number;
    overrideDate: string;
    overrideType: "HOLIDAY" | "MAKEUP_WORKDAY" | "CUSTOM_SHIFT";
    shifts?: ShiftSegmentDTO[];
    reason: I18nText;
  },
) {
  return requestJSON<{ override: CalendarOverrideDTO }>("/api/v1/calendars/overrides", {
    method: "POST",
    token,
    body: payload,
  });
}

export function simulateWorkCalendar(
  token: string,
  payload: {
    scheduleId: number;
    startUtc: string;
    workMinutes: number;
    displayTimezone?: string;
  },
) {
  return requestJSON<CalendarSimulationResponse>("/api/v1/calendars/simulate", {
    method: "POST",
    token,
    body: payload,
  });
}

export function runScopePreview(token: string, action: "read" | "write", limit = 20) {
  return requestJSON<ScopePreviewResponse>("/api/v1/iam/scope-preview", {
    method: "POST",
    token,
    body: { action, limit, offset: 0 },
  });
}

// --- M2 Object-Oriented CMDB & Dynamic Topology DTOs ---

export interface CMDBClassAttributeDTO {
  name: string;
  type: string;
  label: I18nText;
  required?: boolean;
}

export interface CMDBClassMetaDTO {
  id: number;
  tenantId: number;
  classKey: string;
  parentPath: string;
  classPath: string;
  displayName: I18nText;
  description: I18nText;
  isAbstract: boolean;
  layer: string;
  iconKey: string;
  traits: string[];
  inheritedTraits: string[];
  attributes: CMDBClassAttributeDTO[];
  inheritedAttributes: CMDBClassAttributeDTO[];
}

export interface CMDBRelClassMetaDTO {
  id: number;
  tenantId: number;
  relKey: string;
  displayName: I18nText;
  forwardLabel: I18nText;
  reverseLabel: I18nText;
  sourceClassPath: string;
  targetClassPath: string;
  cardinality: string;
  faultPropagation: string;
  impactWeight: number;
}

export interface CMDBTopologyNodeDTO {
  id: number;
  ciCode: string;
  name: I18nText;
  classKey: string;
  classPath: string;
  layer: string;
  iconKey: string;
  lifecycleStatus: string;
  envTier: string;
  siteRegion: string;
  traits: string[];
  customFields: Record<string, unknown>;
}

export interface CMDBTopologyEdgeDTO {
  id: number;
  relKey: string;
  sourceCiId: number;
  targetCiId: number;
  forwardLabel: I18nText;
  reverseLabel: I18nText;
  faultPropagation: string;
  impactWeight: number;
}

export interface CMDBTopologyGraphDTO {
  tenantId: number;
  nodes: CMDBTopologyNodeDTO[];
  edges: CMDBTopologyEdgeDTO[];
  closureCount: number;
  maxHops: number;
}

export interface CMDBImpactedNodeDTO {
  ciId: number;
  ciCode: string;
  name: I18nText;
  classPath: string;
  layer: string;
  depth: number;
  impactScore: number;
  pathCiIds: number[];
}

export interface CMDBImpactResultDTO {
  targetCi: {
    id: number;
    ciCode: string;
    classKey: string;
    classPath: string;
    layer: string;
    traits: string[];
    name: I18nText;
    lifecycleStatus: string;
    envTier: string;
    siteRegion: string;
    customFields: Record<string, unknown>;
  };
  maxHops: number;
  impactedNodes: CMDBImpactedNodeDTO[];
  impactedEdgeIds: number[];
  closureQueryLatencyMs: number;
  recursiveVerifiedCount: number;
}

export function fetchCmdbClasses(token: string) {
  return requestJSON<{ tenantId: number; classes: CMDBClassMetaDTO[]; serverTimeUtc: string }>(
    "/api/v1/cmdb/classes",
    { token },
  );
}

export function fetchCmdbRelClasses(token: string) {
  return requestJSON<{ tenantId: number; relClasses: CMDBRelClassMetaDTO[]; serverTimeUtc: string }>(
    "/api/v1/cmdb/rel-classes",
    { token },
  );
}

export function fetchCmdbTopology(token: string) {
  return requestJSON<{ graph: CMDBTopologyGraphDTO; serverTimeUtc: string }>(
    "/api/v1/cmdb/topology",
    { token },
  );
}

export function fetchCmdbImpact(token: string, ciId: number, maxHops = 5) {
  return requestJSON<{ result: CMDBImpactResultDTO; serverTimeUtc: string }>(
    `/api/v1/cmdb/impact/${ciId}?maxHops=${maxHops}`,
    { token },
  );
}

export function createCmdbCI(
  token: string,
  payload: {
    ciCode: string;
    classKey: string;
    name: I18nText;
    envTier?: string;
    siteRegion?: string;
    customFields?: Record<string, unknown>;
  },
) {
  return requestJSON<{ item: CMDBTopologyNodeDTO }>("/api/v1/cmdb/cis", {
    method: "POST",
    token,
    body: payload,
  });
}

export function createCmdbRelation(
  token: string,
  payload: {
    relKey: string;
    sourceCiId: number;
    targetCiId: number;
  },
) {
  return requestJSON<{ relation: { id: number; relKey: string } }>("/api/v1/cmdb/relations", {
    method: "POST",
    token,
    body: payload,
  });
}

export function updateCmdbClassIcon(token: string, classId: number, iconKey: string) {
  return requestJSON<{ class: CMDBClassMetaDTO }>(`/api/v1/cmdb/classes/${classId}/icon`, {
    method: "PATCH",
    token,
    body: { iconKey },
  });
}

// --- M3 Dynamic Bundle Reload, Incident State Machine & Event-Driven SLA DTOs ---

export interface SLATrackerDTO {
  id: string;
  tenantId: number;
  entityRef: string;
  recordId: string;
  policyId: number;
  policyCode: string;
  policyName: I18nText;
  metricType: string;
  status: "RUNNING" | "PAUSED" | "MET" | "BREACHED";
  timerVersion: number;
  targetSeconds: number;
  elapsedWorkSeconds: number;
  remainingSeconds: number;
  lastStateChangeUtc: string;
  warnAtUtc?: string;
  breachAtUtc?: string;
  completedAtUtc?: string;
  updatedAtUtc: string;
}

export interface SLADelayTriggerDTO {
  id: string;
  trackerId: string;
  triggerType: "WARN" | "BREACH";
  timerVersion: number;
  fireAtUtc: string;
  status: "PENDING" | "FIRED" | "OBSOLETE";
  firedAtUtc?: string;
  createdAtUtc: string;
}

export interface IncidentDTO {
  id: string;
  tenantId: number;
  ticketNo: string;
  bundleId: string;
  title: string;
  description: string;
  state: "NEW" | "ASSIGNED" | "IN_PROGRESS" | "PENDING" | "RESOLVED" | "CLOSED";
  allowedNextStates: string[];
  priority: "P1" | "P2" | "P3" | "P4";
  requesterUserId: number;
  assigneeUserId: number;
  assigneeName: I18nText;
  supportGroupId: number;
  supportGroupName: I18nText;
  orgPath: string;
  siteRegion: string;
  primaryCiId: number;
  primaryCiCode: string;
  primaryCiName: I18nText;
  scheduleId: number;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  incidentType: string;
  reportedSource: string;
  sentiment: "POSITIVE" | "NEUTRAL" | "NEGATIVE";
  resolutionNote: string;
  majorIncident: boolean;
  customFields: Record<string, unknown>;
  createdAtUtc: string;
  updatedAtUtc: string;
  resolvedAtUtc?: string;
  sla?: SLATrackerDTO;
}

export interface IncidentActivityDTO {
  id: string;
  incidentId: string;
  actorId: string;
  actorName: string;
  activityType: string;
  visibility: "PUBLIC" | "INTERNAL";
  content: string;
  meta: Record<string, unknown>;
  createdAtUtc: string;
}

export interface LinkedCISummaryDTO {
  id: number;
  ciCode: string;
  name: I18nText;
  classKey: string;
  classPath: string;
  iconKey: string;
  upstreamImpactedCount: number;
  topImpactedCodes: string[];
}

export interface ParticipantSummaryDTO {
  id: string;
  userId: number;
  username: string;
  displayName: I18nText;
  email: string;
  participationRole: string;
  createdAtUtc: string;
}

export interface RelatedRecordSummaryDTO {
  moduleRef: string;
  recordNo: string;
  title: string;
  relationType: string;
  status: string;
}

export interface IncidentDetailDTO {
  incident: IncidentDTO;
  activities: IncidentActivityDTO[];
  triggers: SLADelayTriggerDTO[];
  linkedCi?: LinkedCISummaryDTO;
  participants: ParticipantSummaryDTO[];
  relatedItems: RelatedRecordSummaryDTO[];
}

export interface IncidentAIAssistResultDTO {
  action: string;
  field?: string;
  resultText: string;
  bulletPoints: string[];
  groundedFacts: string[];
  engineMode: string;
  generatedUtc: string;
}

export interface AssigneeOptionDTO {
  userId: number;
  username: string;
  displayName: I18nText;
  email: string;
}

export interface SupportGroupOptionDTO {
  id: number;
  code: string;
  name: I18nText;
}

export interface LicenseRecordDTO {
  id: string;
  tenantId: number;
  licenseKey: string;
  customerOrg: string;
  edition: string;
  maxEngineers: number;
  issuedAtUtc: string;
  expiresAtUtc: string;
  status: "ACTIVE" | "SUPERSEDED" | "REVOKED";
  issuedBy: string;
  salesContact: string;
  notes: string;
  createdAtUtc: string;
}

export interface LicenseStatusDTO {
  licensed: boolean;
  status: "VALID" | "EXPIRING_SOON" | "EXPIRED" | "SEAT_EXCEEDED" | "UNLICENSED";
  expired: boolean;
  seatExceeded: boolean;
  daysRemaining: number;
  maxEngineers: number;
  usedEngineers: number;
  customerOrg: string;
  edition: string;
  expiresAtUtc?: string;
  salesContact: string;
  alertTitle: I18nText;
  alertMessage: I18nText;
  activeLicense?: LicenseRecordDTO;
  evaluatedAtUtc: string;
}

export function reloadSystemBundles(token: string) {
  return requestJSON<{ reloadCount: number; totalBundles: number; lastReloadUtc: string }>(
    "/api/v1/system/bundles/reload",
    { method: "POST", token },
  );
}

export function fetchIncidents(token: string, state?: string, priority?: string) {
  const qs = new URLSearchParams();
  if (state) qs.set("state", state);
  if (priority) qs.set("priority", priority);
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return requestJSON<{ tenantId: number; total: number; items: IncidentDTO[]; serverTimeUtc: string }>(
    `/api/v1/incidents${suffix}`,
    { token },
  );
}

export function fetchIncidentAssignees(token: string) {
  return requestJSON<{ users: AssigneeOptionDTO[]; supportGroups: SupportGroupOptionDTO[] }>(
    "/api/v1/incidents/assignees",
    { token },
  );
}

export function fetchIncidentDetail(token: string, id: string) {
  return requestJSON<{ detail: IncidentDetailDTO; serverTimeUtc: string }>(`/api/v1/incidents/${id}`, { token });
}

export function createIncident(
  token: string,
  payload: {
    title: string;
    description?: string;
    priority?: string;
    primaryCiId?: number;
    assigneeUserId?: number;
    supportGroupId?: number;
    customerName?: string;
    customerEmail?: string;
    customerPhone?: string;
    incidentType?: string;
    reportedSource?: string;
    sentiment?: string;
    resolutionNote?: string;
    majorIncident?: boolean;
    customFields?: Record<string, unknown>;
  },
) {
  return requestJSON<{ detail: IncidentDetailDTO; serverTimeUtc: string }>("/api/v1/incidents", {
    method: "POST",
    token,
    body: payload,
  });
}

export function updateIncidentInline(
  token: string,
  id: string,
  payload: {
    title?: string;
    description?: string;
    priority?: string;
    primaryCiId?: number;
    assigneeUserId?: number;
    supportGroupId?: number;
    customerName?: string;
    customerEmail?: string;
    customerPhone?: string;
    incidentType?: string;
    reportedSource?: string;
    sentiment?: string;
    resolutionNote?: string;
    majorIncident?: boolean;
    customFields?: Record<string, unknown>;
  },
) {
  return requestJSON<{ detail: IncidentDetailDTO; serverTimeUtc: string }>(`/api/v1/incidents/${id}`, {
    method: "PATCH",
    token,
    body: payload,
  });
}

export function transitionIncidentState(token: string, id: string, targetState: string, note?: string) {
  return requestJSON<{ detail: IncidentDetailDTO; serverTimeUtc: string }>(
    `/api/v1/incidents/${id}/transition`,
    { method: "POST", token, body: { targetState, note } },
  );
}

export function addIncidentActivity(
  token: string,
  id: string,
  visibility: "PUBLIC" | "INTERNAL",
  content: string,
) {
  return requestJSON<{ activity: IncidentActivityDTO }>(`/api/v1/incidents/${id}/activities`, {
    method: "POST",
    token,
    body: { visibility, content },
  });
}

export function runIncidentAIAssist(
  token: string,
  id: string,
  payload: {
    action: "SUMMARIZE" | "POLISH" | "ASK";
    field?: "title" | "description" | "resolutionNote";
    text?: string;
    locale?: string;
  },
) {
  return requestJSON<{ result: IncidentAIAssistResultDTO }>(`/api/v1/incidents/${id}/ai-assist`, {
    method: "POST",
    token,
    body: payload,
  });
}

export function dispatchSLATriggers(token: string, simulateAdvanceMinutes = 0) {
  return requestJSON<{
    summary: {
      scannedCount: number;
      firedCount: number;
      obsoleteCount: number;
      sqlStrategy: string;
    };
    serverTimeUtc: string;
  }>("/api/v1/sla/dispatch", {
    method: "POST",
    token,
    body: { simulateAdvanceMinutes },
  });
}

export function fetchSystemLicenseStatus() {
  return requestJSON<{ status: LicenseStatusDTO }>("/api/v1/system/license/status");
}

export function fetchAdminLicenses(token: string) {
  return requestJSON<{ status: LicenseStatusDTO; licenses: LicenseRecordDTO[] }>("/api/v1/admin/licenses", {
    token,
  });
}

export function generateAdminLicense(
  token: string,
  payload: {
    customerOrg: string;
    edition?: string;
    maxEngineers: number;
    validDays?: number;
    expiresAtUtc?: string;
    salesContact?: string;
    notes?: string;
  },
) {
  return requestJSON<{ license: LicenseRecordDTO; status: LicenseStatusDTO }>("/api/v1/admin/licenses/generate", {
    method: "POST",
    token,
    body: payload,
  });
}

export function activateAdminLicense(token: string, licenseKey: string) {
  return requestJSON<{ license: LicenseRecordDTO; status: LicenseStatusDTO }>("/api/v1/admin/licenses/activate", {
    method: "POST",
    token,
    body: { licenseKey },
  });
}

export function revokeAdminLicense(token: string, id: string) {
  return requestJSON<{ status: LicenseStatusDTO }>(`/api/v1/admin/licenses/${id}/revoke`, {
    method: "POST",
    token,
  });
}

// --- M4 DWPC Service Catalog, 7-Node Hybrid Workflow DAG & Goja 200ms Sandbox DTOs ---

export interface CatalogQuestionOptionDTO {
  value: string;
  label: I18nText;
}

export interface CatalogQuestionSpecDTO {
  key: string;
  type: "text" | "textarea" | "richtext" | "select" | "number" | "boolean" | "ci_picker";
  label: I18nText;
  placeholder?: I18nText;
  required: boolean;
  defaultValue?: unknown;
  options?: CatalogQuestionOptionDTO[];
  showWhen?: { field: string; equals: unknown };
}

export interface CatalogItemDTO {
  id: string;
  tenantId: number;
  code: string;
  bundleId: string;
  category: string;
  sectionGroup: "QUICK_ACTION" | "FAVORITE" | "TRENDING" | "ASSET" | "INFRA";
  iconKey: string;
  name: I18nText;
  description: I18nText;
  questions: CatalogQuestionSpecDTO[];
  workflowKey: string;
  defaultPriority: "P1" | "P2" | "P3" | "P4";
  slaHint: I18nText;
  slaPolicyCode: string;
  triggerTargetType: "WORKFLOW_ONLY" | "WORKFLOW_AND_INCIDENT" | "SUB_WORKFLOW";
  visibilityScope: "ALL_USERS" | "END_USERS_ONLY" | "IT_ONLY" | "SPECIFIC_ROLES";
  visibleRoles: string[];
  sortOrder: number;
  spawnIncident: boolean;
  enabled: boolean;
  createdAtUtc: string;
}

export interface RequestActivityDTO {
  id: string;
  requestId: string;
  actorId: string;
  actorName: string;
  visibility: "PUBLIC" | "INTERNAL";
  content: string;
  createdAtUtc: string;
}

export interface ServiceRequestDTO {
  id: string;
  tenantId: number;
  requestNo: string;
  catalogItemId: string;
  catalogItemName: I18nText;
  category: string;
  requesterUserId: number;
  requesterName: string;
  requesterEmail: string;
  requesterPhone: string;
  requesterOrgPath: string;
  requesterSiteRegion: string;
  assigneeUserId: number;
  assigneeName: I18nText;
  supportGroupId: number;
  supportGroupName: I18nText;
  title: string;
  state: string;
  priority: "P1" | "P2" | "P3" | "P4";
  primaryCiId: number;
  answers: Record<string, unknown>;
  resolutionNote: string;
  enrichedMeta: Record<string, unknown>;
  incidentId: string;
  workflowInstanceId: string;
  workflowState: string;
  sla?: SLATrackerDTO;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface ServiceRequestDetailDTO {
  request: ServiceRequestDTO;
  catalogItem?: CatalogItemDTO;
  activities: RequestActivityDTO[];
  triggers: SLADelayTriggerDTO[];
  workflowInstance?: WorkflowInstanceDetailDTO;
}

export type WorkflowNodeType =
  | "START"
  | "END"
  | "APPROVAL"
  | "CONDITION"
  | "PARALLEL_SPLIT"
  | "PARALLEL_JOIN"
  | "SUB_TASK"
  | "CONNECTOR"
  | "AI_AGENT";

export interface WorkflowVariableSpecDTO {
  name: string;
  type: "string" | "number" | "boolean" | "object";
  direction: "INPUT" | "LOCAL" | "OUTPUT";
  defaultValue?: unknown;
  description?: string;
}

export interface WorkflowNodeConfigDTO {
  description?: string;
  entryConditionExpr?: string;
  approvalMode?: "ANY_ONE" | "ALL" | "PERCENTAGE";
  quorumPercent?: number;
  topologyOwnerTraversal?: boolean;
  assigneeUserIds?: number[];
  timeoutAction?: "NONE" | "AUTO_ESCALATE" | "AUTO_APPROVE" | "AUTO_REJECT";
  subTaskTitles?: string[];
  expr?: string;
  connectorType?: "REST_HTTP" | "ACTIVE_DIRECTORY" | "WEBHOOK_IM" | "ANSIBLE_RPA" | "CLOUD_API" | "CMDB_SYNC";
  httpMethod?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  webhookUrl?: string;
  httpHeaders?: Record<string, string>;
  authType?: "NONE" | "BEARER" | "API_KEY" | "BASIC";
  authToken?: string;
  bodyTemplate?: string;
  liveHttp?: boolean;
  timeoutSeconds?: number;
  retryCount?: number;
  outputVarKey?: string;
  asyncCallback?: boolean;
  gojaScript?: string;
  gojaTransformTimeoutMs?: number;
  triggerWorkflowKey?: string;
  promptHint?: string;
  dueWorkMinutes?: number;
}

export interface WorkflowNodeSpecDTO {
  id: string;
  type: WorkflowNodeType;
  label: I18nText;
  config?: WorkflowNodeConfigDTO;
}

export interface WorkflowEdgeSpecDTO {
  id: string;
  source: string;
  target: string;
  label?: I18nText;
  conditionExpr?: string;
  isDefault?: boolean;
}

export interface WorkflowDAGDTO {
  runAs?: string;
  variables?: WorkflowVariableSpecDTO[];
  nodes: WorkflowNodeSpecDTO[];
  edges: WorkflowEdgeSpecDTO[];
}

export interface WorkflowUILayoutDTO {
  direction: "LR" | "TB";
  positions: Record<string, { x: number; y: number }>;
}

export interface WorkflowDefinitionDTO {
  id: string;
  tenantId: number;
  defKey: string;
  version: number;
  name: I18nText;
  description: I18nText;
  bundleId: string;
  dag: WorkflowDAGDTO;
  uiLayout: WorkflowUILayoutDTO;
  status: "ACTIVE" | "SUPERSEDED";
  isImmutable: boolean;
  createdBy: string;
  createdAtUtc: string;
}

export interface WorkflowInstanceDTO {
  id: string;
  tenantId: number;
  instanceNo: string;
  definitionId: string;
  defKey: string;
  defVersion: number;
  entityRef: string;
  recordId: string;
  title: string;
  state: "RUNNING" | "COMPLETED" | "REJECTED" | "CANCELLED";
  context: Record<string, unknown>;
  initiatorUserId: number;
  initiatorName: string;
  startedAtUtc: string;
  completedAtUtc?: string;
  updatedAtUtc: string;
}

export interface WorkflowTokenDTO {
  id: string;
  instanceId: string;
  nodeId: string;
  status: string;
  rowVersion: number;
  branchKey: string;
  payload: Record<string, unknown>;
  updatedAtUtc: string;
}

export interface WorkflowUserTaskDTO {
  id: string;
  instanceId: string;
  tokenId: string;
  nodeId: string;
  nodeType: string;
  title: string;
  assigneeUserId: number;
  assigneeName: string;
  approvalMode: string;
  quorumPercent: number;
  status: "PENDING" | "WAITING_PRE_SIGN" | "COMPLETED" | "CANCELLED";
  decision: string;
  comment: string;
  parentTaskId: string;
  dueAtUtc?: string;
  createdAtUtc: string;
  completedAtUtc?: string;
}

export interface WorkflowStepLogDTO {
  id: string;
  instanceId: string;
  nodeId: string;
  nodeType: string;
  action: string;
  actorName: string;
  detail: Record<string, unknown>;
  durationMs: number;
  createdAtUtc: string;
}

export interface WorkflowInstanceDetailDTO {
  instance: WorkflowInstanceDTO;
  definition: WorkflowDefinitionDTO;
  tokens: WorkflowTokenDTO[];
  tasks: WorkflowUserTaskDTO[];
  stepLogs: WorkflowStepLogDTO[];
  visitedNodeIds: string[];
}

export interface GojaSandboxResultDTO {
  output: unknown;
  elapsedMs: number;
  timedOut: boolean;
  errorMsg?: string;
}

export interface ConnectorExecResultDTO {
  liveExecuted: boolean;
  httpMethod: string;
  resolvedUrl: string;
  statusCode: number;
  attempts: number;
  elapsedMs: number;
  rawResponse?: unknown;
  transformedPayload?: unknown;
  sandboxMs: number;
  timedOut: boolean;
  errorMsg?: string;
}

export interface CatalogAIPolishResultDTO {
  polishedText: string;
  changesSummary: string;
  engineMode: string;
  generatedUtc: string;
}

export function fetchCatalogItems(token: string, category?: string) {
  const qs = category ? `?category=${encodeURIComponent(category)}` : "";
  return requestJSON<{ tenantId: number; items: CatalogItemDTO[] }>(`/api/v1/catalog/items${qs}`, { token });
}

export function submitCatalogRequest(
  token: string,
  payload: {
    catalogItemId: string;
    title?: string;
    priority?: string;
    primaryCiId?: number;
    answers?: Record<string, unknown>;
  },
) {
  return requestJSON<{
    result: { request: ServiceRequestDTO; workflowInstance?: WorkflowInstanceDetailDTO };
    serverTimeUtc: string;
  }>("/api/v1/catalog/requests", { method: "POST", token, body: payload });
}

export function fetchCatalogRequests(token: string) {
  return requestJSON<{ tenantId: number; endUserScope: boolean; requests: ServiceRequestDTO[] }>(
    "/api/v1/catalog/requests",
    { token },
  );
}

export function fetchCatalogRequestDetail(token: string, id: string) {
  return requestJSON<{ detail: ServiceRequestDetailDTO; serverTimeUtc: string }>(`/api/v1/catalog/requests/${id}`, {
    token,
  });
}

export function updateCatalogRequestIT(
  token: string,
  id: string,
  payload: {
    state?: string;
    priority?: string;
    assigneeUserId?: number;
    supportGroupId?: number;
    resolutionNote?: string;
  },
) {
  return requestJSON<{ detail: ServiceRequestDetailDTO; serverTimeUtc: string }>(`/api/v1/catalog/requests/${id}`, {
    method: "PATCH",
    token,
    body: payload,
  });
}

export function addCatalogRequestActivity(
  token: string,
  id: string,
  visibility: "PUBLIC" | "INTERNAL",
  content: string,
) {
  return requestJSON<{ activity: RequestActivityDTO }>(`/api/v1/catalog/requests/${id}/activities`, {
    method: "POST",
    token,
    body: { visibility, content },
  });
}

export function fetchAdminCatalogItems(token: string) {
  return requestJSON<{ tenantId: number; items: CatalogItemDTO[] }>("/api/v1/admin/catalog/items", { token });
}

export interface UpsertCatalogItemPayload {
  code?: string;
  category?: string;
  sectionGroup?: string;
  iconKey?: string;
  name: I18nText;
  description?: I18nText;
  questions?: CatalogQuestionSpecDTO[];
  workflowKey?: string;
  defaultPriority?: string;
  slaHint?: I18nText;
  slaPolicyCode?: string;
  triggerTargetType?: string;
  visibilityScope?: string;
  visibleRoles?: string[];
  sortOrder?: number;
  spawnIncident?: boolean;
  enabled: boolean;
}

export function createAdminCatalogItem(token: string, payload: UpsertCatalogItemPayload) {
  return requestJSON<{ item: CatalogItemDTO }>("/api/v1/admin/catalog/items", {
    method: "POST",
    token,
    body: payload,
  });
}

export function updateAdminCatalogItem(token: string, id: string, payload: UpsertCatalogItemPayload) {
  return requestJSON<{ item: CatalogItemDTO }>(`/api/v1/admin/catalog/items/${id}`, {
    method: "PUT",
    token,
    body: payload,
  });
}

export function deleteAdminCatalogItem(token: string, id: string) {
  return requestJSON<{ deleted: boolean }>(`/api/v1/admin/catalog/items/${id}`, {
    method: "DELETE",
    token,
  });
}

export function fetchWorkflowDefinitions(token: string) {
  return requestJSON<{ definitions: WorkflowDefinitionDTO[] }>("/api/v1/workflows/definitions", { token });
}

export function publishWorkflowDefinition(
  token: string,
  payload: {
    defKey: string;
    name: I18nText;
    description?: I18nText;
    bundleId?: string;
    dag: WorkflowDAGDTO;
    uiLayout: WorkflowUILayoutDTO;
  },
) {
  return requestJSON<{ definition: WorkflowDefinitionDTO }>("/api/v1/workflows/definitions", {
    method: "POST",
    token,
    body: payload,
  });
}

export function fetchWorkflowInstances(token: string) {
  return requestJSON<{ instances: WorkflowInstanceDTO[] }>("/api/v1/workflows/instances", { token });
}

export function fetchWorkflowInstanceDetail(token: string, id: string) {
  return requestJSON<{ detail: WorkflowInstanceDetailDTO; serverTimeUtc: string }>(
    `/api/v1/workflows/instances/${id}`,
    { token },
  );
}

export function resumeWorkflowCallback(
  token: string,
  instanceId: string,
  nodeId?: string,
  payload?: Record<string, unknown>,
) {
  return requestJSON<{ detail: WorkflowInstanceDetailDTO; serverTimeUtc: string }>(
    `/api/v1/workflows/instances/${instanceId}/callback`,
    { method: "POST", token, body: { nodeId, payload } },
  );
}

export function fetchWorkflowTasks(token: string, status?: string, mineOnly = false) {
  const qs = new URLSearchParams();
  if (status) qs.set("status", status);
  if (mineOnly) qs.set("mineOnly", "true");
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return requestJSON<{ tasks: WorkflowUserTaskDTO[] }>(`/api/v1/workflows/tasks${suffix}`, { token });
}

export function actOnWorkflowTask(
  token: string,
  taskId: string,
  payload: {
    action: "APPROVE" | "REJECT" | "RETURN" | "ADD_BEFORE" | "ADD_AFTER" | "DELEGATE";
    comment?: string;
    targetUserId?: number;
    targetNodeId?: string;
  },
) {
  return requestJSON<{ detail: WorkflowInstanceDetailDTO; serverTimeUtc: string }>(
    `/api/v1/workflows/tasks/${taskId}/action`,
    { method: "POST", token, body: payload },
  );
}

export function testGojaSandbox(
  token: string,
  payload: { script: string; input?: Record<string, unknown>; timeoutMs?: number },
) {
  return requestJSON<{ result: GojaSandboxResultDTO }>("/api/v1/workflows/sandbox/test", {
    method: "POST",
    token,
    body: payload,
  });
}

export function testWorkflowConnector(
  token: string,
  payload: {
    connectorType?: string;
    httpMethod?: string;
    webhookUrl: string;
    httpHeaders?: Record<string, string>;
    authType?: string;
    authToken?: string;
    bodyTemplate?: string;
    liveHttp?: boolean;
    timeoutSeconds?: number;
    retryCount?: number;
    gojaScript?: string;
    timeoutMs?: number;
    context?: Record<string, unknown>;
  },
) {
  return requestJSON<{ result: ConnectorExecResultDTO }>("/api/v1/workflows/connector/test", {
    method: "POST",
    token,
    body: payload,
  });
}

export function polishCatalogField(
  token: string,
  payload: {
    catalogName?: string;
    fieldLabel?: string;
    fieldType?: "richtext" | "textarea" | "text";
    text: string;
    locale?: string;
  },
) {
  return requestJSON<{ result: CatalogAIPolishResultDTO }>("/api/v1/catalog/ai-polish", {
    method: "POST",
    token,
    body: payload,
  });
}

// --- End-User Portal Appearance, Custom Banners & Date-Windowed Announcements ---

export interface PortalBannerSlideDTO {
  id: string;
  title: I18nText;
  subtitle: I18nText;
  imageUrl?: string;
  gradient?: string;
  overlayOpacity?: number;
  linkUrl?: string;
}

export interface PortalSiteConfigDTO {
  id: string;
  tenantId: number;
  themePreset: string;
  headerBgColor: string;
  accentColor: string;
  pageBgColor: string;
  brandTitle: I18nText;
  brandSubtitle: I18nText;
  logoUrl?: string;
  searchPlaceholder: I18nText;
  bannerSlides: PortalBannerSlideDTO[];
  updatedBy: string;
  updatedAtUtc: string;
}

export interface PortalAnnouncementDTO {
  id: string;
  tenantId: number;
  title: I18nText;
  content: I18nText;
  level: "INFO" | "WARNING" | "URGENT" | "MAINTENANCE";
  pinned: boolean;
  startDateUtc: string;
  endDateUtc: string;
  enabled: boolean;
  runtimeStatus: "ACTIVE" | "SCHEDULED" | "EXPIRED" | "DISABLED";
  createdBy: string;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export function fetchPortalConfig(token: string) {
  return requestJSON<{
    config: PortalSiteConfigDTO;
    activeAnnouncements: PortalAnnouncementDTO[];
    serverTimeUtc: string;
  }>("/api/v1/portal/config", { token });
}

export function updateAdminPortalConfig(
  token: string,
  payload: {
    themePreset?: string;
    headerBgColor?: string;
    accentColor?: string;
    pageBgColor?: string;
    brandTitle: I18nText;
    brandSubtitle: I18nText;
    logoUrl?: string;
    searchPlaceholder: I18nText;
    bannerSlides: PortalBannerSlideDTO[];
  },
) {
  return requestJSON<{ config: PortalSiteConfigDTO }>("/api/v1/admin/portal/config", {
    method: "PUT",
    token,
    body: payload,
  });
}

export function fetchAdminPortalAnnouncements(token: string) {
  return requestJSON<{ announcements: PortalAnnouncementDTO[]; serverTimeUtc: string }>(
    "/api/v1/admin/portal/announcements",
    { token },
  );
}

export interface UpsertAnnouncementPayload {
  title: I18nText;
  content: I18nText;
  level: "INFO" | "WARNING" | "URGENT" | "MAINTENANCE";
  pinned: boolean;
  startDateUtc: string;
  endDateUtc: string;
  enabled: boolean;
}

export function createAdminPortalAnnouncement(token: string, payload: UpsertAnnouncementPayload) {
  return requestJSON<{ announcement: PortalAnnouncementDTO }>("/api/v1/admin/portal/announcements", {
    method: "POST",
    token,
    body: payload,
  });
}

export function updateAdminPortalAnnouncement(token: string, id: string, payload: UpsertAnnouncementPayload) {
  return requestJSON<{ announcement: PortalAnnouncementDTO }>(`/api/v1/admin/portal/announcements/${id}`, {
    method: "PUT",
    token,
    body: payload,
  });
}

export function deleteAdminPortalAnnouncement(token: string, id: string) {
  return requestJSON<{ deleted: boolean }>(`/api/v1/admin/portal/announcements/${id}`, {
    method: "DELETE",
    token,
  });
}
