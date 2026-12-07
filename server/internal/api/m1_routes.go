package api

import (
	"context"
	"encoding/json"
	"errors"
	"math"
	"net/http"
	"strings"
	"time"

	sq "github.com/Masterminds/squirrel"
	"github.com/danielgtaylor/huma/v2"

	"ops-platform/server/internal/kernel/auth"
	"ops-platform/server/internal/kernel/authz"
	"ops-platform/server/internal/kernel/calendar"
	"ops-platform/server/internal/kernel/dialect"
	"ops-platform/server/internal/kernel/governance"
	"ops-platform/server/internal/kernel/metadata"
)

type dbUserRow struct {
	ID                int64  `db:"id"`
	TenantID          int64  `db:"tenant_id"`
	Username          string `db:"username"`
	Email             string `db:"email"`
	DisplayNameJSON   string `db:"display_name_json"`
	PasswordHash      string `db:"password_hash"`
	OrgUnitID         int64  `db:"org_unit_id"`
	SiteID            int64  `db:"site_id"`
	PreferredTimezone string `db:"preferred_timezone"`
	PreferredLocale   string `db:"preferred_locale"`
	Status            string `db:"status"`
}

type dbSiteRow struct {
	ID         int64  `db:"id"`
	TenantID   int64  `db:"tenant_id"`
	Code       string `db:"code"`
	NameJSON   string `db:"name_json"`
	RegionCode string `db:"region_code"`
	Timezone   string `db:"timezone"`
}

type dbOrgRow struct {
	ID       int64  `db:"id"`
	TenantID int64  `db:"tenant_id"`
	ParentID int64  `db:"parent_id"`
	OrgPath  string `db:"org_path"`
	Code     string `db:"code"`
	NameJSON string `db:"name_json"`
	SiteID   int64  `db:"site_id"`
}

type dbSupportGroupRow struct {
	ID         int64  `db:"id"`
	TenantID   int64  `db:"tenant_id"`
	OrgUnitID  int64  `db:"org_unit_id"`
	Code       string `db:"code"`
	NameJSON   string `db:"name_json"`
	SiteID     int64  `db:"site_id"`
	ScheduleID int64  `db:"schedule_id"`
}

type dbScheduleRow struct {
	ID               int64  `db:"id"`
	TenantID         int64  `db:"tenant_id"`
	Code             string `db:"code"`
	NameJSON         string `db:"name_json"`
	Timezone         string `db:"timezone"`
	WeeklyShiftsJSON string `db:"weekly_shifts_json"`
}

type dbOverrideRow struct {
	ID           int64  `db:"id"`
	TenantID     int64  `db:"tenant_id"`
	ScheduleID   int64  `db:"schedule_id"`
	OverrideDate string `db:"override_date"`
	OverrideType string `db:"override_type"`
	ShiftsJSON   string `db:"shifts_json"`
	ReasonJSON   string `db:"reason_json"`
}

type dbOIDCRow struct {
	ID              int64  `db:"id"`
	TenantID        int64  `db:"tenant_id"`
	Code            string `db:"code"`
	DisplayNameJSON string `db:"display_name_json"`
	IssuerURL       string `db:"issuer_url"`
	ClientID        string `db:"client_id"`
	RedirectURL     string `db:"redirect_url"`
	Scopes          string `db:"scopes"`
	Enabled         int    `db:"enabled"`
}

func decodeI18n(raw string) metadata.I18nText {
	var out metadata.I18nText
	_ = json.Unmarshal([]byte(raw), &out)
	return out
}

// --- Huma DTOs for M1 ---

type LoginInput struct {
	Body struct {
		TenantCode string `json:"tenantCode" required:"true" doc:"Tenant code (e.g., demo or subsidiary)"`
		Username   string `json:"username" required:"true"`
		Password   string `json:"password" required:"true"`
	}
}

type UserProfileDTO struct {
	TenantID          int64                       `json:"tenantId"`
	TenantCode        string                      `json:"tenantCode"`
	TenantName        metadata.I18nText           `json:"tenantName"`
	UserID            int64                       `json:"userId"`
	Username          string                      `json:"username"`
	Email             string                      `json:"email"`
	DisplayName       metadata.I18nText           `json:"displayName"`
	OrgUnitID         int64                       `json:"orgUnitId"`
	OrgPath           string                      `json:"orgPath"`
	SiteID            int64                       `json:"siteId"`
	SiteRegion        string                      `json:"siteRegion"`
	PreferredTimezone string                      `json:"preferredTimezone"`
	SiteTimezone      string                      `json:"siteTimezone"`
	TenantTimezone    string                      `json:"tenantTimezone"`
	TimezoneResolved  calendar.TimezoneResolution `json:"timezoneResolved"`
	Locale            string                              `json:"locale"`
	Bindings          []authz.RoleBinding                 `json:"bindings"`
	ModulePermissions map[string]governance.ModulePermDTO `json:"modulePermissions"`
}

type LoginOutput struct {
	Body struct {
		AccessToken   string         `json:"accessToken"`
		TokenType     string         `json:"tokenType"`
		ExpiresInSec  int64          `json:"expiresInSec"`
		Profile       UserProfileDTO `json:"profile"`
		ServerTimeUTC string         `json:"serverTimeUtc"`
	}
}

type AuthHeaderInput struct {
	Authorization string `header:"Authorization" doc:"Bearer JWT token"`
}

type MeOutput struct {
	Body struct {
		Profile       UserProfileDTO `json:"profile"`
		ServerTimeUTC string         `json:"serverTimeUtc"`
	}
}

type UpdatePreferencesInput struct {
	Authorization string `header:"Authorization"`
	Body          struct {
		PreferredTimezone string `json:"preferredTimezone,omitempty" doc:"IANA timezone or empty string to fall back to site/tenant"`
		PreferredLocale   string `json:"preferredLocale,omitempty" doc:"zh-CN or en-US"`
	}
}

type ChangeMyPasswordInput struct {
	Authorization string `header:"Authorization"`
	Body          struct {
		CurrentPassword string `json:"currentPassword" required:"true"`
		NewPassword     string `json:"newPassword" required:"true"`
	}
}

type LogoutOutput struct {
	Body struct {
		LoggedOut bool `json:"loggedOut"`
	}
}

