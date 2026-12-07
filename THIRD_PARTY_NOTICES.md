# OpsPlatform v1.0.0-GA Third-Party Open-Source Notices & Compliance Audit

> **Release Version**: `v1.0.0-GA` (Milestone M6 Final OSS Compliance Audit)  
> **Audit Policy**: Strictly permits `MIT`, `Apache-2.0`, `BSD-2-Clause`, `BSD-3-Clause`, `ISC`, and Go standard library equivalents. Strictly prohibits `GPL`, `AGPL`, `LGPL`, `SSPL`, `BUSL`, `BSL-1.1`, and prohibited heavyweight engines (`GORM`, `Flowable`, `Camunda`, `Neo4j`, `n8n`, `Temporal`).

---

## 1. Compliance Audit Executive Verdict

| Audit Dimension | Result | Details |
| :--- | :--- | :--- |
| **Copyleft / Commercial-Restricted Licenses (`GPL`/`AGPL`/`LGPL`/`SSPL`/`BUSL`)** | **0 Violations (PASS)** | Automated scan over all Go modules and frontend `package.json` trees |
| **Prohibited Heavyweight Engines (`GORM`/`Flowable`/`Camunda`/`Neo4j`/`n8n`/`Temporal`)** | **0 Violations (PASS)** | Pure Go lightweight kernel (`sqlx` + `Squirrel` + custom DAG/CMDB/SLA/AI engines) |
| **CGO & Native Shared Library Independence** | **PASS (`CGO_ENABLED=0`)** | 100% static Go binary across `linux/amd64`, `linux/arm64`, `linux/loong64`, `windows/amd64` |
| **Weak File-Level Notice Disclosure (`MPL-2.0`)** | **Transparently Disclosed** | 2 Go modules (`github.com/go-sql-driver/mysql`, `github.com/hashicorp/golang-lru/v2`), unmodified upstream packages |

---

## 2. Backend Go Direct Dependencies (`server/go.mod`)

| Module | Version | License | Purpose |
| :--- | :--- | :--- | :--- |
| `github.com/Masterminds/squirrel` | `v1.5.4` | `MIT` | Parameterized multi-dialect SQL query builder |
| `github.com/casbin/casbin/v2` | `v2.135.0` | `Apache-2.0` | L1 Zero-Trust RBAC action authorization engine |
| `github.com/coreos/go-oidc/v3` | `v3.22.0` | `Apache-2.0` | Enterprise OIDC / SSO identity integration |
| `github.com/danielgtaylor/huma/v2` | `v2.41.0` | `MIT` | Contract-first OpenAPI 3.1 API framework |
| `github.com/dop251/goja` | `2026-12` | `MIT` | Pure-Go JS transformation sandbox (200ms circuit breaker) |
| `github.com/expr-lang/expr` | `v1.18.1` | `MIT` | Strongly-typed rule, routing, and SLA condition evaluator |
| `github.com/go-sql-driver/mysql` | `v1.11.0` | `MPL-2.0` *(weak file-level)* | MySQL 8.0 database driver (unmodified upstream library) |
| `github.com/jackc/pgx/v5` | `v5.13.0` | `MIT` | PostgreSQL 16+ / KingbaseES / openGauss wire driver |
| `github.com/jmoiron/sqlx` | `v1.4.0` | `MIT` | Lightweight SQL scanner and struct mapper |
| `github.com/santhosh-tekuri/jsonschema/v6` | `v6.0.3` | `Apache-2.0` | JSON Schema Draft 2020-12 Bundle & DAG validator |
| `golang.org/x/crypto` | `v0.59.0` | `BSD-3-Clause` | `bcrypt` password hashing & cryptographic primitives |
| `golang.org/x/oauth2` | `v0.38.0` | `BSD-3-Clause` | OAuth 2.0 client protocol support |
| `modernc.org/sqlite` | `v1.64.0` | `BSD-3-Clause` | Pure-Go zero-CGO SQLite fallback for zero-dependency preview |

> **MPL-2.0 Weak File-Level Disclosure**: `github.com/go-sql-driver/mysql` and transitive `github.com/hashicorp/golang-lru/v2` are licensed under Mozilla Public License 2.0 (weak file-level copyleft). OpsPlatform consumes these packages unmodified via standard Go module imports without modifying any MPL-2.0 source files, which is fully compatible with proprietary and commercial enterprise distribution.

---

## 3. Frontend Web Direct Dependencies (`web/`)

| Package | License | Purpose |
| :--- | :--- | :--- |
| `react` / `react-dom` (v19) | `MIT` | Component UI runtime |
| `typescript` (v5) | `Apache-2.0` | Static type checking |
| `vite` / `vite-plugin-pwa` | `MIT` | Frontend bundler and offline PWA service worker generation |
| `tailwindcss` (v4) | `MIT` | Utility CSS engine |
| `@tanstack/react-query` (v5) | `MIT` | Async server-state caching and synchronization |
| `zustand` | `MIT` | Lightweight shell and authentication store |
| `@antv/g6` (v5) | `MIT` | Dynamic CMDB layered topology & impact visualization canvas |
| `@xyflow/react` + `@dagrejs/dagre` | `MIT` | 7-node hybrid workflow DAG visual designer & auto-layout |
| `i18next` / `react-i18next` | `MIT` | Bilingual `zh-CN` / `en-US` internationalization |
| `lucide-react` | `ISC` | Crisp enterprise iconography |

---

## 4. Verification Command

To re-run the full automated license compliance scan at any time:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\3-AI全量自动化自检.ps1"
```
