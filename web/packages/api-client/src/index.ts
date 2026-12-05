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
