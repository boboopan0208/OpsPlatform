package license

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"strings"
	"time"

	sq "github.com/Masterminds/squirrel"

	"ops-platform/server/internal/kernel/dialect"
	"ops-platform/server/internal/kernel/metadata"
)

const (
	LicensePrefix       = "OPS-LIC-V1"
	PlatformTenantID    = int64(1001)
	DefaultSalesContact = "销售代表：陈经理 | 电话：400-880-2027 | 邮箱：sales@opsplatform.cn"
	defaultSigningKey   = "opsplatform-m3-license-hmac-sha256-signing-secret-2026"
)

var (
	ErrInvalidLicenseKey   = errors.New("invalid or malformed license key")
	ErrInvalidSignature    = errors.New("license cryptographic signature verification failed")
	ErrInvalidLicenseInput = errors.New("invalid license generation parameters")
)

type dbLicenseRow struct {
	ID           int64     `db:"id"`
	TenantID     int64     `db:"tenant_id"`
	LicenseKey   string    `db:"license_key"`
	CustomerOrg  string    `db:"customer_org"`
	Edition      string    `db:"edition"`
	MaxEngineers int       `db:"max_engineers"`
	IssuedAtUTC  time.Time `db:"issued_at_utc"`
	ExpiresAtUTC time.Time `db:"expires_at_utc"`
	Status       string    `db:"status"`
	IssuedBy     string    `db:"issued_by"`
	SalesContact string    `db:"sales_contact"`
	Notes        string    `db:"notes"`
	CreatedAtUTC time.Time `db:"created_at_utc"`
}

// Payload is the signed JSON claims embedded inside OPS-LIC-V1.<payload>.<sig>.
type Payload struct {
	LicenseID    int64  `json:"lid,string"`
	CustomerOrg  string `json:"org"`
	Edition      string `json:"edition"`
	MaxEngineers int    `json:"maxEngineers"`
	IssuedAtUTC  string `json:"issuedAtUtc"`
	ExpiresAtUTC string `json:"expiresAtUtc"`
	SalesContact string `json:"salesContact"`
}

// Record represents a persisted application license in sys_license.
type Record struct {
	ID           int64     `json:"id,string"`
	TenantID     int64     `json:"tenantId"`
	LicenseKey   string    `json:"licenseKey"`
	CustomerOrg  string    `json:"customerOrg"`
	Edition      string    `json:"edition"`
	MaxEngineers int       `json:"maxEngineers"`
	IssuedAtUTC  time.Time `json:"issuedAtUtc"`
	ExpiresAtUTC time.Time `json:"expiresAtUtc"`
	Status       string    `json:"status"` // ACTIVE | SUPERSEDED | REVOKED
	IssuedBy     string    `json:"issuedBy"`
	SalesContact string    `json:"salesContact"`
	Notes        string    `json:"notes"`
	CreatedAtUTC time.Time `json:"createdAtUtc"`
}

// StatusSummary summarizes live platform license posture, seat consumption, and expiration alerts.
type StatusSummary struct {
	Licensed       bool              `json:"licensed"`
	Status         string            `json:"status"` // VALID | EXPIRING_SOON | EXPIRED | SEAT_EXCEEDED | UNLICENSED
	Expired        bool              `json:"expired"`
	SeatExceeded   bool              `json:"seatExceeded"`
	DaysRemaining  int               `json:"daysRemaining"`
	MaxEngineers   int               `json:"maxEngineers"`
	UsedEngineers  int               `json:"usedEngineers"`
	CustomerOrg    string            `json:"customerOrg"`
	Edition        string            `json:"edition"`
	ExpiresAtUTC   string            `json:"expiresAtUtc,omitempty"`
	SalesContact   string            `json:"salesContact"`
	AlertTitle     metadata.I18nText `json:"alertTitle"`
	AlertMessage   metadata.I18nText `json:"alertMessage"`
	ActiveLicense  *Record           `json:"activeLicense,omitempty"`
	EvaluatedAtUTC string            `json:"evaluatedAtUtc"`
}

// GenerateInput specifies parameters for issuing a new signed application license.
type GenerateInput struct {
	CustomerOrg  string
	Edition      string
	MaxEngineers int
	ExpiresAtUTC time.Time
	ValidDays    int
	SalesContact string
	Notes        string
	IssuedBy     string
}

