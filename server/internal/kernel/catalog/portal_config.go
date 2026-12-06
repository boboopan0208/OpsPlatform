package catalog

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	sq "github.com/Masterminds/squirrel"

	"ops-platform/server/internal/kernel/dialect"
	"ops-platform/server/internal/kernel/metadata"
)

// PortalBannerSlide defines one hero carousel slide on the End-User Self-Service Portal.
type PortalBannerSlide struct {
	ID             string            `json:"id"`
	Title          metadata.I18nText `json:"title"`
	Subtitle       metadata.I18nText `json:"subtitle"`
	ImageURL       string            `json:"imageUrl,omitempty"`       // https:// URL or uploaded data:image/* base64 URI
	Gradient       string            `json:"gradient,omitempty"`       // Tailwind gradient fallback when no image
	OverlayOpacity int               `json:"overlayOpacity,omitempty"` // 0..85 dark scrim over banner image for text contrast
	LinkURL        string            `json:"linkUrl,omitempty"`
}

// PortalSiteConfig mirrors portal_site_config (End-User Portal theme, header/accent colors, brand text & hero banners).
type PortalSiteConfig struct {
	ID                int64               `json:"id,string"`
	TenantID          int64               `json:"tenantId"`
	ThemePreset       string              `json:"themePreset"`   // DEEP_NAVY | ROYAL_INDIGO | EMERALD_TECH | SLATE_MINIMAL | WARM_SUNRISE
	HeaderBgColor     string              `json:"headerBgColor"` // e.g. "#0c233c"
	AccentColor       string              `json:"accentColor"`   // e.g. "#2563eb"
	PageBgColor       string              `json:"pageBgColor"`   // e.g. "#f2f5f8"
	BrandTitle        metadata.I18nText   `json:"brandTitle"`
	BrandSubtitle     metadata.I18nText   `json:"brandSubtitle"`
	LogoURL           string              `json:"logoUrl,omitempty"`
	SearchPlaceholder metadata.I18nText   `json:"searchPlaceholder"`
	BannerSlides      []PortalBannerSlide `json:"bannerSlides"`
	UpdatedBy         string              `json:"updatedBy"`
	UpdatedAtUTC      string              `json:"updatedAtUtc"`
}

// UpsertPortalConfigInput carries admin updates for End-User Portal appearance and banners.
type UpsertPortalConfigInput struct {
	ThemePreset       string              `json:"themePreset,omitempty"`
	HeaderBgColor     string              `json:"headerBgColor,omitempty"`
	AccentColor       string              `json:"accentColor,omitempty"`
	PageBgColor       string              `json:"pageBgColor,omitempty"`
	BrandTitle        metadata.I18nText   `json:"brandTitle,omitempty"`
	BrandSubtitle     metadata.I18nText   `json:"brandSubtitle,omitempty"`
	LogoURL           string              `json:"logoUrl,omitempty"`
	SearchPlaceholder metadata.I18nText   `json:"searchPlaceholder,omitempty"`
	BannerSlides      []PortalBannerSlide `json:"bannerSlides,omitempty"`
}

// PortalAnnouncement mirrors portal_announcement with strict UTC display date window.
type PortalAnnouncement struct {
	ID            int64             `json:"id,string"`
	TenantID      int64             `json:"tenantId"`
	Title         metadata.I18nText `json:"title"`
	Content       metadata.I18nText `json:"content"`
	Level         string            `json:"level"` // INFO | WARNING | URGENT | MAINTENANCE
	Pinned        bool              `json:"pinned"`
	StartDateUTC  string            `json:"startDateUtc"`
	EndDateUTC    string            `json:"endDateUtc"`
	Enabled       bool              `json:"enabled"`
	RuntimeStatus string            `json:"runtimeStatus"` // ACTIVE | SCHEDULED | EXPIRED | DISABLED
	CreatedBy     string            `json:"createdBy"`
	CreatedAtUTC  string            `json:"createdAtUtc"`
	UpdatedAtUTC  string            `json:"updatedAtUtc"`
}

// UpsertAnnouncementInput creates or updates a scheduled portal announcement.
type UpsertAnnouncementInput struct {
	Title        metadata.I18nText `json:"title"`
	Content      metadata.I18nText `json:"content"`
	Level        string            `json:"level,omitempty"` // INFO | WARNING | URGENT | MAINTENANCE
	Pinned       bool              `json:"pinned"`
	StartDateUTC string            `json:"startDateUtc"` // RFC3339 or YYYY-MM-DD
	EndDateUTC   string            `json:"endDateUtc"`   // RFC3339 or YYYY-MM-DD
	Enabled      bool              `json:"enabled"`
}

