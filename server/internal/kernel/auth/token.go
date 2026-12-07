package auth

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strings"
	"time"

	"golang.org/x/crypto/bcrypt"
)

var (
	ErrInvalidToken = errors.New("invalid or malformed bearer token")
	ErrExpiredToken = errors.New("bearer token has expired")
)

type claimsContextKey struct{}

// AuthClaims carries authenticated multi-tenant identity and resolved timezone context.
type AuthClaims struct {
	TenantID          int64    `json:"tenantId"`
	TenantCode        string   `json:"tenantCode"`
	UserID            int64    `json:"userId"`
	Username          string   `json:"username"`
	OrgUnitID         int64    `json:"orgUnitId"`
	OrgPath           string   `json:"orgPath"`
	SiteID            int64    `json:"siteId"`
	SiteRegion        string   `json:"siteRegion"`
	EffectiveTimezone string   `json:"effectiveTimezone"`
	Locale            string   `json:"locale"`
	Roles             []string `json:"roles"`
	IssuedAt          int64    `json:"iat"`
	ExpiresAt         int64    `json:"exp"`
}

// WithClaims attaches verified AuthClaims to ctx.
func WithClaims(ctx context.Context, claims *AuthClaims) context.Context {
	return context.WithValue(ctx, claimsContextKey{}, claims)
}

// ClaimsFromContext retrieves AuthClaims from ctx.
func ClaimsFromContext(ctx context.Context) (*AuthClaims, bool) {
	c, ok := ctx.Value(claimsContextKey{}).(*AuthClaims)
	return c, ok && c != nil
}

// TokenManager signs and verifies compact HS256 JWT tokens using Go stdlib HMAC-SHA256.
type TokenManager struct {
	secret []byte
	ttl    time.Duration
}

// NewTokenManager creates a TokenManager with the provided HMAC secret and token TTL.
// When secret is empty, it reads OPS_JWT_SECRET from environment so all stateless
// replicas in an HA cluster share an identical signing/verification key.
func NewTokenManager(secret string, ttl time.Duration) *TokenManager {
	if strings.TrimSpace(secret) == "" {
		secret = strings.TrimSpace(os.Getenv("OPS_JWT_SECRET"))
	}
	if strings.TrimSpace(secret) == "" {
		secret = "opsplatform-m1-dev-signing-secret-change-in-prod"
	}
	if ttl <= 0 {
		ttl = 12 * time.Hour
	}
	return &TokenManager{
		secret: []byte(secret),
		ttl:    ttl,
	}
}

// Sign issues a compact JWT string for the given claims.
func (m *TokenManager) Sign(claims AuthClaims, nowUTC time.Time) (string, error) {
	if nowUTC.IsZero() {
		nowUTC = time.Now().UTC()
	}
	claims.IssuedAt = nowUTC.Unix()
	claims.ExpiresAt = nowUTC.Add(m.ttl).Unix()

	headerJSON := `{"alg":"HS256","typ":"JWT"}`
	payloadBytes, err := json.Marshal(claims)
	if err != nil {
		return "", fmt.Errorf("marshal claims: %w", err)
	}

	h64 := base64.RawURLEncoding.EncodeToString([]byte(headerJSON))
	p64 := base64.RawURLEncoding.EncodeToString(payloadBytes)
	signingInput := h64 + "." + p64

	mac := hmac.New(sha256.New, m.secret)
	_, _ = mac.Write([]byte(signingInput))
	sig64 := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	return signingInput + "." + sig64, nil
}

// Verify parses and cryptographically validates a compact HS256 JWT token.
func (m *TokenManager) Verify(token string, nowUTC time.Time) (*AuthClaims, error) {
	parts := strings.Split(strings.TrimSpace(token), ".")
	if len(parts) != 3 {
		return nil, ErrInvalidToken
	}

	signingInput := parts[0] + "." + parts[1]
	sigBytes, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil {
		return nil, ErrInvalidToken
	}

	mac := hmac.New(sha256.New, m.secret)
	_, _ = mac.Write([]byte(signingInput))
	expected := mac.Sum(nil)
	if !hmac.Equal(sigBytes, expected) {
		return nil, ErrInvalidToken
	}

	payloadBytes, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return nil, ErrInvalidToken
	}

	var claims AuthClaims
	if err := json.Unmarshal(payloadBytes, &claims); err != nil {
		return nil, ErrInvalidToken
	}
	if claims.TenantID <= 0 || claims.UserID <= 0 {
		return nil, ErrInvalidToken
	}
	if nowUTC.IsZero() {
		nowUTC = time.Now().UTC()
	}
	if nowUTC.Unix() > claims.ExpiresAt {
		return nil, ErrExpiredToken
	}
	return &claims, nil
}

// HashPassword computes a bcrypt hash for secure password storage.
func HashPassword(plain string) (string, error) {
	b, err := bcrypt.GenerateFromPassword([]byte(plain), bcrypt.DefaultCost)
	if err != nil {
		return "", err
	}
	return string(b), nil
}

// VerifyPassword verifies a plaintext password against its bcrypt hash.
func VerifyPassword(hash, plain string) bool {
	return bcrypt.CompareHashAndPassword([]byte(hash), []byte(plain)) == nil
}