// Service manages cryptographic application license issuance, verification, and enforcement checks.
type Service struct {
	db     *dialect.ScopedDB
	secret []byte
}

// NewService constructs a License Service using an HMAC-SHA256 signing key.
func NewService(db *dialect.ScopedDB, signingSecret string) *Service {
	if strings.TrimSpace(signingSecret) == "" {
		signingSecret = defaultSigningKey
	}
	return &Service{
		db:     db,
		secret: []byte(signingSecret),
	}
}

// SignPayload creates an OPS-LIC-V1.<payload>.<signature> license string.
func (s *Service) SignPayload(p Payload) (string, error) {
	raw, err := json.Marshal(p)
	if err != nil {
		return "", err
	}
	encoded := base64.RawURLEncoding.EncodeToString(raw)
	mac := hmac.New(sha256.New, s.secret)
	_, _ = mac.Write([]byte(LicensePrefix + "." + encoded))
	sig := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	return fmt.Sprintf("%s.%s.%s", LicensePrefix, encoded, sig), nil
}

// VerifyKey validates the format and HMAC-SHA256 signature of a license key and returns its decoded Payload.
func (s *Service) VerifyKey(key string) (*Payload, error) {
	parts := strings.Split(strings.TrimSpace(key), ".")
	if len(parts) != 3 || parts[0] != LicensePrefix {
		return nil, ErrInvalidLicenseKey
	}
	mac := hmac.New(sha256.New, s.secret)
	_, _ = mac.Write([]byte(parts[0] + "." + parts[1]))
	expectedSig := mac.Sum(nil)
	gotSig, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil {
		return nil, ErrInvalidLicenseKey
	}
	if !hmac.Equal(expectedSig, gotSig) {
		return nil, ErrInvalidSignature
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return nil, ErrInvalidLicenseKey
	}
	var p Payload
	if err := json.Unmarshal(raw, &p); err != nil {
		return nil, ErrInvalidLicenseKey
	}
	if p.MaxEngineers <= 0 || strings.TrimSpace(p.CustomerOrg) == "" {
		return nil, ErrInvalidLicenseKey
	}
	if _, err := time.Parse(time.RFC3339, p.ExpiresAtUTC); err != nil {
		return nil, ErrInvalidLicenseKey
	}
	return &p, nil
}

func platformCtx(ctx context.Context) context.Context {
	return dialect.WithTenantContext(ctx, dialect.TenantContext{TenantID: PlatformTenantID, ActorID: "superadmin-license"})
}

func rowToRecord(r dbLicenseRow) Record {
	return Record{
		ID:           r.ID,
		TenantID:     r.TenantID,
		LicenseKey:   r.LicenseKey,
		CustomerOrg:  r.CustomerOrg,
		Edition:      r.Edition,
		MaxEngineers: r.MaxEngineers,
		IssuedAtUTC:  r.IssuedAtUTC.UTC(),
		ExpiresAtUTC: r.ExpiresAtUTC.UTC(),
		Status:       r.Status,
		IssuedBy:     r.IssuedBy,
		SalesContact: r.SalesContact,
		Notes:        r.Notes,
		CreatedAtUTC: r.CreatedAtUTC.UTC(),
	}
}