type DemoAccountItem struct {
	TenantCode  string            `json:"tenantCode"`
	TenantID    int64             `json:"tenantId"`
	Username    string            `json:"username"`
	DemoHint    string            `json:"demoHint"`
	RoleSummary metadata.I18nText `json:"roleSummary"`
	ScopeHint   string            `json:"scopeHint"`
}

type DemoAccountsOutput struct {
	Body struct {
		Accounts []DemoAccountItem `json:"accounts"`
	}
}

type OIDCProviderItem struct {
	ID               int64             `json:"id"`
	Code             string            `json:"code"`
	DisplayName      metadata.I18nText `json:"displayName"`
	IssuerURL        string            `json:"issuerUrl"`
	ClientID         string            `json:"clientId"`
	RedirectURL      string            `json:"redirectUrl"`
	Scopes           string            `json:"scopes"`
	Enabled          bool              `json:"enabled"`
	AuthorizationURL string            `json:"authorizationUrl"`
	DiscoveryUsed    bool              `json:"discoveryUsed"`
}

type OIDCProvidersOutput struct {
	Body struct {
		TenantID  int64              `json:"tenantId"`
		Providers []OIDCProviderItem `json:"providers"`
	}
}

type CreateOIDCProviderInput struct {
	Authorization string `header:"Authorization"`
	Body          struct {
		Code        string            `json:"code" required:"true"`
		DisplayName metadata.I18nText `json:"displayName" required:"true"`
		IssuerURL   string            `json:"issuerUrl" required:"true"`
		ClientID    string            `json:"clientId" required:"true"`
		RedirectURL string            `json:"redirectUrl" required:"true"`
		Scopes      string            `json:"scopes,omitempty"`
	}
}

type OrgOverviewOutput struct {
	Body struct {
		TenantID        int64             `json:"tenantId"`
		TenantCode      string            `json:"tenantCode"`
		TenantName      metadata.I18nText `json:"tenantName"`
		DefaultTimezone string            `json:"defaultTimezone"`
		Sites           []struct {
			ID         int64             `json:"id"`
			Code       string            `json:"code"`
			Name       metadata.I18nText `json:"name"`
			RegionCode string            `json:"regionCode"`
			Timezone   string            `json:"timezone"`
		} `json:"sites"`
		OrgUnits []struct {
			ID       int64             `json:"id"`
			ParentID int64             `json:"parentId"`
			OrgPath  string            `json:"orgPath"`
			Code     string            `json:"code"`
			Name     metadata.I18nText `json:"name"`
			SiteID   int64             `json:"siteId"`
		} `json:"orgUnits"`
		SupportGroups []struct {
			ID         int64             `json:"id"`
			OrgUnitID  int64             `json:"orgUnitId"`
			Code       string            `json:"code"`
			Name       metadata.I18nText `json:"name"`
			SiteID     int64             `json:"siteId"`
			ScheduleID int64             `json:"scheduleId"`
		} `json:"supportGroups"`
		ServerTimeUTC string `json:"serverTimeUtc"`
	}
}

type CalendarOverrideDTO struct {
	ID           int64                   `json:"id"`
	ScheduleID   int64                   `json:"scheduleId"`
	OverrideDate string                  `json:"overrideDate"`
	OverrideType string                  `json:"overrideType"`
	Shifts       []calendar.ShiftSegment `json:"shifts"`
	Reason       metadata.I18nText       `json:"reason"`
}

type CalendarScheduleDTO struct {
	ID           int64                            `json:"id"`
	Code         string                           `json:"code"`
	Name         metadata.I18nText                `json:"name"`
	Timezone     string                           `json:"timezone"`
	WeeklyShifts map[string][]calendar.ShiftSegment `json:"weeklyShifts"`
	Overrides    []CalendarOverrideDTO            `json:"overrides"`
}

type CalendarsListOutput struct {
	Body struct {
		TenantID      int64                 `json:"tenantId"`
		Schedules     []CalendarScheduleDTO `json:"schedules"`
		ServerTimeUTC string                `json:"serverTimeUtc"`
	}
}

type CreateCalendarOverrideInput struct {
	Authorization string `header:"Authorization"`
	Body          struct {
		ScheduleID   int64                   `json:"scheduleId" required:"true"`
		OverrideDate string                  `json:"overrideDate" required:"true" doc:"YYYY-MM-DD in schedule local timezone"`
		OverrideType string                  `json:"overrideType" required:"true" doc:"HOLIDAY | MAKEUP_WORKDAY | CUSTOM_SHIFT"`
		Shifts       []calendar.ShiftSegment `json:"shifts,omitempty"`
		Reason       metadata.I18nText       `json:"reason" required:"true"`
	}
}

type CreateCalendarOverrideOutput struct {
	Body struct {
		Override CalendarOverrideDTO `json:"override"`
	}
}

type SimulateCalendarInput struct {
	Authorization string `header:"Authorization"`
	Body          struct {
		ScheduleID      int64  `json:"scheduleId" required:"true"`
		StartUTC        string `json:"startUtc" required:"true" doc:"RFC3339 UTC timestamp"`
		WorkMinutes     int64  `json:"workMinutes" required:"true" doc:"Working minutes to add"`
		DisplayTimezone string `json:"displayTimezone,omitempty" doc:"Optional display IANA timezone override"`
	}
}

type SimulateCalendarOutput struct {
	Body struct {
		Result        calendar.SimulationResult `json:"result"`
		ServerTimeUTC string                    `json:"serverTimeUtc"`
	}
}

type ScopePreviewInput struct {
	Authorization string `header:"Authorization"`
	Body          struct {
		Action string `json:"action,omitempty" doc:"read or write (defaults to read)"`
		Limit  int    `json:"limit,omitempty"`
		Offset int    `json:"offset,omitempty"`
	}
}