type dbPortalSiteConfig struct {
	ID                    int64     `db:"id"`
	TenantID              int64     `db:"tenant_id"`
	ThemePreset           string    `db:"theme_preset"`
	HeaderBgColor         string    `db:"header_bg_color"`
	AccentColor           string    `db:"accent_color"`
	PageBgColor           string    `db:"page_bg_color"`
	BrandTitleJSON        string    `db:"brand_title_json"`
	BrandSubtitleJSON     string    `db:"brand_subtitle_json"`
	LogoURL               string    `db:"logo_url"`
	SearchPlaceholderJSON string    `db:"search_placeholder_json"`
	BannerSlidesJSON      string    `db:"banner_slides_json"`
	UpdatedBy             string    `db:"updated_by"`
	UpdatedAtUTC          time.Time `db:"updated_at_utc"`
}

type dbPortalAnnouncement struct {
	ID           int64     `db:"id"`
	TenantID     int64     `db:"tenant_id"`
	TitleJSON    string    `db:"title_json"`
	ContentJSON  string    `db:"content_json"`
	Level        string    `db:"level"`
	Pinned       int       `db:"pinned"`
	StartDateUTC time.Time `db:"start_date_utc"`
	EndDateUTC   time.Time `db:"end_date_utc"`
	Enabled      int       `db:"enabled"`
	CreatedBy    string    `db:"created_by"`
	CreatedAtUTC time.Time `db:"created_at_utc"`
	UpdatedAtUTC time.Time `db:"updated_at_utc"`
}

// DefaultPortalConfig returns the built-in BMC DWP-inspired portal appearance defaults.
func DefaultPortalConfig(tenantID int64) *PortalSiteConfig {
	return &PortalSiteConfig{
		ID:            0,
		TenantID:      tenantID,
		ThemePreset:   "DEEP_NAVY",
		HeaderBgColor: "#0c233c",
		AccentColor:   "#2563eb",
		PageBgColor:   "#f2f5f8",
		BrandTitle:    metadata.I18nText{ZhCN: "OpsPlatform", EnUS: "OpsPlatform"},
		BrandSubtitle: metadata.I18nText{ZhCN: "最终用户自助服务门户", EnUS: "Digital Workplace Self-Service"},
		SearchPlaceholder: metadata.I18nText{
			ZhCN: "搜索任何 IT 服务、软件安装、权限或故障支持...",
			EnUS: "Search for anything related to IT",
		},
		BannerSlides: []PortalBannerSlide{
			{
				ID:             "slide-1",
				Title:          metadata.I18nText{ZhCN: "7×24 智能运维服务，触手可及", EnUS: "24/7 IT Support at Your Fingertips"},
				Subtitle:       metadata.I18nText{ZhCN: "一键提交软件申请、权限开通、资产借用与故障报修，全流程透明追踪", EnUS: "Submit software, access, asset loans, and IT help requests with full real-time tracking"},
				Gradient:       "from-[#0d2238] via-[#1c3d5e] to-[#2c4f70]",
				OverlayOpacity: 45,
			},
			{
				ID:             "slide-2",
				Title:          metadata.I18nText{ZhCN: "自助服务目录 · 极速自动履约", EnUS: "Self-Service Catalog · Automated Fulfillment"},
				Subtitle:       metadata.I18nText{ZhCN: "系统自动匹配您的组织信息、IT 支持组与 SLA 承诺，无需反复沟通", EnUS: "Automatically enriched with your profile, support group routing, and SLA commitment"},
				Gradient:       "from-[#172554] via-[#1e3a8a] to-[#0f172a]",
				OverlayOpacity: 45,
			},
			{
				ID:             "slide-3",
				Title:          metadata.I18nText{ZhCN: "随时查看您的每一笔服务请求进度", EnUS: "Track Every IT Request in Real Time"},
				Subtitle:       metadata.I18nText{ZhCN: "审批节点、处理工程师与公开回复实时同步至您的个人门户", EnUS: "Approval milestones, assigned IT engineers, and public updates synced directly to you"},
				Gradient:       "from-[#134e4a] via-[#115e59] to-[#0f172a]",
				OverlayOpacity: 45,
			},
		},
		UpdatedBy:    "system",
		UpdatedAtUTC: time.Now().UTC().Format(time.RFC3339),
	}
}