// Generate signs, persists, and activates a new application license (marking prior ACTIVE rows as SUPERSEDED).
func (s *Service) Generate(ctx context.Context, in GenerateInput, nowUTC time.Time) (*Record, error) {
	if nowUTC.IsZero() {
		nowUTC = time.Now().UTC().Truncate(time.Second)
	} else {
		nowUTC = nowUTC.UTC().Truncate(time.Second)
	}

	org := strings.TrimSpace(in.CustomerOrg)
	if org == "" {
		org = "默认企业客户（集团总部）"
	}
	edition := strings.ToUpper(strings.TrimSpace(in.Edition))
	if edition != "STANDARD" && edition != "ENTERPRISE" && edition != "XINCHUANG" {
		edition = "ENTERPRISE"
	}
	if in.MaxEngineers <= 0 || in.MaxEngineers > 100000 {
		return nil, fmt.Errorf("%w: maxEngineers must be between 1 and 100000", ErrInvalidLicenseInput)
	}

	expires := in.ExpiresAtUTC.UTC().Truncate(time.Second)
	if expires.IsZero() {
		days := in.ValidDays
		if days == 0 {
			days = 365
		}
		expires = nowUTC.Add(time.Duration(days) * 24 * time.Hour)
	}

	sales := strings.TrimSpace(in.SalesContact)
	if sales == "" {
		sales = DefaultSalesContact
	}
	issuedBy := strings.TrimSpace(in.IssuedBy)
	if issuedBy == "" {
		issuedBy = "superadmin"
	}

	id := s.db.NextID()
	key, err := s.SignPayload(Payload{
		LicenseID:    id,
		CustomerOrg:  org,
		Edition:      edition,
		MaxEngineers: in.MaxEngineers,
		IssuedAtUTC:  nowUTC.Format(time.RFC3339),
		ExpiresAtUTC: expires.Format(time.RFC3339),
		SalesContact: sales,
	})
	if err != nil {
		return nil, err
	}

	pctx := platformCtx(ctx)
	// Supersede prior ACTIVE licenses cleanly
	qSup, argsSup, _ := s.db.Builder().
		Update("sys_license").
		Set("status", "SUPERSEDED").
		Where(sq.Eq{"tenant_id": PlatformTenantID, "status": "ACTIVE"}).
		ToSql()
	if err := s.db.ExecTenant(pctx, qSup, argsSup...); err != nil {
		return nil, err
	}

	qIns, argsIns, err := s.db.Builder().
		Insert("sys_license").
		Columns("id", "tenant_id", "license_key", "customer_org", "edition", "max_engineers", "issued_at_utc", "expires_at_utc", "status", "issued_by", "sales_contact", "notes", "created_at_utc").
		Values(id, PlatformTenantID, key, org, edition, in.MaxEngineers, nowUTC, expires, "ACTIVE", issuedBy, sales, strings.TrimSpace(in.Notes), nowUTC).
		ToSql()
	if err != nil {
		return nil, err
	}
	if err := s.db.ExecTenant(pctx, qIns, argsIns...); err != nil {
		return nil, err
	}

	return &Record{
		ID:           id,
		TenantID:     PlatformTenantID,
		LicenseKey:   key,
		CustomerOrg:  org,
		Edition:      edition,
		MaxEngineers: in.MaxEngineers,
		IssuedAtUTC:  nowUTC,
		ExpiresAtUTC: expires,
		Status:       "ACTIVE",
		IssuedBy:     issuedBy,
		SalesContact: sales,
		Notes:        strings.TrimSpace(in.Notes),
		CreatedAtUTC: nowUTC,
	}, nil
}

// ActivateKey verifies an externally supplied license key and activates it on the platform.
func (s *Service) ActivateKey(ctx context.Context, licenseKey, actor string, nowUTC time.Time) (*Record, error) {
	payload, err := s.VerifyKey(licenseKey)
	if err != nil {
		return nil, err
	}
	if nowUTC.IsZero() {
		nowUTC = time.Now().UTC().Truncate(time.Second)
	}
	issuedAt, err := time.Parse(time.RFC3339, payload.IssuedAtUTC)
	if err != nil {
		issuedAt = nowUTC
	}
	expiresAt, _ := time.Parse(time.RFC3339, payload.ExpiresAtUTC)
	sales := strings.TrimSpace(payload.SalesContact)
	if sales == "" {
		sales = DefaultSalesContact
	}
	if strings.TrimSpace(actor) == "" {
		actor = "superadmin"
	}

	pctx := platformCtx(ctx)
	qSup, argsSup, _ := s.db.Builder().
		Update("sys_license").
		Set("status", "SUPERSEDED").
		Where(sq.Eq{"tenant_id": PlatformTenantID, "status": "ACTIVE"}).
		ToSql()
	if err := s.db.ExecTenant(pctx, qSup, argsSup...); err != nil {
		return nil, err
	}

	id := s.db.NextID()
	qIns, argsIns, err := s.db.Builder().
		Insert("sys_license").
		Columns("id", "tenant_id", "license_key", "customer_org", "edition", "max_engineers", "issued_at_utc", "expires_at_utc", "status", "issued_by", "sales_contact", "notes", "created_at_utc").
		Values(id, PlatformTenantID, strings.TrimSpace(licenseKey), payload.CustomerOrg, payload.Edition, payload.MaxEngineers, issuedAt.UTC(), expiresAt.UTC(), "ACTIVE", actor, sales, "Imported & verified via Super Admin Console", nowUTC.UTC()).
		ToSql()
	if err != nil {
		return nil, err
	}
	if err := s.db.ExecTenant(pctx, qIns, argsIns...); err != nil {
		return nil, err
	}

	return &Record{
		ID:           id,
		TenantID:     PlatformTenantID,
		LicenseKey:   strings.TrimSpace(licenseKey),
		CustomerOrg:  payload.CustomerOrg,
		Edition:      payload.Edition,
		MaxEngineers: payload.MaxEngineers,
		IssuedAtUTC:  issuedAt.UTC(),
		ExpiresAtUTC: expiresAt.UTC(),
		Status:       "ACTIVE",
		IssuedBy:     actor,
		SalesContact: sales,
		Notes:        "Imported & verified via Super Admin Console",
		CreatedAtUTC: nowUTC.UTC(),
	}, nil
}