type ScopePreviewOutput struct {
	Body struct {
		TenantID            int64                   `json:"tenantId"`
		UserID              int64                   `json:"userId"`
		Username            string                  `json:"username"`
		RequestedAction     string                  `json:"requestedAction"`
		Allowed             bool                    `json:"allowed"`
		DenyReason          string                  `json:"denyReason,omitempty"`
		AuthorizedRoles     []string                `json:"authorizedRoles"`
		ActiveScopeBranches []string                `json:"activeScopeBranches"`
		L3ParticipantUsed   bool                    `json:"l3ParticipantUsed"`
		CompiledCTESQL      string                  `json:"compiledCteSql"`
		QueryLatencyMS      float64                 `json:"queryLatencyMs"`
		Records             []authz.ScopeDemoRecord `json:"records"`
		ServerTimeUTC       string                  `json:"serverTimeUtc"`
	}
}

func (s *Server) registerM1Routes() {
	// 1. Demo accounts guide endpoint (public M1 demo helper)
	huma.Register(s.api, huma.Operation{
		OperationID: "list-demo-accounts",
		Method:      http.MethodGet,
		Path:        "/api/v1/auth/demo-accounts",
		Summary:     "List M1 demo personas for quick role & isolation verification",
		Tags:        []string{"Auth & IAM"},
	}, func(_ context.Context, _ *struct{}) (*DemoAccountsOutput, error) {
		out := &DemoAccountsOutput{}
		out.Body.Accounts = []DemoAccountItem{
			{
				TenantCode:  "demo",
				TenantID:    1001,
				Username:    "superadmin",
				DemoHint:    "admin",
				RoleSummary: metadata.I18nText{ZhCN: "平台超级管理员（应用许可签发/续期）", EnUS: "Platform Super Admin (License Governance)"},
				ScopeHint:   "SUPER_ADMIN + LICENSE_KEY_SIGNER",
			},
			{
				TenantCode:  "demo",
				TenantID:    1001,
				Username:    "admin",
				DemoHint:    "admin",
				RoleSummary: metadata.I18nText{ZhCN: "租户管理员（全量可写）", EnUS: "Tenant Admin (Full R/W)"},
				ScopeHint:   "L2:TENANT_ALL(*)",
			},
			{
				TenantCode:  "demo",
				TenantID:    1001,
				Username:    "ops_east",
				DemoHint:    "admin",
				RoleSummary: metadata.I18nText{ZhCN: "华东运维工程师（子树+支持组+L3协同）", EnUS: "East Ops Engineer (Subtree+Group+L3)"},
				ScopeHint:   "L2:ORG_SUBTREE + SUPPORT_GROUP + L3:WATCHLIST",
			},
			{
				TenantCode:  "demo",
				TenantID:    1001,
				Username:    "auditor_bj",
				DemoHint:    "admin",
				RoleSummary: metadata.I18nText{ZhCN: "华北站点审计员（只读+脱敏）", EnUS: "North Site Auditor (Read-Only+Masked)"},
				ScopeHint:   "L1:READ-ONLY + L2:SITE_REGION(CN-NORTH) + L4:MASK",
			},
			{
				TenantCode:  "demo",
				TenantID:    1001,
				Username:    "employee_li",
				DemoHint:    "admin",
				RoleSummary: metadata.I18nText{ZhCN: "最终用户（仅可见自助服务目录与我的请求）", EnUS: "End User (Self-Service Catalog Portal Only)"},
				ScopeHint:   "END_USER_PORTAL_ONLY (REQUESTER)",
			},
			{
				TenantCode:  "subsidiary",
				TenantID:    2002,
				Username:    "sub_admin",
				DemoHint:    "admin",
				RoleSummary: metadata.I18nText{ZhCN: "子公司租户 #2002 管理员（L0 强隔离）", EnUS: "Subsidiary #2002 Admin (L0 Isolated)"},
				ScopeHint:   "L0:TENANT_2002 + L2:TENANT_ALL(*)",
			},
		}
		return out, nil
	})

	// 2. Multi-tenant login
	huma.Register(s.api, huma.Operation{
		OperationID: "auth-login",
		Method:      http.MethodPost,
		Path:        "/api/v1/auth/login",
		Summary:     "Multi-tenant credential login returning Bearer JWT and resolved timezone",
		Tags:        []string{"Auth & IAM"},
	}, func(ctx context.Context, input *LoginInput) (*LoginOutput, error) {
		if s.db == nil {
			return nil, huma.Error503ServiceUnavailable("database unavailable")
		}
		tenant, err := s.db.LookupTenantByCode(ctx, input.Body.TenantCode)
		if err != nil {
			return nil, huma.Error401Unauthorized("invalid tenant code or credentials")
		}

		tctx := dialect.WithTenantContext(ctx, dialect.TenantContext{
			TenantID: tenant.ID,
			ActorID:  input.Body.Username,
		})

		qUser, argsUser, _ := s.db.Builder().
			Select("id", "tenant_id", "username", "email", "display_name_json", "password_hash", "org_unit_id", "site_id", "preferred_timezone", "preferred_locale", "status").
			From("iam_user").
			Where(sq.Eq{"tenant_id": tenant.ID, "username": strings.TrimSpace(input.Body.Username)}).
			Limit(1).
			ToSql()

		var u dbUserRow
		if err := s.db.GetTenant(tctx, &u, qUser, argsUser...); err != nil {
			return nil, huma.Error401Unauthorized("invalid tenant code or credentials")
		}
		if !auth.VerifyPassword(u.PasswordHash, input.Body.Password) {
			return nil, huma.Error401Unauthorized("invalid tenant code or credentials")
		}

		profile, err := s.buildUserProfile(tctx, tenant, &u)
		if err != nil {
			return nil, huma.Error500InternalServerError("failed to resolve user profile", err)
		}

		roleSet := make(map[string]struct{})
		var roles []string
		for _, b := range profile.Bindings {
			if _, ok := roleSet[b.RoleCode]; !ok {
				roleSet[b.RoleCode] = struct{}{}
				roles = append(roles, b.RoleCode)
			}
		}

		token, err := s.tokens.Sign(auth.AuthClaims{
			TenantID:          tenant.ID,
			TenantCode:        tenant.Code,
			UserID:            u.ID,
			Username:          u.Username,
			OrgUnitID:         u.OrgUnitID,
			OrgPath:           profile.OrgPath,
			SiteID:            u.SiteID,
			SiteRegion:        profile.SiteRegion,
			EffectiveTimezone: profile.TimezoneResolved.EffectiveTimezone,
			Locale:            u.PreferredLocale,
			Roles:             roles,
		}, time.Now().UTC())
		if err != nil {
			return nil, huma.Error500InternalServerError("failed to sign token", err)
		}

		_ = s.db.AppendAuditLog(tctx, "auth.login", "iam_user:"+u.Username, `{"method":"password"}`)

		out := &LoginOutput{}
		out.Body.AccessToken = token
		out.Body.TokenType = "Bearer"
		out.Body.ExpiresInSec = 12 * 3600
		out.Body.Profile = *profile
		out.Body.ServerTimeUTC = time.Now().UTC().Format(time.RFC3339)
		return out, nil
	})

	// 2b. Logout with audit log
	huma.Register(s.api, huma.Operation{
		OperationID: "auth-logout",
		Method:      http.MethodPost,
		Path:        "/api/v1/auth/logout",
		Summary:     "Log out current user session and append security audit entry",
		Tags:        []string{"Auth & IAM"},
	}, func(ctx context.Context, input *AuthHeaderInput) (*LogoutOutput, error) {
		if claims, tctx, err := s.authenticateBearer(ctx, input.Authorization); err == nil && claims != nil {
			_ = s.db.AppendAuditLog(tctx, "auth.logout", "iam_user:"+claims.Username, `{"method":"manual"}`)
		}
		out := &LogoutOutput{}
		out.Body.LoggedOut = true
		return out, nil
	})

	// 2c. Self-service password change (requires verifying current password)
	huma.Register(s.api, huma.Operation{
		OperationID: "auth-change-my-password",
		Method:      http.MethodPost,
		Path:        "/api/v1/auth/me/password",
		Summary:     "Change current logged-in user's password after verifying current password",
		Tags:        []string{"Auth & IAM"},
	}, func(ctx context.Context, input *ChangeMyPasswordInput) (*GenericOKOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		newPwd := strings.TrimSpace(input.Body.NewPassword)
		if len(newPwd) < 4 {
			return nil, huma.Error400BadRequest("新密码长度不能少于 4 位")
		}
		var pwdHash string
		qU, aU, _ := s.db.Builder().Select("password_hash").From("iam_user").Where(sq.Eq{"tenant_id": claims.TenantID, "id": claims.UserID}).Limit(1).ToSql()
		if err := s.db.GetTenant(tctx, &pwdHash, qU, aU...); err != nil {
			return nil, huma.Error404NotFound("user not found")
		}
		if !auth.VerifyPassword(pwdHash, input.Body.CurrentPassword) {
			return nil, huma.Error400BadRequest("当前密码验证失败，请重新输入")
		}
		nextHash, err := auth.HashPassword(newPwd)
		if err != nil {
			return nil, huma.Error500InternalServerError("hash password failed", err)
		}
		qUpd, aUpd, _ := s.db.Builder().Update("iam_user").Set("password_hash", nextHash).Where(sq.Eq{"tenant_id": claims.TenantID, "id": claims.UserID}).ToSql()
		if err := s.db.ExecTenant(tctx, qUpd, aUpd...); err != nil {
			return nil, huma.Error500InternalServerError("update password failed", err)
		}
		_ = s.db.AppendAuditLog(tctx, "auth.change_password", "iam_user:"+claims.Username, `{"self":true}`)
		out := &GenericOKOutput{}
		out.Body.OK = true
		return out, nil
	})

	// 3. Current authenticated user profile
	huma.Register(s.api, huma.Operation{
		OperationID: "auth-me",
		Method:      http.MethodGet,
		Path:        "/api/v1/auth/me",
		Summary:     "Get authenticated user profile, 3-tier timezone resolution, and atomic role bindings",
		Tags:        []string{"Auth & IAM"},
	}, func(ctx context.Context, input *AuthHeaderInput) (*MeOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		profile, err := s.loadProfileByClaims(tctx, claims)
		if err != nil {
			return nil, huma.Error500InternalServerError("load profile failed", err)
		}
		out := &MeOutput{}
		out.Body.Profile = *profile
		out.Body.ServerTimeUTC = time.Now().UTC().Format(time.RFC3339)
		return out, nil
	})

	// 4. Update current user timezone & locale preferences
	huma.Register(s.api, huma.Operation{
		OperationID: "auth-update-preferences",
		Method:      http.MethodPatch,
		Path:        "/api/v1/auth/me/preferences",
		Summary:     "Update user preferred IANA timezone and locale to test 3-tier fallback",
		Tags:        []string{"Auth & IAM"},
	}, func(ctx context.Context, input *UpdatePreferencesInput) (*MeOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		prefTZ := strings.TrimSpace(input.Body.PreferredTimezone)
		if prefTZ != "" {
			if _, tzErr := time.LoadLocation(prefTZ); tzErr != nil {
				return nil, huma.Error400BadRequest("invalid IANA timezone: " + prefTZ)
			}
		}
		prefLocale := strings.TrimSpace(input.Body.PreferredLocale)
		if prefLocale == "" {
			prefLocale = claims.Locale
		}

		qUpd, argsUpd, _ := s.db.Builder().
			Update("iam_user").
			Set("preferred_timezone", prefTZ).
			Set("preferred_locale", prefLocale).
			Where(sq.Eq{"tenant_id": claims.TenantID, "id": claims.UserID}).
			ToSql()
		if err := s.db.ExecTenant(tctx, qUpd, argsUpd...); err != nil {
			return nil, huma.Error500InternalServerError("update preferences failed", err)
		}

		profile, err := s.loadProfileByClaims(tctx, claims)
		if err != nil {
			return nil, huma.Error500InternalServerError("reload profile failed", err)
		}
		out := &MeOutput{}
		out.Body.Profile = *profile
		out.Body.ServerTimeUTC = time.Now().UTC().Format(time.RFC3339)
		return out, nil
	})

	// 5. OIDC Providers (GET & POST)
	huma.Register(s.api, huma.Operation{
		OperationID: "list-oidc-providers",
		Method:      http.MethodGet,
		Path:        "/api/v1/auth/oidc/providers",
		Summary:     "List tenant OIDC Identity Providers and generated authorization URLs",
		Tags:        []string{"Auth & IAM"},
	}, func(ctx context.Context, input *AuthHeaderInput) (*OIDCProvidersOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		q, args, _ := s.db.Builder().
			Select("id", "tenant_id", "code", "display_name_json", "issuer_url", "client_id", "redirect_url", "scopes", "enabled").
			From("iam_oidc_provider").
			Where(sq.Eq{"tenant_id": claims.TenantID}).
			OrderBy("id ASC").
			ToSql()

		var rows []dbOIDCRow
		if err := s.db.SelectTenant(tctx, &rows, q, args...); err != nil {
			return nil, huma.Error500InternalServerError("query oidc providers failed", err)
		}

		out := &OIDCProvidersOutput{}
		out.Body.TenantID = claims.TenantID
		out.Body.Providers = make([]OIDCProviderItem, 0, len(rows))
		discCtx, cancel := context.WithTimeout(ctx, 800*time.Millisecond)
		defer cancel()

		for _, r := range rows {
			cfg := auth.OIDCProviderConfig{
				ID:          r.ID,
				TenantID:    r.TenantID,
				Code:        r.Code,
				IssuerURL:   r.IssuerURL,
				ClientID:    r.ClientID,
				RedirectURL: r.RedirectURL,
				Scopes:      r.Scopes,
				Enabled:     r.Enabled == 1,
			}
			authRes, _ := auth.DiscoverAndBuildAuthURL(discCtx, cfg, "ops-m1-demo-state")
			authURL := ""
			discUsed := false
			if authRes != nil {
				authURL = authRes.AuthorizationURL
				discUsed = authRes.DiscoveryUsed
			}
			out.Body.Providers = append(out.Body.Providers, OIDCProviderItem{
				ID:               r.ID,
				Code:             r.Code,
				DisplayName:      decodeI18n(r.DisplayNameJSON),
				IssuerURL:        r.IssuerURL,
				ClientID:         r.ClientID,
				RedirectURL:      r.RedirectURL,
				Scopes:           r.Scopes,
				Enabled:          r.Enabled == 1,
				AuthorizationURL: authURL,
				DiscoveryUsed:    discUsed,
			})
		}
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "create-oidc-provider",
		Method:      http.MethodPost,
		Path:        "/api/v1/auth/oidc/providers",
		Summary:     "Register a new tenant OIDC provider (TENANT_ADMIN only)",
		Tags:        []string{"Auth & IAM"},
	}, func(ctx context.Context, input *CreateOIDCProviderInput) (*OIDCProvidersOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "oidc_provider", "write") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		scopes := strings.TrimSpace(input.Body.Scopes)
		if scopes == "" {
			scopes = "openid profile email"
		}
		nameBytes, _ := json.Marshal(input.Body.DisplayName)
		q, args, _ := s.db.Builder().
			Insert("iam_oidc_provider").
			Columns("id", "tenant_id", "code", "display_name_json", "issuer_url", "client_id", "redirect_url", "scopes", "enabled", "created_at_utc").
			Values(s.db.NextID(), claims.TenantID, strings.TrimSpace(input.Body.Code), string(nameBytes), strings.TrimSpace(input.Body.IssuerURL), strings.TrimSpace(input.Body.ClientID), strings.TrimSpace(input.Body.RedirectURL), scopes, 1, time.Now().UTC().Truncate(time.Second)).
			ToSql()
		if err := s.db.ExecTenant(tctx, q, args...); err != nil {
			return nil, huma.Error500InternalServerError("create oidc provider failed", err)
		}
		// Reuse list response
		out := &OIDCProvidersOutput{}
		out.Body.TenantID = claims.TenantID
		out.Body.Providers = []OIDCProviderItem{}
		return out, nil
	})

	// 6. Org / Support Groups / Sites / Timezone Overview
	huma.Register(s.api, huma.Operation{
		OperationID: "get-org-overview",
		Method:      http.MethodGet,
		Path:        "/api/v1/org/overview",
		Summary:     "List tenant sites (IANA timezones), org unit tree, and support groups",
		Tags:        []string{"Organization & Timezone"},
	}, func(ctx context.Context, input *AuthHeaderInput) (*OrgOverviewOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		tenant, err := s.db.LookupTenantByID(ctx, claims.TenantID)
		if err != nil {
			return nil, huma.Error404NotFound("tenant not found")
		}

		qSites, argsSites, _ := s.db.Builder().
			Select("id", "tenant_id", "code", "name_json", "region_code", "timezone").
			From("core_site").Where(sq.Eq{"tenant_id": claims.TenantID}).OrderBy("id ASC").ToSql()
		var sites []dbSiteRow
		if err := s.db.SelectTenant(tctx, &sites, qSites, argsSites...); err != nil {
			return nil, huma.Error500InternalServerError("load sites failed", err)
		}

		qOrgs, argsOrgs, _ := s.db.Builder().
			Select("id", "tenant_id", "parent_id", "org_path", "code", "name_json", "site_id").
			From("core_org_unit").Where(sq.Eq{"tenant_id": claims.TenantID}).OrderBy("org_path ASC").ToSql()
		var orgs []dbOrgRow
		if err := s.db.SelectTenant(tctx, &orgs, qOrgs, argsOrgs...); err != nil {
			return nil, huma.Error500InternalServerError("load org units failed", err)
		}

		qSGs, argsSGs, _ := s.db.Builder().
			Select("id", "tenant_id", "org_unit_id", "code", "name_json", "site_id", "schedule_id").
			From("core_support_group").Where(sq.Eq{"tenant_id": claims.TenantID}).OrderBy("id ASC").ToSql()
		var sgs []dbSupportGroupRow
		if err := s.db.SelectTenant(tctx, &sgs, qSGs, argsSGs...); err != nil {
			return nil, huma.Error500InternalServerError("load support groups failed", err)
		}

		out := &OrgOverviewOutput{}
		out.Body.TenantID = tenant.ID
		out.Body.TenantCode = tenant.Code
		out.Body.TenantName = decodeI18n(tenant.NameJSON)
		out.Body.DefaultTimezone = tenant.DefaultTimezone
		out.Body.ServerTimeUTC = time.Now().UTC().Format(time.RFC3339)

		for _, sRow := range sites {
			out.Body.Sites = append(out.Body.Sites, struct {
				ID         int64             `json:"id"`
				Code       string            `json:"code"`
				Name       metadata.I18nText `json:"name"`
				RegionCode string            `json:"regionCode"`
				Timezone   string            `json:"timezone"`
			}{ID: sRow.ID, Code: sRow.Code, Name: decodeI18n(sRow.NameJSON), RegionCode: sRow.RegionCode, Timezone: sRow.Timezone})
		}
		for _, oRow := range orgs {
			out.Body.OrgUnits = append(out.Body.OrgUnits, struct {
				ID       int64             `json:"id"`
				ParentID int64             `json:"parentId"`
				OrgPath  string            `json:"orgPath"`
				Code     string            `json:"code"`
				Name     metadata.I18nText `json:"name"`
				SiteID   int64             `json:"siteId"`
			}{ID: oRow.ID, ParentID: oRow.ParentID, OrgPath: oRow.OrgPath, Code: oRow.Code, Name: decodeI18n(oRow.NameJSON), SiteID: oRow.SiteID})
		}
		for _, sgRow := range sgs {
			out.Body.SupportGroups = append(out.Body.SupportGroups, struct {
				ID         int64             `json:"id"`
				OrgUnitID  int64             `json:"orgUnitId"`
				Code       string            `json:"code"`
				Name       metadata.I18nText `json:"name"`
				SiteID     int64             `json:"siteId"`
				ScheduleID int64             `json:"scheduleId"`
			}{ID: sgRow.ID, OrgUnitID: sgRow.OrgUnitID, Code: sgRow.Code, Name: decodeI18n(sgRow.NameJSON), SiteID: sgRow.SiteID, ScheduleID: sgRow.ScheduleID})
		}
		return out, nil
	})

	// 7. Work Calendars (List, Add Override, Simulate)
	huma.Register(s.api, huma.Operation{
		OperationID: "list-work-calendars",
		Method:      http.MethodGet,
		Path:        "/api/v1/calendars",
		Summary:     "List tenant work schedules with China statutory holidays and MAKEUP_WORKDAY overrides",
		Tags:        []string{"Work Calendar"},
	}, func(ctx context.Context, input *AuthHeaderInput) (*CalendarsListOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}

		qSched, argsSched, _ := s.db.Builder().
			Select("id", "tenant_id", "code", "name_json", "timezone", "weekly_shifts_json").
			From("core_work_schedule").Where(sq.Eq{"tenant_id": claims.TenantID}).OrderBy("id ASC").ToSql()
		var schedRows []dbScheduleRow
		if err := s.db.SelectTenant(tctx, &schedRows, qSched, argsSched...); err != nil {
			return nil, huma.Error500InternalServerError("load work schedules failed", err)
		}

		qOv, argsOv, _ := s.db.Builder().
			Select("id", "tenant_id", "schedule_id", "override_date", "override_type", "shifts_json", "reason_json").
			From("core_schedule_override").Where(sq.Eq{"tenant_id": claims.TenantID}).OrderBy("override_date ASC").ToSql()
		var ovRows []dbOverrideRow
		if err := s.db.SelectTenant(tctx, &ovRows, qOv, argsOv...); err != nil {
			return nil, huma.Error500InternalServerError("load schedule overrides failed", err)
		}

		ovBySched := make(map[int64][]CalendarOverrideDTO)
		for _, ov := range ovRows {
			var segs []calendar.ShiftSegment
			_ = json.Unmarshal([]byte(ov.ShiftsJSON), &segs)
			if segs == nil {
				segs = []calendar.ShiftSegment{}
			}
			ovBySched[ov.ScheduleID] = append(ovBySched[ov.ScheduleID], CalendarOverrideDTO{
				ID:           ov.ID,
				ScheduleID:   ov.ScheduleID,
				OverrideDate: ov.OverrideDate,
				OverrideType: ov.OverrideType,
				Shifts:       segs,
				Reason:       decodeI18n(ov.ReasonJSON),
			})
		}

		out := &CalendarsListOutput{}
		out.Body.TenantID = claims.TenantID
		out.Body.ServerTimeUTC = time.Now().UTC().Format(time.RFC3339)
		out.Body.Schedules = make([]CalendarScheduleDTO, 0, len(schedRows))
		for _, sc := range schedRows {
			weekly := make(map[string][]calendar.ShiftSegment)
			_ = json.Unmarshal([]byte(sc.WeeklyShiftsJSON), &weekly)
			ovs := ovBySched[sc.ID]
			if ovs == nil {
				ovs = []CalendarOverrideDTO{}
			}
			out.Body.Schedules = append(out.Body.Schedules, CalendarScheduleDTO{
				ID:           sc.ID,
				Code:         sc.Code,
				Name:         decodeI18n(sc.NameJSON),
				Timezone:     sc.Timezone,
				WeeklyShifts: weekly,
				Overrides:    ovs,
			})
		}
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "create-calendar-override",
		Method:      http.MethodPost,
		Path:        "/api/v1/calendars/overrides",
		Summary:     "Add a HOLIDAY, MAKEUP_WORKDAY, or CUSTOM_SHIFT override (Casbin L1 guarded)",
		Tags:        []string{"Work Calendar"},
	}, func(ctx context.Context, input *CreateCalendarOverrideInput) (*CreateCalendarOverrideOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "calendar", "write") {
			return nil, huma.Error403Forbidden("forbidden: only TENANT_ADMIN may modify work calendar overrides")
		}
		ovType := calendar.OverrideType(strings.ToUpper(strings.TrimSpace(input.Body.OverrideType)))
		if ovType != calendar.OverrideHoliday && ovType != calendar.OverrideMakeupWorkday && ovType != calendar.OverrideCustomShift {
			return nil, huma.Error400BadRequest("overrideType must be HOLIDAY, MAKEUP_WORKDAY, or CUSTOM_SHIFT")
		}

		shifts := input.Body.Shifts
		if ovType == calendar.OverrideMakeupWorkday && len(shifts) == 0 {
			shifts = calendar.StandardChinaWorkShifts()
		}
		if shifts == nil {
			shifts = []calendar.ShiftSegment{}
		}
		shiftsBytes, _ := json.Marshal(shifts)
		reasonBytes, _ := json.Marshal(input.Body.Reason)
		newID := s.db.NextID()

		q, args, _ := s.db.Builder().
			Insert("core_schedule_override").
			Columns("id", "tenant_id", "schedule_id", "override_date", "override_type", "shifts_json", "reason_json", "created_at_utc").
			Values(newID, claims.TenantID, input.Body.ScheduleID, strings.TrimSpace(input.Body.OverrideDate), string(ovType), string(shiftsBytes), string(reasonBytes), time.Now().UTC().Truncate(time.Second)).
			ToSql()
		if err := s.db.ExecTenant(tctx, q, args...); err != nil {
			return nil, huma.Error500InternalServerError("insert schedule override failed", err)
		}

		out := &CreateCalendarOverrideOutput{}
		out.Body.Override = CalendarOverrideDTO{
			ID:           newID,
			ScheduleID:   input.Body.ScheduleID,
			OverrideDate: strings.TrimSpace(input.Body.OverrideDate),
			OverrideType: string(ovType),
			Shifts:       shifts,
			Reason:       input.Body.Reason,
		}
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "simulate-work-calendar",
		Method:      http.MethodPost,
		Path:        "/api/v1/calendars/simulate",
		Summary:     "Forward-calculate exact UTC & local target deadline across holidays and MAKEUP_WORKDAY",
		Tags:        []string{"Work Calendar"},
	}, func(ctx context.Context, input *SimulateCalendarInput) (*SimulateCalendarOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		startUTC, err := time.Parse(time.RFC3339, strings.TrimSpace(input.Body.StartUTC))
		if err != nil {
			return nil, huma.Error400BadRequest("startUtc must be RFC3339 UTC timestamp")
		}

		qSched, argsSched, _ := s.db.Builder().
			Select("id", "tenant_id", "code", "name_json", "timezone", "weekly_shifts_json").
			From("core_work_schedule").
			Where(sq.Eq{"tenant_id": claims.TenantID, "id": input.Body.ScheduleID}).
			Limit(1).ToSql()
		var scRow dbScheduleRow
		if err := s.db.GetTenant(tctx, &scRow, qSched, argsSched...); err != nil {
			return nil, huma.Error404NotFound("work schedule not found in current tenant")
		}

		qOv, argsOv, _ := s.db.Builder().
			Select("id", "tenant_id", "schedule_id", "override_date", "override_type", "shifts_json", "reason_json").
			From("core_schedule_override").
			Where(sq.Eq{"tenant_id": claims.TenantID, "schedule_id": scRow.ID}).
			OrderBy("override_date ASC").ToSql()
		var ovRows []dbOverrideRow
		if err := s.db.SelectTenant(tctx, &ovRows, qOv, argsOv...); err != nil {
			return nil, huma.Error500InternalServerError("load overrides failed", err)
		}

		weeklyMap := make(map[int][]calendar.ShiftSegment)
		_ = json.Unmarshal([]byte(scRow.WeeklyShiftsJSON), &weeklyMap)

		sched := calendar.WorkSchedule{
			ID:           scRow.ID,
			Code:         scRow.Code,
			Timezone:     scRow.Timezone,
			WeeklyShifts: weeklyMap,
		}
		overrides := make([]calendar.ScheduleOverride, 0, len(ovRows))
		for _, r := range ovRows {
			var segs []calendar.ShiftSegment
			_ = json.Unmarshal([]byte(r.ShiftsJSON), &segs)
			reason := decodeI18n(r.ReasonJSON)
			overrides = append(overrides, calendar.ScheduleOverride{
				ID:           r.ID,
				ScheduleID:   r.ScheduleID,
				OverrideDate: r.OverrideDate,
				OverrideType: calendar.OverrideType(r.OverrideType),
				Shifts:       segs,
				ReasonZhCN:   reason.ZhCN,
				ReasonEnUS:   reason.EnUS,
			})
		}

		dispTZ := strings.TrimSpace(input.Body.DisplayTimezone)
		if dispTZ == "" {
			dispTZ = claims.EffectiveTimezone
		}
		res, err := calendar.AddWorkingDuration(sched, overrides, startUTC.UTC(), input.Body.WorkMinutes*60, dispTZ)
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}

		out := &SimulateCalendarOutput{}
		out.Body.Result = *res
		out.Body.ServerTimeUTC = time.Now().UTC().Format(time.RFC3339)
		return out, nil
	})

	// 8. Five-Layer Permission Funnel & ScopeWeaver Live Inspector
	huma.Register(s.api, huma.Operation{
		OperationID: "iam-scope-preview",
		Method:      http.MethodPost,
		Path:        "/api/v1/iam/scope-preview",
		Summary:     "Execute live 5-layer Zero-Trust Permission Funnel & ScopeWeaver CTE UNION query",
		Tags:        []string{"Auth & IAM"},
	}, func(ctx context.Context, input *ScopePreviewInput) (*ScopePreviewOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}

		action := strings.ToLower(strings.TrimSpace(input.Body.Action))
		if action == "" {
			action = "read"
		}
		limit := input.Body.Limit
		if limit <= 0 {
			limit = 20
		}

		started := time.Now()
		records, woven, qErr := s.scopedRepo.QueryScopeDemoRecords(tctx, authz.AccessIntent{
			TenantID:  claims.TenantID,
			UserID:    claims.UserID,
			Resource:  "scope_record",
			Action:    action,
			EntityRef: "iam.demo:scope_record",
			Limit:     limit,
			Offset:    input.Body.Offset,
		})
		elapsedMS := math.Round((float64(time.Since(started).Microseconds())/1000.0)*100) / 100

		out := &ScopePreviewOutput{}
		out.Body.TenantID = claims.TenantID
		out.Body.UserID = claims.UserID
		out.Body.Username = claims.Username
		out.Body.RequestedAction = action
		out.Body.QueryLatencyMS = elapsedMS
		out.Body.ServerTimeUTC = time.Now().UTC().Format(time.RFC3339)
		out.Body.Records = []authz.ScopeDemoRecord{}
		out.Body.AuthorizedRoles = []string{}
		out.Body.ActiveScopeBranches = []string{}

		if errors.Is(qErr, authz.ErrAccessDenied) {
			out.Body.Allowed = false
			out.Body.DenyReason = "Denied by L1 Casbin RBAC / L2 atomic role bindings for action: " + action
			return out, nil
		}
		if qErr != nil {
			return nil, huma.Error500InternalServerError("ScopeWeaver execution failed", qErr)
		}

		out.Body.Allowed = true
		if records != nil {
			out.Body.Records = records
		}
		if woven != nil {
			out.Body.AuthorizedRoles = woven.AuthorizedRoles
			out.Body.ActiveScopeBranches = woven.ActiveScopeBranch
			out.Body.L3ParticipantUsed = woven.L3ParticipantUsed
			out.Body.CompiledCTESQL = woven.SQL
		}
		return out, nil
	})
}