// ComputeAnnouncementStatus evaluates whether an announcement is ACTIVE, SCHEDULED, EXPIRED, or DISABLED at nowUTC.
func ComputeAnnouncementStatus(enabled bool, startUTC, endUTC, nowUTC time.Time) string {
	if !enabled {
		return "DISABLED"
	}
	if nowUTC.Before(startUTC) {
		return "SCHEDULED"
	}
	if nowUTC.After(endUTC) {
		return "EXPIRED"
	}
	return "ACTIVE"
}

func parseFlexibleUTC(raw string, endOfDay bool) (time.Time, error) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return time.Time{}, errors.New("date is required")
	}
	if t, err := time.Parse(time.RFC3339, s); err == nil {
		return t.UTC(), nil
	}
	if t, err := time.Parse("2006-01-02T15:04", s); err == nil {
		return t.UTC(), nil
	}
	if t, err := time.Parse("2006-01-02", s); err == nil {
		if endOfDay {
			return time.Date(t.Year(), t.Month(), t.Day(), 23, 59, 59, 0, time.UTC), nil
		}
		return time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC), nil
	}
	return time.Time{}, fmt.Errorf("invalid date format %q (expected YYYY-MM-DD or RFC3339)", raw)
}

// GetPortalConfig returns the tenant's End-User Portal theme, text & banner slides (or default if unconfigured).
func (s *Service) GetPortalConfig(ctx context.Context) (*PortalSiteConfig, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	tid := tc.TenantID
	q, args, _ := s.db.Builder().
		Select(
			"id", "tenant_id", "theme_preset", "header_bg_color", "accent_color", "page_bg_color",
			"brand_title_json", "brand_subtitle_json", "logo_url", "search_placeholder_json",
			"banner_slides_json", "updated_by", "updated_at_utc",
		).
		From("portal_site_config").
		Where(sq.Eq{"tenant_id": tid}).
		Limit(1).
		ToSql()
	var row dbPortalSiteConfig
	if err := s.db.GetTenant(ctx, &row, q, args...); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return DefaultPortalConfig(tid), nil
		}
		return nil, err
	}
	cfg := &PortalSiteConfig{
		ID:            row.ID,
		TenantID:      row.TenantID,
		ThemePreset:   row.ThemePreset,
		HeaderBgColor: row.HeaderBgColor,
		AccentColor:   row.AccentColor,
		PageBgColor:   row.PageBgColor,
		LogoURL:       row.LogoURL,
		UpdatedBy:     row.UpdatedBy,
		UpdatedAtUTC:  row.UpdatedAtUTC.UTC().Format(time.RFC3339),
	}
	_ = json.Unmarshal([]byte(row.BrandTitleJSON), &cfg.BrandTitle)
	_ = json.Unmarshal([]byte(row.BrandSubtitleJSON), &cfg.BrandSubtitle)
	_ = json.Unmarshal([]byte(row.SearchPlaceholderJSON), &cfg.SearchPlaceholder)
	_ = json.Unmarshal([]byte(row.BannerSlidesJSON), &cfg.BannerSlides)
	if len(cfg.BannerSlides) == 0 {
		cfg.BannerSlides = DefaultPortalConfig(tid).BannerSlides
	}
	return cfg, nil
}