// Revoke marks a specific license record as REVOKED.
func (s *Service) Revoke(ctx context.Context, licenseID int64) error {
	pctx := platformCtx(ctx)
	q, args, _ := s.db.Builder().
		Update("sys_license").
		Set("status", "REVOKED").
		Where(sq.Eq{"tenant_id": PlatformTenantID, "id": licenseID}).
		ToSql()
	return s.db.ExecTenant(pctx, q, args...)
}

// List returns all generated/imported license records ordered newest first.
func (s *Service) List(ctx context.Context) ([]Record, error) {
	pctx := platformCtx(ctx)
	q, args, err := s.db.Builder().
		Select("id", "tenant_id", "license_key", "customer_org", "edition", "max_engineers", "issued_at_utc", "expires_at_utc", "status", "issued_by", "sales_contact", "notes", "created_at_utc").
		From("sys_license").
		Where(sq.Eq{"tenant_id": PlatformTenantID}).
		OrderBy("created_at_utc DESC, id DESC").
		ToSql()
	if err != nil {
		return nil, err
	}
	var rows []dbLicenseRow
	if err := s.db.SelectTenant(pctx, &rows, q, args...); err != nil {
		return nil, err
	}
	out := make([]Record, 0, len(rows))
	for _, r := range rows {
		out = append(out, rowToRecord(r))
	}
	return out, nil
}

// CountActiveEngineers counts active licensed operations engineer accounts in Tenant #1001.
func (s *Service) CountActiveEngineers(ctx context.Context) int {
	pctx := platformCtx(ctx)
	q, args, _ := s.db.Builder().
		Select("COUNT(1)").
		From("iam_user").
		Where(sq.Eq{"tenant_id": PlatformTenantID, "status": "ACTIVE"}).
		ToSql()
	var cnt int
	if err := s.db.GetTenant(pctx, &cnt, q, args...); err != nil {
		return 0
	}
	return cnt
}

