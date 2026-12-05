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

async function requestJSON<T>(url: string, tenantId = 1001): Promise<{ data: T; clientRttMs: number }> {
  const started = performance.now();
  const res = await fetch(url, {
    headers: {
      Accept: "application/json",
      "X-Tenant-ID": String(tenantId),
    },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} on ${url}`);
  }
  const data = (await res.json()) as T;
  const clientRttMs = Math.round((performance.now() - started) * 100) / 100;
  return { data, clientRttMs };
}

export function fetchSystemHealth(tenantId = 1001) {
  return requestJSON<SystemHealthResponse>("/api/v1/system/health", tenantId);
}

export function fetchSystemBundles(tenantId = 1001) {
  return requestJSON<SystemBundlesResponse>("/api/v1/system/bundles", tenantId);
}