// UpsertPortalConfig saves the tenant's customized End-User Portal style, brand text & banner slides.
func (s *Service) UpsertPortalConfig(ctx context.Context, in UpsertPortalConfigInput, actor string, nowUTC time.Time) (*PortalSiteConfig, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	tid := tc.TenantID
	if nowUTC.IsZero() {
		nowUTC = time.Now().UTC().Truncate(time.Second)
	}
	def := DefaultPortalConfig(tid)

	preset := strings.TrimSpace(in.ThemePreset)
	if preset == "" {
		preset = def.ThemePreset
	}
	headerBg := strings.TrimSpace(in.HeaderBgColor)
	if headerBg == "" {
		headerBg = def.HeaderBgColor
	}
	accent := strings.TrimSpace(in.AccentColor)
	if accent == "" {
		accent = def.AccentColor
	}
	pageBg := strings.TrimSpace(in.PageBgColor)
	if pageBg == "" {
		pageBg = def.PageBgColor
	}
	brandTitle := in.BrandTitle
	if strings.TrimSpace(brandTitle.ZhCN) == "" {
		brandTitle.ZhCN = def.BrandTitle.ZhCN
	}
	if strings.TrimSpace(brandTitle.EnUS) == "" {
		brandTitle.EnUS = brandTitle.ZhCN
	}
	brandSub := in.BrandSubtitle
	if strings.TrimSpace(brandSub.ZhCN) == "" {
		brandSub.ZhCN = def.BrandSubtitle.ZhCN
	}
	if strings.TrimSpace(brandSub.EnUS) == "" {
		brandSub.EnUS = brandSub.ZhCN
	}
	searchPh := in.SearchPlaceholder
	if strings.TrimSpace(searchPh.ZhCN) == "" {
		searchPh.ZhCN = def.SearchPlaceholder.ZhCN
	}
	if strings.TrimSpace(searchPh.EnUS) == "" {
		searchPh.EnUS = def.SearchPlaceholder.EnUS
	}

	slides := in.BannerSlides
	if len(slides) == 0 {
		slides = def.BannerSlides
	}
	const maxImageLen = 2 * 1024 * 1024 // 2 MB base64 Data URI cap
	if len(in.LogoURL) > maxImageLen {
		return nil, errors.New("logo image exceeds 2MB size limit")
	}
	for i := range slides {
		if strings.TrimSpace(slides[i].ID) == "" {
			slides[i].ID = fmt.Sprintf("slide-%d", i+1)
		}
		if len(slides[i].ImageURL) > maxImageLen {
			return nil, fmt.Errorf("banner slide %d image exceeds 2MB size limit", i+1)
		}
		if slides[i].Gradient == "" {
			slides[i].Gradient = "from-[#0d2238] via-[#1c3d5e] to-[#2c4f70]"
		}
		if slides[i].OverlayOpacity < 0 || slides[i].OverlayOpacity > 90 {
			slides[i].OverlayOpacity = 45
		}
		if strings.TrimSpace(slides[i].Title.EnUS) == "" {
			slides[i].Title.EnUS = slides[i].Title.ZhCN
		}
		if strings.TrimSpace(slides[i].Subtitle.EnUS) == "" {
			slides[i].Subtitle.EnUS = slides[i].Subtitle.ZhCN
		}
	}

	titleB, _ := json.Marshal(brandTitle)
	subB, _ := json.Marshal(brandSub)
	searchB, _ := json.Marshal(searchPh)
	slidesB, _ := json.Marshal(slides)
	if strings.TrimSpace(actor) == "" {
		actor = "admin"
	}

	var existingID int64
	qChk, aChk, _ := s.db.Builder().Select("id").From("portal_site_config").Where(sq.Eq{"tenant_id": tid}).Limit(1).ToSql()
	if err := s.db.GetTenant(ctx, &existingID, qChk, aChk...); err == nil && existingID > 0 {
		qUpd, aUpd, _ := s.db.Builder().
			Update("portal_site_config").
			Set("theme_preset", preset).
			Set("header_bg_color", headerBg).
			Set("accent_color", accent).
			Set("page_bg_color", pageBg).
			Set("brand_title_json", string(titleB)).
			Set("brand_subtitle_json", string(subB)).
			Set("logo_url", strings.TrimSpace(in.LogoURL)).
			Set("search_placeholder_json", string(searchB)).
			Set("banner_slides_json", string(slidesB)).
			Set("updated_by", actor).
			Set("updated_at_utc", nowUTC).
			Where(sq.Eq{"tenant_id": tid, "id": existingID}).
			ToSql()
		if err := s.db.ExecTenant(ctx, qUpd, aUpd...); err != nil {
			return nil, err
		}
	} else {
		newID := s.db.NextID()
		qIns, aIns, _ := s.db.Builder().
			Insert("portal_site_config").
			Columns(
				"id", "tenant_id", "theme_preset", "header_bg_color", "accent_color", "page_bg_color",
				"brand_title_json", "brand_subtitle_json", "logo_url", "search_placeholder_json",
				"banner_slides_json", "updated_by", "updated_at_utc",
			).
			Values(
				newID, tid, preset, headerBg, accent, pageBg,
				string(titleB), string(subB), strings.TrimSpace(in.LogoURL), string(searchB),
				string(slidesB), actor, nowUTC,
			).ToSql()
		if err := s.db.ExecTenant(ctx, qIns, aIns...); err != nil {
			return nil, err
		}
	}
	return s.GetPortalConfig(ctx)
}