func (s *Server) authenticateBearer(ctx context.Context, authHeader string) (*auth.AuthClaims, context.Context, error) {
	if s.db == nil {
		return nil, ctx, huma.Error503ServiceUnavailable("database unavailable")
	}
	raw := strings.TrimSpace(authHeader)
	if strings.HasPrefix(strings.ToLower(raw), "bearer ") {
		raw = strings.TrimSpace(raw[7:])
	}
	if raw == "" {
		return nil, ctx, huma.Error401Unauthorized("missing Bearer token")
	}
	claims, err := s.tokens.Verify(raw, time.Now().UTC())
	if err != nil {
		return nil, ctx, huma.Error401Unauthorized("invalid or expired Bearer token")
	}
	tctx := dialect.WithTenantContext(ctx, dialect.TenantContext{
		TenantID: claims.TenantID,
		ActorID:  claims.Username,
		Locale:   claims.Locale,
	})
	return claims, auth.WithClaims(tctx, claims), nil
}

func (s *Server) hasL1Permission(tctx context.Context, userID int64, resource, action string) bool {
	if s.scopedRepo == nil || s.funnel == nil {
		return false
	}
	bindings, err := s.scopedRepo.LoadUserRoleBindings(tctx, userID)
	if err != nil {
		return false
	}
	allowed, _, err := s.funnel.FilterAuthorizedBindings(bindings, resource, action)
	if err == nil && len(allowed) > 0 {
		return true
	}
	// Also honor dynamic module-level RBAC matrix across ALL roles assigned to the user!
	if s.govSvc != nil && len(bindings) > 0 {
		roleCodes := make([]string, 0, len(bindings))
		for _, b := range bindings {
			roleCodes = append(roleCodes, b.RoleCode)
		}
		modPerms := s.govSvc.ResolveUserModulePermissions(tctx, roleCodes, s.dynamicBundleModules())
		modKeyMap := map[string]string{
			"incident": "incidents",
			"change":   "changes",
			"catalog":  "requests",
			"cmdb":     "cmdb",
			"workflow": "workflow",
			"report":   "reports",
		}
		if mk, ok := modKeyMap[strings.ToLower(resource)]; ok {
			p := modPerms[mk]
			if action == "read" && p.CanView {
				return true
			}
			if action == "write" && (p.CanCreate || p.CanEdit) {
				return true
			}
		}
	}
	return false
}