// GetStatus evaluates the active platform license against current UTC time and active engineer seat count.
func (s *Service) GetStatus(ctx context.Context, nowUTC time.Time) (*StatusSummary, error) {
	if nowUTC.IsZero() {
		nowUTC = time.Now().UTC().Truncate(time.Second)
	} else {
		nowUTC = nowUTC.UTC().Truncate(time.Second)
	}
	pctx := platformCtx(ctx)
	usedEngineers := s.CountActiveEngineers(ctx)

	q, args, err := s.db.Builder().
		Select("id", "tenant_id", "license_key", "customer_org", "edition", "max_engineers", "issued_at_utc", "expires_at_utc", "status", "issued_by", "sales_contact", "notes", "created_at_utc").
		From("sys_license").
		Where(sq.Eq{"tenant_id": PlatformTenantID, "status": "ACTIVE"}).
		OrderBy("created_at_utc DESC, id DESC").
		Limit(1).
		ToSql()
	if err != nil {
		return nil, err
	}

	var rows []dbLicenseRow
	if err := s.db.SelectTenant(pctx, &rows, q, args...); err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return &StatusSummary{
			Licensed:      false,
			Status:        "UNLICENSED",
			Expired:       true,
			DaysRemaining: 0,
			MaxEngineers:  0,
			UsedEngineers: usedEngineers,
			SalesContact:  DefaultSalesContact,
			AlertTitle: metadata.I18nText{
				ZhCN: "系统尚未激活有效应用许可",
				EnUS: "No Active Application License Found",
			},
			AlertMessage: metadata.I18nText{
				ZhCN: "当前平台缺少有效的应用许可，请尽快联系销售代表获取正式许可，或由超级管理员签发许可密钥。",
				EnUS: "This OpsPlatform instance has no active license. Please contact your sales representative promptly or issue a license key via Super Admin.",
			},
			EvaluatedAtUTC: nowUTC.Format(time.RFC3339),
		}, nil
	}

	rec := rowToRecord(rows[0])
	diffHours := rec.ExpiresAtUTC.Sub(nowUTC).Hours()
	daysRem := int(math.Floor(diffHours / 24.0))
	if diffHours > 0 && daysRem == 0 {
		daysRem = 1
	}
	if diffHours <= 0 && daysRem == 0 {
		daysRem = -1
	}

	expired := !nowUTC.Before(rec.ExpiresAtUTC)
	seatExceeded := usedEngineers > rec.MaxEngineers

	status := "VALID"
	alertTitle := metadata.I18nText{
		ZhCN: "应用许可有效运行中",
		EnUS: "Application License Valid",
	}
	alertMsg := metadata.I18nText{
		ZhCN: fmt.Sprintf("当前许可授权 %d 名运维工程师（已使用 %d 名），距离到期剩余 %d 天。", rec.MaxEngineers, usedEngineers, daysRem),
		EnUS: fmt.Sprintf("Licensed for %d operations engineers (%d active), %d days remaining.", rec.MaxEngineers, usedEngineers, daysRem),
	}

	switch {
	case expired:
		status = "EXPIRED"
		alertTitle = metadata.I18nText{
			ZhCN: "系统应用许可已到期，请尽快联系销售代表",
			EnUS: "Application License Expired — Contact Sales Representative",
		}
		alertMsg = metadata.I18nText{
			ZhCN: fmt.Sprintf("您的 OpsPlatform 企业应用许可（授权客户：%s）已于 %s 到期。为保障生产运维服务连续性，请尽快联系销售代表办理续期。", rec.CustomerOrg, rec.ExpiresAtUTC.Format("2006-01-02")),
			EnUS: fmt.Sprintf("Your OpsPlatform license for %s expired on %s. Please contact your sales representative promptly to renew.", rec.CustomerOrg, rec.ExpiresAtUTC.Format("2006-01-02")),
		}
	case seatExceeded:
		status = "SEAT_EXCEEDED"
		alertTitle = metadata.I18nText{
			ZhCN: "运维工程师许可席位已超额",
			EnUS: "Licensed Engineer Seat Quota Exceeded",
		}
		alertMsg = metadata.I18nText{
			ZhCN: fmt.Sprintf("当前活跃运维工程师数（%d）已超过许可席位上限（%d），请尽快联系销售代表扩容许可。", usedEngineers, rec.MaxEngineers),
			EnUS: fmt.Sprintf("Active operations engineers (%d) exceed your licensed quota (%d). Please contact your sales representative to expand seats.", usedEngineers, rec.MaxEngineers),
		}
	case daysRem <= 14:
		status = "EXPIRING_SOON"
		alertTitle = metadata.I18nText{
			ZhCN: fmt.Sprintf("应用许可将在 %d 天后到期", daysRem),
			EnUS: fmt.Sprintf("Application License Expiring in %d Days", daysRem),
		}
		alertMsg = metadata.I18nText{
			ZhCN: fmt.Sprintf("您的应用许可即将于 %s 到期，建议尽快联系销售代表提前续期。", rec.ExpiresAtUTC.Format("2006-01-02")),
			EnUS: fmt.Sprintf("Your application license expires on %s. Please contact your sales representative to renew in advance.", rec.ExpiresAtUTC.Format("2006-01-02")),
		}
	}

	return &StatusSummary{
		Licensed:       true,
		Status:         status,
		Expired:        expired,
		SeatExceeded:   seatExceeded,
		DaysRemaining:  daysRem,
		MaxEngineers:   rec.MaxEngineers,
		UsedEngineers:  usedEngineers,
		CustomerOrg:    rec.CustomerOrg,
		Edition:        rec.Edition,
		ExpiresAtUTC:   rec.ExpiresAtUTC.Format(time.RFC3339),
		SalesContact:   rec.SalesContact,
		AlertTitle:     alertTitle,
		AlertMessage:   alertMsg,
		ActiveLicense:  &rec,
		EvaluatedAtUTC: nowUTC.Format(time.RFC3339),
	}, nil
}