func hydrateAnnouncement(r dbPortalAnnouncement, nowUTC time.Time) PortalAnnouncement {
	var title, content metadata.I18nText
	_ = json.Unmarshal([]byte(r.TitleJSON), &title)
	_ = json.Unmarshal([]byte(r.ContentJSON), &content)
	enabled := r.Enabled == 1
	return PortalAnnouncement{
		ID:            r.ID,
		TenantID:      r.TenantID,
		Title:         title,
		Content:       content,
		Level:         r.Level,
		Pinned:        r.Pinned == 1,
		StartDateUTC:  r.StartDateUTC.UTC().Format(time.RFC3339),
		EndDateUTC:    r.EndDateUTC.UTC().Format(time.RFC3339),
		Enabled:       enabled,
		RuntimeStatus: ComputeAnnouncementStatus(enabled, r.StartDateUTC.UTC(), r.EndDateUTC.UTC(), nowUTC),
		CreatedBy:     r.CreatedBy,
		CreatedAtUTC:  r.CreatedAtUTC.UTC().Format(time.RFC3339),
		UpdatedAtUTC:  r.UpdatedAtUTC.UTC().Format(time.RFC3339),
	}
}

// ListActiveAnnouncements returns ONLY enabled announcements whose [startDateUtc, endDateUtc] window covers nowUTC.
func (s *Service) ListActiveAnnouncements(ctx context.Context, nowUTC time.Time) ([]PortalAnnouncement, error) {
	all, err := s.ListAllAnnouncementsAdmin(ctx, nowUTC)
	if err != nil {
		return nil, err
	}
	active := make([]PortalAnnouncement, 0, len(all))
	for _, a := range all {
		if a.RuntimeStatus == "ACTIVE" {
			active = append(active, a)
		}
	}
	return active, nil
}

// ListAllAnnouncementsAdmin returns all tenant announcements annotated with live RuntimeStatus.
func (s *Service) ListAllAnnouncementsAdmin(ctx context.Context, nowUTC time.Time) ([]PortalAnnouncement, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	tid := tc.TenantID
	if nowUTC.IsZero() {
		nowUTC = time.Now().UTC()
	}
	q, args, _ := s.db.Builder().
		Select(
			"id", "tenant_id", "title_json", "content_json", "level", "pinned",
			"start_date_utc", "end_date_utc", "enabled", "created_by", "created_at_utc", "updated_at_utc",
		).
		From("portal_announcement").
		Where(sq.Eq{"tenant_id": tid}).
		OrderBy("pinned DESC", "start_date_utc DESC", "id DESC").
		ToSql()
	var rows []dbPortalAnnouncement
	if err := s.db.SelectTenant(ctx, &rows, q, args...); err != nil {
		return nil, err
	}
	out := make([]PortalAnnouncement, 0, len(rows))
	for _, r := range rows {
		out = append(out, hydrateAnnouncement(r, nowUTC))
	}
	return out, nil
}

func validateAnnouncementInput(in UpsertAnnouncementInput) (metadata.I18nText, metadata.I18nText, string, time.Time, time.Time, error) {
	title := in.Title
	if strings.TrimSpace(title.ZhCN) == "" && strings.TrimSpace(title.EnUS) == "" {
		return title, in.Content, "", time.Time{}, time.Time{}, errors.New("announcement title is required")
	}
	if strings.TrimSpace(title.ZhCN) == "" {
		title.ZhCN = title.EnUS
	}
	if strings.TrimSpace(title.EnUS) == "" {
		title.EnUS = title.ZhCN
	}
	content := in.Content
	if strings.TrimSpace(content.EnUS) == "" {
		content.EnUS = content.ZhCN
	}
	if strings.TrimSpace(content.ZhCN) == "" {
		content.ZhCN = content.EnUS
	}
	lvl := strings.ToUpper(strings.TrimSpace(in.Level))
	switch lvl {
	case "INFO", "WARNING", "URGENT", "MAINTENANCE":
	default:
		lvl = "INFO"
	}
	startT, err := parseFlexibleUTC(in.StartDateUTC, false)
	if err != nil {
		return title, content, lvl, time.Time{}, time.Time{}, fmt.Errorf("invalid startDateUtc: %w", err)
	}
	endT, err := parseFlexibleUTC(in.EndDateUTC, true)
	if err != nil {
		return title, content, lvl, time.Time{}, time.Time{}, fmt.Errorf("invalid endDateUtc: %w", err)
	}
	if endT.Before(startT) {
		return title, content, lvl, time.Time{}, time.Time{}, errors.New("endDateUtc must be on or after startDateUtc")
	}
	return title, content, lvl, startT, endT, nil
}