func (s *Server) loadProfileByClaims(tctx context.Context, claims *auth.AuthClaims) (*UserProfileDTO, error) {
	tenant, err := s.db.LookupTenantByID(tctx, claims.TenantID)
	if err != nil {
		return nil, err
	}
	qUser, argsUser, _ := s.db.Builder().
		Select("id", "tenant_id", "username", "email", "display_name_json", "password_hash", "org_unit_id", "site_id", "preferred_timezone", "preferred_locale", "status").
		From("iam_user").
		Where(sq.Eq{"tenant_id": claims.TenantID, "id": claims.UserID}).
		Limit(1).ToSql()
	var u dbUserRow
	if err := s.db.GetTenant(tctx, &u, qUser, argsUser...); err != nil {
		return nil, err
	}
	return s.buildUserProfile(tctx, tenant, &u)
}

func (s *Server) buildUserProfile(tctx context.Context, tenant *dialect.TenantRecord, u *dbUserRow) (*UserProfileDTO, error) {
	var site dbSiteRow
	qSite, argsSite, _ := s.db.Builder().
		Select("id", "tenant_id", "code", "name_json", "region_code", "timezone").
		From("core_site").
		Where(sq.Eq{"tenant_id": tenant.ID, "id": u.SiteID}).
		Limit(1).ToSql()
	_ = s.db.GetTenant(tctx, &site, qSite, argsSite...)

	var org dbOrgRow
	qOrg, argsOrg, _ := s.db.Builder().
		Select("id", "tenant_id", "parent_id", "org_path", "code", "name_json", "site_id").
		From("core_org_unit").
		Where(sq.Eq{"tenant_id": tenant.ID, "id": u.OrgUnitID}).
		Limit(1).ToSql()
	_ = s.db.GetTenant(tctx, &org, qOrg, argsOrg...)

	bindings, err := s.scopedRepo.LoadUserRoleBindings(tctx, u.ID)
	if err != nil {
		return nil, err
	}
	if bindings == nil {
		bindings = []authz.RoleBinding{}
	}

	resolvedTZ := calendar.ResolveEffectiveTimezone(u.PreferredTimezone, site.Timezone, tenant.DefaultTimezone, time.Now().UTC())

	roleCodes := make([]string, 0, len(bindings))
	for _, b := range bindings {
		roleCodes = append(roleCodes, b.RoleCode)
	}
	var modPerms map[string]governance.ModulePermDTO
	if s.govSvc != nil {
		modPerms = s.govSvc.ResolveUserModulePermissions(tctx, roleCodes, s.dynamicBundleModules())
	}

	return &UserProfileDTO{
		TenantID:          tenant.ID,
		TenantCode:        tenant.Code,
		TenantName:        decodeI18n(tenant.NameJSON),
		UserID:            u.ID,
		Username:          u.Username,
		Email:             u.Email,
		DisplayName:       decodeI18n(u.DisplayNameJSON),
		OrgUnitID:         u.OrgUnitID,
		OrgPath:           org.OrgPath,
		SiteID:            u.SiteID,
		SiteRegion:        site.RegionCode,
		PreferredTimezone: u.PreferredTimezone,
		SiteTimezone:      site.Timezone,
		TenantTimezone:    tenant.DefaultTimezone,
		TimezoneResolved:  resolvedTZ,
		Locale:            u.PreferredLocale,
		Bindings:          bindings,
		ModulePermissions: modPerms,
	}, nil
}
