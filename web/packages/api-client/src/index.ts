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
  modulePermissions?: Record<string, ModulePermDTO>;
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

export function logoutSession(token: string) {
  return requestJSON<{ loggedOut: boolean }>("/api/v1/auth/logout", {
    method: "POST",
    token,
  });
}

export function changeMyPassword(token: string, currentPassword: string, newPassword: string) {
  return requestJSON<{ ok: boolean }>("/api/v1/auth/me/password", {
    method: "POST",
    token,
    body: { currentPassword, newPassword },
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

export interface CMDBImpactChainStepDTO {
  sourceCiId: number;
  sourceCiCode: string;
  targetCiId: number;
  targetCiCode: string;
  relKey: string;
  relLabel: I18nText;
  impactWeight: number;
  strengthLevel: "STRONG" | "MEDIUM" | "WEAK" | string;
}

export interface CMDBImpactedNodeDTO {
  ciId: number;
  ciCode: string;
  name: I18nText;
  classPath: string;
  layer: string;
  depth: number;
  impactScore: number;
  impactPercent?: number;
  impactLevel?: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | string;
  pathCiIds: number[];
  relationChain?: CMDBImpactChainStepDTO[];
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

// --- M5 Change Management (Configurable Category Workflows + CMDB Staging Commit) ---

export type ChangeCategory = "STANDARD" | "NORMAL" | "EMERGENCY";

export interface ChangeCategoryPolicyDTO {
  id: string;
  tenantId: number;
  category: ChangeCategory;
  displayName: I18nText;
  description: I18nText;
  workflowKey: string;
  autoApprove: boolean;
  requireCab: boolean;
  defaultRiskLevel: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  leadTimeHours: number;
  updatedBy: string;
  updatedAtUtc: string;
}

export interface CISnapshotDTO {
  name?: I18nText;
  lifecycleStatus?: string;
  envTier?: string;
  siteRegion?: string;
  customFields?: Record<string, unknown>;
}

export interface CIAttributeDiffDTO {
  field: string;
  before: unknown;
  after: unknown;
}

export interface StagedCIChangeDTO {
  id: string;
  tenantId: number;
  changeId: string;
  ciId: number;
  ciCode: string;
  ciName: I18nText;
  beforeSnapshot: CISnapshotDTO;
  stagedPatch: CISnapshotDTO;
  diffs: CIAttributeDiffDTO[];
  status: "STAGED" | "COMMITTED" | "ROLLED_BACK" | "CANCELLED";
  stagedBy: string;
  stagedAtUtc: string;
  committedAtUtc?: string;
}

export interface ChangeConflictDTO {
  conflictingChangeId: string;
  conflictingChangeNo: string;
  conflictingTitle: string;
  overlapReason: string;
  plannedWindow: string;
}

export interface ChangeActivityDTO {
  id: string;
  changeId: string;
  actorName: string;
  activityType: string;
  visibility: "PUBLIC" | "INTERNAL";
  content: string;
  createdAtUtc: string;
}

export interface ChangeTemplateDTO {
  id: string;
  tenantId: number;
  name: string;
  description: string;
  scope: "PERSONAL" | "PUBLIC";
  ownerUserId: number;
  ownerName: string;
  category: ChangeCategory;
  summaryTemplate: string;
  descriptionTemplate: string;
  impact: string;
  urgency: string;
  priority: string;
  changeReason: string;
  locationCompany: string;
  locationSite: string;
  serviceName: string;
  coordinatorGroup: string;
  implementationPlan: string;
  rollbackPlan: string;
  defaultCiIds: number[];
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface ChangeRequestDTO {
  id: string;
  tenantId: number;
  changeNo: string;
  title: string;
  description: string;
  category: ChangeCategory;
  state: string;
  allowedNextStates: string[];
  riskLevel: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  blastRadiusCount: number;
  conflictCount: number;
  plannedStartUtc: string;
  plannedEndUtc: string;
  implementationPlan: string;
  rollbackPlan: string;
  requesterUserId: number;
  requesterName: string;
  assigneeUserId: number;
  workflowKey: string;
  workflowInstanceId: string;
  cmdbCommitted: boolean;
  cmdbCommittedAtUtc?: string;
  stagedCiCount: number;
  impact: string;
  urgency: string;
  priority: string;
  changeReason: string;
  locationCompany: string;
  locationSite: string;
  customerName: string;
  serviceName: string;
  coordinatorGroup: string;
  templateId: string;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface ChangeDetailDTO {
  change: ChangeRequestDTO;
  policy: ChangeCategoryPolicyDTO;
  stagedCis: StagedCIChangeDTO[];
  impactedServices: string[];
  conflicts: ChangeConflictDTO[];
  activities: ChangeActivityDTO[];
  workflowInstance?: WorkflowInstanceDetailDTO;
}

export function fetchChangePolicies(token: string) {
  return requestJSON<{ policies: ChangeCategoryPolicyDTO[] }>("/api/v1/changes/policies", { token });
}

export function upsertChangePolicy(
  token: string,
  payload: {
    category: ChangeCategory;
    workflowKey: string;
    autoApprove: boolean;
    requireCab: boolean;
    defaultRiskLevel: string;
    leadTimeHours: number;
  },
) {
  return requestJSON<{ policy: ChangeCategoryPolicyDTO }>("/api/v1/admin/changes/policies", {
    method: "PUT",
    token,
    body: payload,
  });
}

export function fetchChanges(token: string, category?: string, state?: string) {
  const qs = new URLSearchParams();
  if (category) qs.set("category", category);
  if (state) qs.set("state", state);
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return requestJSON<{ changes: ChangeRequestDTO[] }>(`/api/v1/changes${suffix}`, { token });
}

export function createChange(
  token: string,
  payload: {
    title: string;
    description?: string;
    category: ChangeCategory;
    plannedStartUtc?: string;
    plannedEndUtc?: string;
    implementationPlan?: string;
    rollbackPlan?: string;
    impact?: string;
    urgency?: string;
    priority?: string;
    changeReason?: string;
    locationCompany?: string;
    locationSite?: string;
    customerName?: string;
    serviceName?: string;
    coordinatorGroup?: string;
    templateId?: string;
    workNote?: string;
    initialCiIds?: number[];
  },
) {
  return requestJSON<{ detail: ChangeDetailDTO; serverTimeUtc: string }>("/api/v1/changes", {
    method: "POST",
    token,
    body: payload,
  });
}

export function updateChangeInline(
  token: string,
  id: string,
  payload: {
    title?: string;
    description?: string;
    impact?: string;
    urgency?: string;
    priority?: string;
    changeReason?: string;
    locationCompany?: string;
    locationSite?: string;
    customerName?: string;
    serviceName?: string;
    coordinatorGroup?: string;
    implementationPlan?: string;
    rollbackPlan?: string;
    plannedStartUtc?: string;
    plannedEndUtc?: string;
  },
) {
  return requestJSON<{ detail: ChangeDetailDTO; serverTimeUtc: string }>(`/api/v1/changes/${id}`, {
    method: "PATCH",
    token,
    body: payload,
  });
}

export function batchStageChangeCIs(token: string, changeId: string, ciIds: number[]) {
  return requestJSON<{ detail: ChangeDetailDTO; serverTimeUtc: string }>(`/api/v1/changes/${changeId}/stage-cis`, {
    method: "POST",
    token,
    body: { ciIds },
  });
}

export function addChangeActivity(
  token: string,
  changeId: string,
  visibility: "PUBLIC" | "INTERNAL",
  content: string,
) {
  return requestJSON<{ activity: ChangeActivityDTO }>(`/api/v1/changes/${changeId}/activities`, {
    method: "POST",
    token,
    body: { visibility, content },
  });
}

export function fetchChangeTemplates(token: string, scope?: "PERSONAL" | "PUBLIC") {
  const qs = scope ? `?scope=${scope}` : "";
  return requestJSON<{ templates: ChangeTemplateDTO[] }>(`/api/v1/changes/templates${qs}`, { token });
}

export function saveChangeAsTemplate(
  token: string,
  changeId: string,
  payload: { name: string; description?: string; scope: "PERSONAL" | "PUBLIC" },
) {
  return requestJSON<{ template: ChangeTemplateDTO }>(`/api/v1/changes/${changeId}/save-template`, {
    method: "POST",
    token,
    body: payload,
  });
}

export function deleteChangeTemplate(token: string, templateId: string) {
  return requestJSON<{ deleted: boolean }>(`/api/v1/changes/templates/${templateId}`, {
    method: "DELETE",
    token,
  });
}

export function fetchChangeDetail(token: string, id: string) {
  return requestJSON<{ detail: ChangeDetailDTO; serverTimeUtc: string }>(`/api/v1/changes/${id}`, { token });
}

export function stageChangeCIAttributes(
  token: string,
  changeId: string,
  payload: { ciId: number; patch: CISnapshotDTO },
) {
  return requestJSON<{ staged: StagedCIChangeDTO; detail: ChangeDetailDTO }>(
    `/api/v1/changes/${changeId}/stage-ci`,
    { method: "POST", token, body: payload },
  );
}

export function removeChangeStagedCI(token: string, changeId: string, ciId: number) {
  return requestJSON<{ detail: ChangeDetailDTO }>(`/api/v1/changes/${changeId}/stage-ci/${ciId}`, {
    method: "DELETE",
    token,
  });
}

export function submitChangeWorkflow(token: string, changeId: string) {
  return requestJSON<{ detail: ChangeDetailDTO; serverTimeUtc: string }>(
    `/api/v1/changes/${changeId}/submit-workflow`,
    { method: "POST", token },
  );
}

export function transitionChangeState(token: string, changeId: string, targetState: string, note?: string) {
  return requestJSON<{ detail: ChangeDetailDTO; serverTimeUtc: string }>(
    `/api/v1/changes/${changeId}/transition`,
    { method: "POST", token, body: { targetState, note } },
  );
}

// --- M5 Pure-Go AI Gateway, PII Redaction, Zero-Privilege MCP & Two-Stage Topology RCA ---

export interface AIGatewayConfigDTO {
  id: string;
  tenantId: number;
  providerMode: "LOCAL_GROUNDED" | "OPENAI_COMPATIBLE";
  fastModel: string;
  reasoningModel: string;
  codingModel: string;
  apiBaseUrl: string;
  apiKeyMasked: string;
  piiRedactionEnabled: boolean;
  updatedBy: string;
  updatedAtUtc: string;
}

export interface PIIRedactMappingDTO {
  token: string;
  category: string;
  preview: string;
}

export interface AICompletionResultDTO {
  tier: string;
  selectedModel: string;
  providerMode: string;
  redactedPrompt: string;
  piiAudit: {
    redactedText: string;
    redactionCount: number;
    mappings: PIIRedactMappingDTO[];
  };
  outputText: string;
  elapsedMs: number;
}

export interface MCPToolSpecDTO {
  name: string;
  riskTier: "L0_READ" | "L1_COLLAB" | "L2_HITL";
  requiredResource: string;
  requiredAction: string;
  descriptionZh: string;
  descriptionEn: string;
  sampleArgsJson: string;
}

export interface MCPApprovalRecordDTO {
  id: string;
  tenantId: number;
  toolName: string;
  riskTier: string;
  callerUserId: number;
  callerName: string;
  args: Record<string, unknown>;
  status: "PENDING" | "EXECUTED" | "REJECTED";
  result?: unknown;
  decidedBy?: string;
  createdAtUtc: string;
  decidedAtUtc?: string;
}

export interface MCPInvokeResultDTO {
  toolName: string;
  riskTier: string;
  status: "EXECUTED" | "AWAITING_HITL_APPROVAL";
  output?: unknown;
  approvalRecord?: MCPApprovalRecordDTO;
  auditNote: string;
}

export interface RCACandidateDTO {
  rank: number;
  ciId: number;
  ciCode: string;
  ciName: string;
  confidence: number;
  suspectChangeNo?: string;
  suspectChangeState?: string;
  evidenceChain: string[];
  recommendedFixZh: string;
  recommendedFixEn: string;
}

export interface TopologyRCAResultDTO {
  targetCiId: number;
  targetCiCode: string;
  targetIncidentNo?: string;
  stage1PrunedNodes: number;
  stage1CorrelatedChanges: number;
  stage1CorrelatedIncidents: number;
  stage1PruningMs: number;
  stage2SynthesisMs: number;
  summaryZh: string;
  summaryEn: string;
  candidates: RCACandidateDTO[];
  antiHallucination: {
    passed: boolean;
    verifiedCiCodes: string[];
    verifiedChangeNos: string[];
    verifiedTicketNos: string[];
    rejectedCitations: string[];
  };
  generatedAtUtc: string;
}

export function fetchAIGatewayConfig(token: string) {
  return requestJSON<{ config: AIGatewayConfigDTO }>("/api/v1/ai/gateway/config", { token });
}

export function updateAIGatewayConfig(
  token: string,
  payload: {
    providerMode: "LOCAL_GROUNDED" | "OPENAI_COMPATIBLE";
    fastModel: string;
    reasoningModel: string;
    codingModel: string;
    apiBaseUrl?: string;
    apiKey?: string;
    piiRedactionEnabled: boolean;
  },
) {
  return requestJSON<{ config: AIGatewayConfigDTO }>("/api/v1/admin/ai/gateway/config", {
    method: "PUT",
    token,
    body: payload,
  });
}

export function runAIGatewayComplete(
  token: string,
  payload: { tier: "FAST" | "REASONING" | "CODING"; prompt: string; locale?: string },
) {
  return requestJSON<{ result: AICompletionResultDTO }>("/api/v1/ai/gateway/complete", {
    method: "POST",
    token,
    body: payload,
  });
}

export function fetchMCPTools(token: string) {
  return requestJSON<{ tools: MCPToolSpecDTO[] }>("/api/v1/ai/mcp/tools", { token });
}

export function invokeMCPTool(token: string, toolName: string, args: Record<string, unknown>) {
  return requestJSON<{ result: MCPInvokeResultDTO }>("/api/v1/ai/mcp/invoke", {
    method: "POST",
    token,
    body: { toolName, args },
  });
}

export function fetchMCPApprovals(token: string, status?: string) {
  const qs = status ? `?status=${encodeURIComponent(status)}` : "";
  return requestJSON<{ approvals: MCPApprovalRecordDTO[] }>(`/api/v1/ai/mcp/approvals${qs}`, { token });
}

export function decideMCPApproval(token: string, id: string, approve: boolean) {
  return requestJSON<{ approval: MCPApprovalRecordDTO }>(`/api/v1/ai/mcp/approvals/${id}/decide`, {
    method: "POST",
    token,
    body: { approve },
  });
}

export function runTopologyRCA(
  token: string,
  payload: { incidentId?: number; ciId?: number; locale?: string },
) {
  return requestJSON<{ result: TopologyRCAResultDTO }>("/api/v1/ai/rca/topology", {
    method: "POST",
    token,
    body: payload,
  });
}

// --- M5 Five-Gate Vibecoding Declarative Factory ---

export interface VibeGateResultDTO {
  gateNumber: number;
  gateName: string;
  passed: boolean;
  durationMs: number;
  summary: string;
  details?: string[];
}

export interface VibeDiffEntryDTO {
  target: string;
  action: string;
  before?: string;
  after: string;
}

export interface VibeSessionDTO {
  id: string;
  tenantId: number;
  prompt: string;
  targetBundleId: string;
  status: "READY_FOR_DIFF" | "PUBLISHED" | "FAILED";
  healingRounds: number;
  gates: VibeGateResultDTO[];
  artifact: {
    bundleManifest: Record<string, unknown>;
    workflowKey: string;
    workflowName: I18nText;
    workflowDag: WorkflowDAGDTO;
  };
  diffEntries: VibeDiffEntryDTO[];
  publishedAtUtc?: string;
  createdBy: string;
  createdAtUtc: string;
}

export function fetchVibeSessions(token: string) {
  return requestJSON<{ sessions: VibeSessionDTO[] }>("/api/v1/vibecoding/sessions", { token });
}

export function generateVibeBundle(
  token: string,
  payload: { prompt: string; targetBundleId?: string; simulateSelfHeal?: boolean },
) {
  return requestJSON<{ session: VibeSessionDTO }>("/api/v1/vibecoding/generate", {
    method: "POST",
    token,
    body: payload,
  });
}

export function publishVibeSession(token: string, id: string) {
  return requestJSON<{ session: VibeSessionDTO }>(`/api/v1/vibecoding/sessions/${id}/publish`, {
    method: "POST",
    token,
  });
}


// --- Enterprise Foundation, Workflow Delete/Binding, Universal Attachments, CMDB Detail & Explorer, Org/Calendar CRUD ---

export function deleteWorkflowDefinition(token: string, defId: string | number) {
  return requestJSON<{ deleted: boolean }>(`/api/v1/workflows/definitions/${encodeURIComponent(String(defId))}`, {
    method: "DELETE",
    token,
  });
}

export interface ModuleWorkflowBindingDTO {
  id: number;
  tenantId: number;
  moduleKey: "incident" | "change" | "service_request";
  subKey: string;
  workflowKey: string;
  autoLaunch: boolean;
  updatedBy: string;
  updatedAtUtc: string;
}

export function fetchModuleWorkflowBindings(token: string, moduleKey?: string) {
  const qs = moduleKey ? `?moduleKey=${encodeURIComponent(moduleKey)}` : "";
  return requestJSON<{ bindings: ModuleWorkflowBindingDTO[] }>(`/api/v1/workflows/module-bindings${qs}`, {
    token,
  });
}

export function upsertModuleWorkflowBinding(
  token: string,
  payload: { moduleKey: "incident" | "change" | "service_request"; subKey?: string; workflowKey: string; autoLaunch?: boolean },
) {
  return requestJSON<{ binding: ModuleWorkflowBindingDTO }>("/api/v1/workflows/module-bindings", {
    method: "PUT",
    token,
    body: payload,
  });
}

export function launchIncidentWorkflow(token: string, incidentId: string, workflowKey?: string) {
  return requestJSON<{ incidentId: string; workflowKey: string; instance: WorkflowInstanceDetailDTO }>(
    `/api/v1/incidents/${incidentId}/launch-workflow`,
    {
      method: "POST",
      token,
      body: { workflowKey },
    },
  );
}

// Universal Attachments (<= 5 files per record, < 20MB per file)

export type AttachmentEntityType = "incident" | "change" | "service_request" | "cmdb_ci" | "workflow";

export interface AttachmentDTO {
  id: string;
  tenantId: number;
  entityType: AttachmentEntityType;
  recordId: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  uploadedBy: number;
  uploadedByName: string;
  createdAtUtc: string;
}

export function fetchAttachments(token: string, entityType: AttachmentEntityType, recordId: string) {
  return requestJSON<{ attachments: AttachmentDTO[]; maxFiles: number; maxSizeMb: number }>(
    `/api/v1/attachments?entityType=${encodeURIComponent(entityType)}&recordId=${encodeURIComponent(recordId)}`,
    { token },
  );
}

export async function uploadAttachment(
  token: string,
  entityType: AttachmentEntityType,
  recordId: string,
  file: File,
): Promise<{ data: { attachment: AttachmentDTO } }> {
  const form = new FormData();
  form.append("entityType", entityType);
  form.append("recordId", recordId);
  form.append("file", file);
  const res = await fetch("/api/v1/attachments/upload", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  const json = (await res.json().catch(() => ({}))) as { attachment?: AttachmentDTO; detail?: string };
  if (!res.ok || !json.attachment) {
    throw new Error(json.detail || `Upload failed (HTTP ${res.status})`);
  }
  return { data: { attachment: json.attachment } };
}

export function deleteAttachment(token: string, id: string) {
  return requestJSON<{ deleted: boolean }>(`/api/v1/attachments/${id}`, {
    method: "DELETE",
    token,
  });
}

export function getAttachmentDownloadUrl(token: string, id: string): string {
  return `/api/v1/attachments/${id}/download?token=${encodeURIComponent(token)}`;
}

// CMDB CI Detail, Cross-Module Links, People Links & ±3-Hop Centered Explorer

export interface CMDBCIProfileDTO extends CMDBTopologyNodeDTO {
  tenantId: number;
  classId: number;
  ownerUserId: number;
  orgPath: string;
  supportGroupId: number;
  companyName: string;
  siteName: string;
  description: string;
  impact: string;
  urgency: string;
  productCategory: string;
  tagNumber: string;
  serialNumber: string;
  manufacturer: string;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface CMDBCIRelatedAssetDTO {
  relationId: number;
  relKey: string;
  direction: "PARENT" | "CHILD";
  label: I18nText;
  otherCiId: number;
  otherCiCode: string;
  otherCiName: I18nText;
  otherClassKey: string;
  otherLayer: string;
  otherIconKey: string;
  otherStatus: string;
  otherEnvTier: string;
}

export interface CMDBCIRecordLinkDTO {
  id: string;
  targetType: "INCIDENT" | "CHANGE" | "SERVICE_REQUEST";
  targetId: string;
  targetNo: string;
  targetTitle: string;
  targetState: string;
  relationType: string;
  autoLinked: boolean;
  createdBy: string;
  createdAtUtc: string;
}

export interface CMDBCIPersonLinkDTO {
  id: string;
  personType: "USER" | "SUPPORT_GROUP";
  targetId: number;
  targetName: string;
  roleLabel: string;
  createdAtUtc: string;
}

export interface CMDBCIActivityDTO {
  id: string;
  ciId: number;
  activityType: string;
  content: string;
  authorUserId: number;
  authorName: string;
  createdAtUtc: string;
}

export interface CMDBCIDetailDTO {
  ci: CMDBCIProfileDTO;
  relatedAssets: CMDBCIRelatedAssetDTO[];
  relatedItems: CMDBCIRecordLinkDTO[];
  people: CMDBCIPersonLinkDTO[];
  activities: CMDBCIActivityDTO[];
}

export interface CMDBCenteredSubgraphDTO {
  centerCiId: number;
  maxHops: number;
  nodes: CMDBTopologyNodeDTO[];
  edges: CMDBTopologyEdgeDTO[];
  nodeDepths: Record<string, number>;
  neighborCounts: Record<string, number>;
}

export function fetchCmdbCIDetail(token: string, ciId: number) {
  return requestJSON<{ detail: CMDBCIDetailDTO; serverTimeUtc: string }>(`/api/v1/cmdb/cis/${ciId}`, { token });
}

export function updateCmdbCI(
  token: string,
  ciId: number,
  payload: {
    name?: I18nText;
    lifecycleStatus?: string;
    envTier?: string;
    siteRegion?: string;
    companyName?: string;
    siteName?: string;
    description?: string;
    impact?: string;
    urgency?: string;
    productCategory?: string;
    tagNumber?: string;
    serialNumber?: string;
    manufacturer?: string;
    customFields?: Record<string, unknown>;
  },
) {
  return requestJSON<{ detail: CMDBCIDetailDTO }>(`/api/v1/cmdb/cis/${ciId}`, {
    method: "PATCH",
    token,
    body: payload,
  });
}

export function addCmdbCIActivity(token: string, ciId: number, content: string, activityType = "NOTE") {
  return requestJSON<{ activity: CMDBCIActivityDTO }>(`/api/v1/cmdb/cis/${ciId}/activities`, {
    method: "POST",
    token,
    body: { content, activityType },
  });
}

export function linkCmdbCIRecord(
  token: string,
  ciId: number,
  payload: { targetType: "INCIDENT" | "CHANGE" | "SERVICE_REQUEST"; targetId: string; targetNo: string; targetTitle: string; relationType?: string },
) {
  return requestJSON<{ link: CMDBCIRecordLinkDTO }>(`/api/v1/cmdb/cis/${ciId}/records`, {
    method: "POST",
    token,
    body: payload,
  });
}

export function unlinkCmdbCIRecord(token: string, ciId: number, linkId: string) {
  return requestJSON<{ deleted: boolean }>(`/api/v1/cmdb/cis/${ciId}/records/${linkId}`, {
    method: "DELETE",
    token,
  });
}

export function linkCmdbCIPerson(
  token: string,
  ciId: number,
  payload: { personType: "USER" | "SUPPORT_GROUP"; targetId: number; targetName: string; roleLabel?: string },
) {
  return requestJSON<{ link: CMDBCIPersonLinkDTO }>(`/api/v1/cmdb/cis/${ciId}/people`, {
    method: "POST",
    token,
    body: payload,
  });
}

export function unlinkCmdbCIPerson(token: string, ciId: number, linkId: string) {
  return requestJSON<{ deleted: boolean }>(`/api/v1/cmdb/cis/${ciId}/people/${linkId}`, {
    method: "DELETE",
    token,
  });
}

export function deleteCmdbRelation(token: string, relId: number) {
  return requestJSON<{ deleted: boolean }>(`/api/v1/cmdb/relations/${relId}`, {
    method: "DELETE",
    token,
  });
}

export function fetchCmdbCenteredSubgraph(token: string, ciId: number, hops = 3) {
  return requestJSON<{ subgraph: CMDBCenteredSubgraphDTO; serverTimeUtc: string }>(
    `/api/v1/cmdb/topology/subgraph/${ciId}?hops=${hops}`,
    { token },
  );
}

export function expandCmdbNodeNeighbors(token: string, ciId: number) {
  return requestJSON<{ subgraph: CMDBCenteredSubgraphDTO; serverTimeUtc: string }>(
    `/api/v1/cmdb/topology/expand/${ciId}`,
    { token },
  );
}

// Enterprise Multi-Layer Org Hierarchy & Work Calendar CRUD

export interface CompanyDTO {
  id: number;
  code: string;
  name: I18nText;
  companyType: "GROUP" | "SUBSIDIARY" | "CUSTOMER" | "VENDOR" | string;
  defaultTimezone: string;
  status: string;
}

export interface EnterpriseSiteDTO {
  id: number;
  companyId: number;
  code: string;
  name: I18nText;
  regionCode: string;
  siteGroup: string;
  timezone: string;
}

export interface EnterpriseOrgUnitDTO {
  id: number;
  companyId: number;
  parentId: number;
  orgPath: string;
  code: string;
  name: I18nText;
  siteId: number;
}

export interface EnterpriseSupportGroupDTO {
  id: number;
  orgUnitId: number;
  code: string;
  name: I18nText;
  siteId: number;
  scheduleId: number;
  scheduleName: I18nText;
  memberCount: number;
}

export interface EnterpriseUserDTO {
  id: number;
  companyId: number;
  username: string;
  email: string;
  displayName: I18nText;
  orgUnitId: number;
  siteId: number;
  preferredTimezone: string;
  preferredLocale: string;
  jobTitle: string;
  phone: string;
  status: string;
  roles: string[];
  hasPassword?: boolean;
  passwordMasked?: string;
}

export interface EnterpriseRoleDTO {
  id: number;
  roleCode: string;
  name: I18nText;
  description: I18nText;
  permissions: string[];
  isSystem: boolean;
}

export interface EnterpriseRoleBindingDTO {
  id: number;
  subjectType: string;
  subjectId: number;
  roleCode: string;
  scopeType: string;
  scopeValue: string;
}

export interface OrgHierarchyResponse {
  tenantId: number;
  companies: CompanyDTO[];
  sites: EnterpriseSiteDTO[];
  orgUnits: EnterpriseOrgUnitDTO[];
  supportGroups: EnterpriseSupportGroupDTO[];
  users: EnterpriseUserDTO[];
  roles: EnterpriseRoleDTO[];
  roleBindings: EnterpriseRoleBindingDTO[];
  serverTimeUtc: string;
}

export function fetchOrgHierarchy(token: string) {
  return requestJSON<OrgHierarchyResponse>("/api/v1/org/hierarchy", { token });
}

export function createOrgCompany(
  token: string,
  payload: { code: string; name: I18nText; companyType?: string; defaultTimezone?: string },
) {
  return requestJSON<{ ok: boolean; id: number }>("/api/v1/org/companies", { method: "POST", token, body: payload });
}

export function deleteOrgCompany(token: string, id: number) {
  return requestJSON<{ deleted: boolean }>(`/api/v1/org/companies/${id}`, { method: "DELETE", token });
}

export function createOrgSite(
  token: string,
  payload: { companyId?: number; code: string; name: I18nText; regionCode: string; siteGroup?: string; timezone: string },
) {
  return requestJSON<{ ok: boolean; id: number }>("/api/v1/org/sites", { method: "POST", token, body: payload });
}

export function deleteOrgSite(token: string, id: number) {
  return requestJSON<{ deleted: boolean }>(`/api/v1/org/sites/${id}`, { method: "DELETE", token });
}

export function createOrgUnit(
  token: string,
  payload: { companyId?: number; parentId?: number; code: string; name: I18nText; siteId?: number },
) {
  return requestJSON<{ ok: boolean; id: number }>("/api/v1/org/units", { method: "POST", token, body: payload });
}

export function deleteOrgUnit(token: string, id: number) {
  return requestJSON<{ deleted: boolean }>(`/api/v1/org/units/${id}`, { method: "DELETE", token });
}

export function createSupportGroup(
  token: string,
  payload: { orgUnitId: number; code: string; name: I18nText; siteId: number; scheduleId: number },
) {
  return requestJSON<{ ok: boolean; id: number }>("/api/v1/org/support-groups", { method: "POST", token, body: payload });
}

export function updateSupportGroup(
  token: string,
  id: number,
  payload: { name?: I18nText; orgUnitId?: number; siteId?: number; scheduleId?: number },
) {
  return requestJSON<{ ok: boolean; id: number }>(`/api/v1/org/support-groups/${id}`, { method: "PATCH", token, body: payload });
}

export function deleteSupportGroup(token: string, id: number) {
  return requestJSON<{ deleted: boolean }>(`/api/v1/org/support-groups/${id}`, { method: "DELETE", token });
}

export function createOrgUser(
  token: string,
  payload: {
    companyId?: number;
    username: string;
    email: string;
    displayName: I18nText;
    password?: string;
    orgUnitId?: number;
    siteId?: number;
    supportGroupId?: number;
    preferredTimezone?: string;
    jobTitle?: string;
    phone?: string;
    roleCode?: string;
    roleCodes?: string[];
    scopeType?: string;
    scopeValue?: string;
  },
) {
  return requestJSON<{ ok: boolean; id: number }>("/api/v1/org/users", { method: "POST", token, body: payload });
}

export function updateOrgUser(
  token: string,
  id: number,
  payload: {
    companyId?: number;
    email?: string;
    displayName?: I18nText;
    password?: string;
    orgUnitId?: number;
    siteId?: number;
    supportGroupId?: number;
    preferredTimezone?: string;
    jobTitle?: string;
    phone?: string;
    status?: string;
    roleCode?: string;
    roleCodes?: string[];
  },
) {
  return requestJSON<{ ok: boolean; id: number }>(`/api/v1/org/users/${id}`, { method: "PATCH", token, body: payload });
}

export function deleteOrgUser(token: string, id: number) {
  return requestJSON<{ deleted: boolean }>(`/api/v1/org/users/${id}`, { method: "DELETE", token });
}

export function createOrgRole(
  token: string,
  payload: { roleCode: string; name: I18nText; description?: I18nText; permissions?: string[] },
) {
  return requestJSON<{ ok: boolean; id: number }>("/api/v1/org/roles", { method: "POST", token, body: payload });
}

export function createOrgRoleBinding(
  token: string,
  payload: { subjectType?: string; subjectId: number; roleCode: string; scopeType?: string; scopeValue?: string },
) {
  return requestJSON<{ ok: boolean; id: number }>("/api/v1/org/role-bindings", { method: "POST", token, body: payload });
}

export function deleteOrgRoleBinding(token: string, id: number) {
  return requestJSON<{ deleted: boolean }>(`/api/v1/org/role-bindings/${id}`, { method: "DELETE", token });
}

export function createWorkSchedule(
  token: string,
  payload: { code: string; name: I18nText; timezone: string; weeklyShifts: Record<string, ShiftSegmentDTO[]> },
) {
  return requestJSON<{ ok: boolean; id: number }>("/api/v1/calendars/schedules", { method: "POST", token, body: payload });
}

export function updateWorkSchedule(
  token: string,
  id: number,
  payload: { name?: I18nText; timezone?: string; weeklyShifts?: Record<string, ShiftSegmentDTO[]> },
) {
  return requestJSON<{ ok: boolean; id: number }>(`/api/v1/calendars/schedules/${id}`, { method: "PUT", token, body: payload });
}

export function deleteWorkSchedule(token: string, id: number) {
  return requestJSON<{ deleted: boolean }>(`/api/v1/calendars/schedules/${id}`, { method: "DELETE", token });
}

export function createScheduleOverride(
  token: string,
  scheduleId: number,
  payload: { overrideDate: string; overrideType: "HOLIDAY" | "MAKEUP_WORKDAY" | "CUSTOM_SHIFT"; shifts?: ShiftSegmentDTO[]; reason: I18nText },
) {
  return requestJSON<{ ok: boolean; id: number }>(`/api/v1/calendars/schedules/${scheduleId}/overrides`, {
    method: "POST",
    token,
    body: payload,
  });
}

export function deleteScheduleOverride(token: string, id: number) {
  return requestJSON<{ deleted: boolean }>(`/api/v1/calendars/overrides/${id}`, { method: "DELETE", token });
}


// --- Enterprise Analytics & Reports Module (Editable Presets + Custom CRUD) ---

export type ReportModuleKey = "overview" | "incident" | "change" | "service_request" | "cmdb";
export type ReportChartType = "BAR" | "PIE" | "HORIZONTAL_BAR" | "TABLE";

export interface ReportDefinitionDTO {
  id: string;
  tenantId: number;
  code: string;
  moduleKey: ReportModuleKey;
  name: I18nText;
  description: I18nText;
  chartType: ReportChartType;
  groupByField: string;
  metricType: string;
  filters: Record<string, string>;
  isPreset: boolean;
  createdBy: string;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface ReportBucketDTO {
  key: string;
  label: string;
  count: number;
  percent: number;
}

export interface ReportExecutionDTO {
  report: ReportDefinitionDTO;
  total: number;
  buckets: ReportBucketDTO[];
  summaryKpis: { label: string; value: string }[];
  executedAtUtc: string;
}

export function fetchReports(token: string, moduleKey?: string) {
  const qs = moduleKey && moduleKey !== "all" ? `?moduleKey=${encodeURIComponent(moduleKey)}` : "";
  return requestJSON<{ reports: ReportDefinitionDTO[] }>(`/api/v1/reports${qs}`, { token });
}

export function createReport(
  token: string,
  payload: {
    code?: string;
    moduleKey: ReportModuleKey;
    name: I18nText;
    description?: I18nText;
    chartType?: ReportChartType;
    groupByField?: string;
    filters?: Record<string, string>;
  },
) {
  return requestJSON<{ report: ReportDefinitionDTO }>("/api/v1/reports", { method: "POST", token, body: payload });
}

export function updateReport(
  token: string,
  id: string,
  payload: {
    moduleKey: ReportModuleKey;
    name: I18nText;
    description?: I18nText;
    chartType?: ReportChartType;
    groupByField?: string;
    filters?: Record<string, string>;
  },
) {
  return requestJSON<{ report: ReportDefinitionDTO }>(`/api/v1/reports/${encodeURIComponent(id)}`, {
    method: "PUT",
    token,
    body: payload,
  });
}

export function deleteReport(token: string, id: string) {
  return requestJSON<{ deleted: boolean }>(`/api/v1/reports/${encodeURIComponent(id)}`, {
    method: "DELETE",
    token,
  });
}

export function runReport(token: string, id: string) {
  return requestJSON<{ execution: ReportExecutionDTO }>(`/api/v1/reports/${encodeURIComponent(id)}/run`, { token });
}


// --- CMDB Class Manager CRUD & Platform-Wide Global Fuzzy Search ---

export interface CMDBClassAttributeInput {
  name: string;
  type: string;
  label: I18nText;
  required?: boolean;
}

export function createCmdbClass(
  token: string,
  payload: {
    classKey: string;
    parentPath?: string;
    displayName: I18nText;
    description: I18nText;
    isAbstract?: boolean;
    layer?: string;
    iconKey?: string;
    traits?: string[];
    attributes?: CMDBClassAttributeInput[];
  },
) {
  return requestJSON<{ class: CMDBClassMetaDTO }>("/api/v1/cmdb/classes", {
    method: "POST",
    token,
    body: payload,
  });
}

export function updateCmdbClass(
  token: string,
  classId: number,
  payload: {
    displayName?: I18nText;
    description?: I18nText;
    layer?: string;
    iconKey?: string;
    isAbstract?: boolean;
    traits?: string[];
    attributes?: CMDBClassAttributeInput[];
  },
) {
  return requestJSON<{ class: CMDBClassMetaDTO }>(`/api/v1/cmdb/classes/${classId}`, {
    method: "PATCH",
    token,
    body: payload,
  });
}

export function deleteCmdbClass(token: string, classId: number) {
  return requestJSON<{ deleted: boolean }>(`/api/v1/cmdb/classes/${classId}`, {
    method: "DELETE",
    token,
  });
}

export interface GlobalSearchHitDTO {
  moduleKey: "incidents" | "changes" | "requests" | "cmdb" | "workflow" | "reports";
  recordId: string;
  code: string;
  title: string;
  status: string;
  extra: string;
}

export function globalFuzzySearch(token: string, q: string) {
  return requestJSON<{ query: string; total: number; hits: GlobalSearchHitDTO[] }>(
    `/api/v1/search/global?q=${encodeURIComponent(q)}`,
    { token },
  );
}

// --- Admin AI Model Configuration & Token Usage Analytics ---

export interface AIModelConfigDTO {
  id: string;
  tenantId: number;
  name: string;
  provider: string;
  deploymentType: "PUBLIC" | "LOCAL";
  modelId: string;
  tier: "FAST" | "REASONING" | "CODING" | string;
  baseUrl: string;
  apiKeyMasked: string;
  hasApiKey: boolean;
  maxTokens: number;
  temperature: number;
  timeoutMs: number;
  inputPricePer1k: number;
  outputPricePer1k: number;
  currency: "CNY" | "USD" | string;
  isDefault: boolean;
  enabled: boolean;
  extraParams: Record<string, unknown>;
  description: string;
  createdBy: string;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface UpsertAIModelConfigInput {
  name: string;
  provider: string;
  deploymentType: "PUBLIC" | "LOCAL";
  modelId: string;
  tier?: string;
  baseUrl: string;
  apiKey?: string;
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  inputPricePer1k?: number;
  outputPricePer1k?: number;
  currency?: string;
  isDefault?: boolean;
  enabled?: boolean;
  extraParams?: Record<string, unknown>;
  description?: string;
}

export interface AIModelTestResultDTO {
  modelId: string;
  name: string;
  deploymentType: string;
  reachable: boolean;
  latencyMs: number;
  message: string;
}

export interface AITokenUsageLogDTO {
  id: string;
  tenantId: number;
  modelConfigId: string;
  modelName: string;
  provider: string;
  deploymentType: "PUBLIC" | "LOCAL" | string;
  userId: number;
  username: string;
  userDisplayName: string;
  moduleKey: string;
  workflowKey: string;
  workflowName: string;
  recordRef: string;
  operation: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costAmount: number;
  currency: string;
  latencyMs: number;
  status: string;
  createdAtUtc: string;
}

export interface AIUsageTimeBucketDTO {
  bucket: string;
  calls: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costAmount: number;
}

export interface AIUsageModelAggDTO {
  modelName: string;
  provider: string;
  deploymentType: string;
  calls: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costAmount: number;
  sharePct: number;
}

export interface AIUsageUserAggDTO {
  userId: number;
  username: string;
  userDisplayName: string;
  calls: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costAmount: number;
  topWorkflow: string;
  sharePct: number;
}

export interface AIUsageWorkflowAggDTO {
  moduleKey: string;
  workflowKey: string;
  workflowName: string;
  calls: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costAmount: number;
  sharePct: number;
}

export interface AIUsageAnalyticsSummaryDTO {
  granularity: "day" | "week" | "month" | string;
  startDate: string;
  endDate: string;
  totalCalls: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  totalCostCny: number;
  activeModels: number;
  activeUsers: number;
  activeWorkflows: number;
  avgLatencyMs: number;
  byTime: AIUsageTimeBucketDTO[];
  byModel: AIUsageModelAggDTO[];
  byUser: AIUsageUserAggDTO[];
  byWorkflow: AIUsageWorkflowAggDTO[];
  logs: AITokenUsageLogDTO[];
}

export function fetchAIModels(token: string) {
  return requestJSON<{ models: AIModelConfigDTO[] }>("/api/v1/ai/models", { token });
}

export function createAIModel(token: string, payload: UpsertAIModelConfigInput) {
  return requestJSON<{ model: AIModelConfigDTO }>("/api/v1/ai/models", {
    method: "POST",
    token,
    body: payload,
  });
}

export function updateAIModel(token: string, id: string, payload: UpsertAIModelConfigInput) {
  return requestJSON<{ model: AIModelConfigDTO }>(`/api/v1/ai/models/${encodeURIComponent(id)}`, {
    method: "PUT",
    token,
    body: payload,
  });
}

export function deleteAIModel(token: string, id: string) {
  return requestJSON<{ deleted: boolean }>(`/api/v1/ai/models/${encodeURIComponent(id)}`, {
    method: "DELETE",
    token,
  });
}

export function testAIModel(token: string, id: string) {
  return requestJSON<{ result: AIModelTestResultDTO }>(`/api/v1/ai/models/${encodeURIComponent(id)}/test`, {
    method: "POST",
    token,
  });
}

export function fetchAIUsageAnalytics(
  token: string,
  params: {
    startDate?: string;
    endDate?: string;
    granularity?: "day" | "week" | "month";
    modelName?: string;
    userId?: number;
    moduleKey?: string;
    workflowKey?: string;
    q?: string;
  } = {},
) {
  const sp = new URLSearchParams();
  if (params.startDate) sp.set("startDate", params.startDate);
  if (params.endDate) sp.set("endDate", params.endDate);
  if (params.granularity) sp.set("granularity", params.granularity);
  if (params.modelName) sp.set("modelName", params.modelName);
  if (params.userId) sp.set("userId", String(params.userId));
  if (params.moduleKey) sp.set("moduleKey", params.moduleKey);
  if (params.workflowKey) sp.set("workflowKey", params.workflowKey);
  if (params.q) sp.set("q", params.q);
  const qs = sp.toString();
  return requestJSON<{ summary: AIUsageAnalyticsSummaryDTO }>(
    `/api/v1/ai/usage/analytics${qs ? `?${qs}` : ""}`,
    { token },
  );
}

// --- Admin Active Directory (AD / Azure AD / OpenLDAP) & Notification Engine ---

export interface DirectorySyncScopeDTO {
  targetOus: string[];
  targetGroups: string[];
  userFilter: string;
  syncOrgs: boolean;
  syncUsers: boolean;
  syncGroups: boolean;
  autoDisableMissing: boolean;
}

export interface DirectoryAttrMappingDTO {
  sourceField: string;
  targetField: string;
  label: string;
  required: boolean;
}

export interface DirectoryConfigDTO {
  id: string;
  tenantId: number;
  name: string;
  directoryType: "AD_LDAP" | "AZURE_AD" | "OPENLDAP";
  enabled: boolean;
  serverUrl: string;
  tenantDomain: string;
  bindIdentity: string;
  secretMasked: string;
  hasSecret: boolean;
  baseDn: string;
  useTls: boolean;
  syncScope: DirectorySyncScopeDTO;
  attributeMapping: DirectoryAttrMappingDTO[];
  syncFrequency: "MANUAL" | "EVERY_15M" | "HOURLY" | "DAILY_0200" | "WEEKLY" | "CUSTOM" | string;
  cronExpr: string;
  defaultRoleCode: string;
  lastSyncAtUtc: string;
  lastSyncStatus: string;
  lastSyncSummary: string;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface UpsertDirectoryConfigInput {
  name: string;
  directoryType: "AD_LDAP" | "AZURE_AD" | "OPENLDAP";
  enabled?: boolean;
  serverUrl: string;
  tenantDomain?: string;
  bindIdentity?: string;
  secret?: string;
  baseDn?: string;
  useTls?: boolean;
  syncScope?: DirectorySyncScopeDTO;
  attributeMapping?: DirectoryAttrMappingDTO[];
  syncFrequency?: string;
  cronExpr?: string;
  defaultRoleCode?: string;
}

export interface DirectorySyncLogDTO {
  id: string;
  configId: string;
  directoryName: string;
  directoryType: string;
  triggerMode: string;
  status: string;
  scannedCount: number;
  createdCount: number;
  updatedCount: number;
  disabledCount: number;
  durationMs: number;
  detailMsg: string;
  executedBy: string;
  createdAtUtc: string;
}

export function fetchAdminDirectories(token: string) {
  return requestJSON<{ directories: DirectoryConfigDTO[] }>("/api/v1/admin/directories", { token });
}

export function createAdminDirectory(token: string, payload: UpsertDirectoryConfigInput) {
  return requestJSON<{ directory: DirectoryConfigDTO }>("/api/v1/admin/directories", { method: "POST", token, body: payload });
}

export function updateAdminDirectory(token: string, id: string, payload: UpsertDirectoryConfigInput) {
  return requestJSON<{ directory: DirectoryConfigDTO }>(`/api/v1/admin/directories/${encodeURIComponent(id)}`, { method: "PUT", token, body: payload });
}

export function deleteAdminDirectory(token: string, id: string) {
  return requestJSON<{ deleted: boolean }>(`/api/v1/admin/directories/${encodeURIComponent(id)}`, { method: "DELETE", token });
}

export function testAdminDirectory(token: string, id: string) {
  return requestJSON<{ result: { ok: boolean; latencyMs: number; message: string } }>(`/api/v1/admin/directories/${encodeURIComponent(id)}/test`, { method: "POST", token });
}

export function syncAdminDirectory(token: string, id: string) {
  return requestJSON<{ log: DirectorySyncLogDTO }>(`/api/v1/admin/directories/${encodeURIComponent(id)}/sync`, { method: "POST", token });
}

export function fetchAdminDirectoryLogs(token: string) {
  return requestJSON<{ logs: DirectorySyncLogDTO[] }>("/api/v1/admin/directories/logs", { token });
}

export interface NotifyChannelDTO {
  id: string;
  tenantId: number;
  name: string;
  channelType: "EMAIL" | "WECOM" | "FEISHU";
  providerPreset: string;
  enabled: boolean;
  isDefault: boolean;
  config: Record<string, unknown>;
  secretMasked: string;
  hasSecret: boolean;
  rateLimitPerMin: number;
  retryCount: number;
  description: string;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface UpsertNotifyChannelInput {
  name: string;
  channelType: "EMAIL" | "WECOM" | "FEISHU";
  providerPreset?: string;
  enabled?: boolean;
  isDefault?: boolean;
  config?: Record<string, unknown>;
  secret?: string;
  rateLimitPerMin?: number;
  retryCount?: number;
  description?: string;
}

export interface NotifyTemplateDTO {
  id: string;
  tenantId: number;
  code: string;
  name: string;
  eventKey: string;
  channelType: "ALL" | "EMAIL" | "WECOM" | "FEISHU" | string;
  subjectTpl: string;
  bodyTpl: string;
  msgFormat: "MARKDOWN" | "HTML" | "INTERACTIVE_CARD" | string;
  enabled: boolean;
  isPreset: boolean;
  updatedAtUtc: string;
}

export interface UpsertNotifyTemplateInput {
  code?: string;
  name: string;
  eventKey: string;
  channelType?: string;
  subjectTpl: string;
  bodyTpl: string;
  msgFormat?: string;
  enabled?: boolean;
}

export interface NotifyLogDTO {
  id: string;
  channelId: string;
  channelName: string;
  channelType: string;
  templateCode: string;
  recipient: string;
  subject: string;
  status: string;
  errorMsg: string;
  latencyMs: number;
  createdAtUtc: string;
}

export function fetchNotifyChannels(token: string) {
  return requestJSON<{ channels: NotifyChannelDTO[] }>("/api/v1/admin/notify/channels", { token });
}

export function createNotifyChannel(token: string, payload: UpsertNotifyChannelInput) {
  return requestJSON<{ channel: NotifyChannelDTO }>("/api/v1/admin/notify/channels", { method: "POST", token, body: payload });
}

export function updateNotifyChannel(token: string, id: string, payload: UpsertNotifyChannelInput) {
  return requestJSON<{ channel: NotifyChannelDTO }>(`/api/v1/admin/notify/channels/${encodeURIComponent(id)}`, { method: "PUT", token, body: payload });
}

export function deleteNotifyChannel(token: string, id: string) {
  return requestJSON<{ deleted: boolean }>(`/api/v1/admin/notify/channels/${encodeURIComponent(id)}`, { method: "DELETE", token });
}

export function testNotifyChannel(token: string, id: string, payload: { recipient?: string; templateCode?: string }) {
  return requestJSON<{ log: NotifyLogDTO }>(`/api/v1/admin/notify/channels/${encodeURIComponent(id)}/test`, { method: "POST", token, body: payload });
}

export function fetchNotifyTemplates(token: string) {
  return requestJSON<{ templates: NotifyTemplateDTO[] }>("/api/v1/admin/notify/templates", { token });
}

export function createNotifyTemplate(token: string, payload: UpsertNotifyTemplateInput) {
  return requestJSON<{ template: NotifyTemplateDTO }>("/api/v1/admin/notify/templates", { method: "POST", token, body: payload });
}

export function updateNotifyTemplate(token: string, id: string, payload: UpsertNotifyTemplateInput) {
  return requestJSON<{ template: NotifyTemplateDTO }>(`/api/v1/admin/notify/templates/${encodeURIComponent(id)}`, { method: "PUT", token, body: payload });
}

export function deleteNotifyTemplate(token: string, id: string) {
  return requestJSON<{ deleted: boolean }>(`/api/v1/admin/notify/templates/${encodeURIComponent(id)}`, { method: "DELETE", token });
}

export function fetchNotifyLogs(token: string) {
  return requestJSON<{ logs: NotifyLogDTO[] }>("/api/v1/admin/notify/logs", { token });
}

// --- Universal Plug-and-Play Task Management, Global Field-Level Audit Trail & Module RBAC Matrix ---

export interface TaskDTO {
  id: string;
  tenantId: number;
  moduleKey: string;
  recordId: string;
  recordNo: string;
  seqNo: number;
  title: string;
  description: string;
  status: "PENDING" | "IN_PROGRESS" | "BLOCKED" | "COMPLETED" | "CANCELLED" | string;
  assigneeUserId: number;
  assigneeName: string;
  plannedStartUtc: string;
  plannedEndUtc: string;
  actualCompletedUtc: string;
  createdBy: string;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface CreateTaskPayload {
  moduleKey: string;
  recordId: string;
  recordNo?: string;
  seqNo?: number;
  title: string;
  description?: string;
  status?: string;
  assigneeUserId?: number;
  assigneeName?: string;
  plannedStartUtc?: string;
  plannedEndUtc?: string;
  actualCompletedUtc?: string;
}

export interface UpdateTaskPayload {
  seqNo?: number;
  title?: string;
  description?: string;
  status?: string;
  assigneeUserId?: number;
  assigneeName?: string;
  plannedStartUtc?: string;
  plannedEndUtc?: string;
  actualCompletedUtc?: string;
}

export interface AuditLogDTO {
  id: string;
  tenantId: number;
  moduleKey: string;
  recordId: string;
  recordNo: string;
  actorUserId: number;
  actorName: string;
  actionType: "CREATE" | "UPDATE" | "STATE_CHANGE" | "TASK" | "LINK" | "DELETE" | string;
  fieldKey: string;
  fieldLabel: string;
  oldValue: string;
  newValue: string;
  summary: string;
  createdAtUtc: string;
}

export interface ModuleDescriptorDTO {
  key: string;
  portal: "ops" | "admin" | "end_user" | string;
  groupZh: string;
  groupEn: string;
  nameZh: string;
  nameEn: string;
  source: "BUILTIN" | "BUNDLE" | string;
}

export interface ModulePermDTO {
  moduleKey: string;
  canView: boolean;
  canCreate: boolean;
  canEdit: boolean;
}

export interface RoleSummaryDTO {
  id: number;
  roleCode: string;
  name: I18nText;
  description: I18nText;
  isSystem: boolean;
}

export interface RoleModuleMatrixDTO {
  modules: ModuleDescriptorDTO[];
  roles: RoleSummaryDTO[];
  matrix: Record<string, Record<string, ModulePermDTO>>;
}

export function fetchTasks(token: string, moduleKey: string, recordId: string) {
  return requestJSON<{ tasks: TaskDTO[] }>(
    `/api/v1/tasks?moduleKey=${encodeURIComponent(moduleKey)}&recordId=${encodeURIComponent(recordId)}`,
    { token },
  );
}

export function createTask(token: string, payload: CreateTaskPayload) {
  return requestJSON<{ task: TaskDTO }>("/api/v1/tasks", { method: "POST", token, body: payload });
}

export function updateTask(token: string, id: string, payload: UpdateTaskPayload) {
  return requestJSON<{ task: TaskDTO }>(`/api/v1/tasks/${encodeURIComponent(id)}`, { method: "PATCH", token, body: payload });
}

export function deleteTask(token: string, id: string) {
  return requestJSON<{ deleted: boolean }>(`/api/v1/tasks/${encodeURIComponent(id)}`, { method: "DELETE", token });
}

export function reorderTasks(
  token: string,
  payload: { moduleKey: string; recordId: string; items: { id: number; seqNo: number }[] },
) {
  return requestJSON<{ tasks: TaskDTO[] }>("/api/v1/tasks/reorder", { method: "PUT", token, body: payload });
}

export function fetchAuditLogs(token: string, moduleKey: string, recordId: string, limit = 80) {
  return requestJSON<{ logs: AuditLogDTO[] }>(
    `/api/v1/audit-logs?moduleKey=${encodeURIComponent(moduleKey)}&recordId=${encodeURIComponent(recordId)}&limit=${limit}`,
    { token },
  );
}

export function fetchRoleModuleMatrix(token: string) {
  return requestJSON<{ matrix: RoleModuleMatrixDTO }>("/api/v1/iam/module-matrix", { token });
}

export function saveRoleModuleMatrix(token: string, roleCode: string, permissions: ModulePermDTO[]) {
  return requestJSON<{ ok: boolean }>(`/api/v1/iam/roles/${encodeURIComponent(roleCode)}/matrix`, {
    method: "PUT",
    token,
    body: { permissions },
  });
}