// CreateAnnouncement persists a new scheduled announcement for the End-User Portal.
func (s *Service) CreateAnnouncement(ctx context.Context, in UpsertAnnouncementInput, actor string, nowUTC time.Time) (*PortalAnnouncement, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	tid := tc.TenantID
	if nowUTC.IsZero() {
		nowUTC = time.Now().UTC().Truncate(time.Second)
	}
	title, content, lvl, startT, endT, err := validateAnnouncementInput(in)
	if err != nil {
		return nil, err
	}
	titleB, _ := json.Marshal(title)
	contentB, _ := json.Marshal(content)
	pinnedInt := 0
	if in.Pinned {
		pinnedInt = 1
	}
	enabledInt := 0
	if in.Enabled {
		enabledInt = 1
	}
	if strings.TrimSpace(actor) == "" {
		actor = "admin"
	}
	id := s.db.NextID()
	q, args, _ := s.db.Builder().
		Insert("portal_announcement").
		Columns(
			"id", "tenant_id", "title_json", "content_json", "level", "pinned",
			"start_date_utc", "end_date_utc", "enabled", "created_by", "created_at_utc", "updated_at_utc",
		).
		Values(
			id, tid, string(titleB), string(contentB), lvl, pinnedInt,
			startT, endT, enabledInt, actor, nowUTC, nowUTC,
		).ToSql()
	if err := s.db.ExecTenant(ctx, q, args...); err != nil {
		return nil, err
	}
	res := hydrateAnnouncement(dbPortalAnnouncement{
		ID: id, TenantID: tid, TitleJSON: string(titleB), ContentJSON: string(contentB),
		Level: lvl, Pinned: pinnedInt, StartDateUTC: startT, EndDateUTC: endT,
		Enabled: enabledInt, CreatedBy: actor, CreatedAtUTC: nowUTC, UpdatedAtUTC: nowUTC,
	}, nowUTC)
	return &res, nil
}

// UpdateAnnouncement updates an existing portal announcement and its display date window.
func (s *Service) UpdateAnnouncement(ctx context.Context, id int64, in UpsertAnnouncementInput, nowUTC time.Time) (*PortalAnnouncement, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	tid := tc.TenantID
	if nowUTC.IsZero() {
		nowUTC = time.Now().UTC().Truncate(time.Second)
	}
	title, content, lvl, startT, endT, err := validateAnnouncementInput(in)
	if err != nil {
		return nil, err
	}
	titleB, _ := json.Marshal(title)
	contentB, _ := json.Marshal(content)
	pinnedInt := 0
	if in.Pinned {
		pinnedInt = 1
	}
	enabledInt := 0
	if in.Enabled {
		enabledInt = 1
	}
	q, args, _ := s.db.Builder().
		Update("portal_announcement").
		Set("title_json", string(titleB)).
		Set("content_json", string(contentB)).
		Set("level", lvl).
		Set("pinned", pinnedInt).
		Set("start_date_utc", startT).
		Set("end_date_utc", endT).
		Set("enabled", enabledInt).
		Set("updated_at_utc", nowUTC).
		Where(sq.Eq{"tenant_id": tid, "id": id}).
		ToSql()
	if err := s.db.ExecTenant(ctx, q, args...); err != nil {
		return nil, err
	}
	var row dbPortalAnnouncement
	qGet, aGet, _ := s.db.Builder().
		Select(
			"id", "tenant_id", "title_json", "content_json", "level", "pinned",
			"start_date_utc", "end_date_utc", "enabled", "created_by", "created_at_utc", "updated_at_utc",
		).
		From("portal_announcement").
		Where(sq.Eq{"tenant_id": tid, "id": id}).
		Limit(1).
		ToSql()
	if err := s.db.GetTenant(ctx, &row, qGet, aGet...); err != nil {
		return nil, fmt.Errorf("announcement %d not found", id)
	}
	res := hydrateAnnouncement(row, nowUTC)
	return &res, nil
}

// DeleteAnnouncement removes an announcement for the current tenant.
func (s *Service) DeleteAnnouncement(ctx context.Context, id int64) error {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return err
	}
	tid := tc.TenantID
	q, args, _ := s.db.Builder().Delete("portal_announcement").Where(sq.Eq{"tenant_id": tid, "id": id}).ToSql()
	return s.db.ExecTenant(ctx, q, args...)
}
