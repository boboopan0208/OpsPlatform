package auth_test

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"ops-platform/server/internal/kernel/auth"
)

func TestTokenSignVerifyAndExpiration(t *testing.T) {
	mgr := auth.NewTokenManager("unit-test-secret", time.Hour)
	now := time.Date(2026, 10, 1, 8, 0, 0, 0, time.UTC)

	tok, err := mgr.Sign(auth.AuthClaims{
		TenantID:          1001,
		TenantCode:        "demo",
		UserID:            10001,
		Username:          "admin",
		EffectiveTimezone: "Asia/Shanghai",
		Locale:            "zh-CN",
		Roles:             []string{"TENANT_ADMIN"},
	}, now)
	if err != nil {
		t.Fatalf("Sign failed: %v", err)
	}

	got, err := mgr.Verify(tok, now.Add(30*time.Minute))
	if err != nil {
		t.Fatalf("Verify failed: %v", err)
	}
	if got.TenantID != 1001 || got.Username != "admin" {
		t.Fatalf("unexpected claims: %+v", got)
	}

	// Tampered signature must fail
	if _, err := mgr.Verify(tok+"tamper", now); !errors.Is(err, auth.ErrInvalidToken) {
		t.Fatalf("expected ErrInvalidToken for tampered token, got %v", err)
	}

	// Expired token must fail
	if _, err := mgr.Verify(tok, now.Add(2*time.Hour)); !errors.Is(err, auth.ErrExpiredToken) {
		t.Fatalf("expected ErrExpiredToken for expired token, got %v", err)
	}
}

func TestPasswordHashAndVerify(t *testing.T) {
	hash, err := auth.HashPassword("Admin@2026")
	if err != nil {
		t.Fatalf("HashPassword failed: %v", err)
	}
	if !auth.VerifyPassword(hash, "Admin@2026") {
		t.Fatal("expected valid password to pass verification")
	}
	if auth.VerifyPassword(hash, "WrongPassword") {
		t.Fatal("expected wrong password to fail verification")
	}
}

func TestOIDCDiscoveryAndAuthURL(t *testing.T) {
	var srv *httptest.Server
	srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/.well-known/openid-configuration" {
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{
				"issuer":                 srv.URL,
				"authorization_endpoint": srv.URL + "/oauth2/auth",
				"token_endpoint":         srv.URL + "/oauth2/token",
				"jwks_uri":               srv.URL + "/oauth2/jwks",
			})
			return
		}
		http.NotFound(w, r)
	}))
	defer srv.Close()

	res, err := auth.DiscoverAndBuildAuthURL(context.Background(), auth.OIDCProviderConfig{
		Code:        "corp-sso",
		IssuerURL:   srv.URL,
		ClientID:    "opsplatform-web",
		RedirectURL: "http://localhost:8080/api/v1/auth/oidc/callback",
		Scopes:      "openid profile email",
		Enabled:     true,
	}, "state-123")
	if err != nil {
		t.Fatalf("DiscoverAndBuildAuthURL failed: %v", err)
	}
	if !res.DiscoveryUsed {
		t.Fatal("expected live OIDC discovery against mock server")
	}
	if !strings.Contains(res.AuthorizationURL, srv.URL+"/oauth2/auth") || !strings.Contains(res.AuthorizationURL, "client_id=opsplatform-web") {
		t.Fatalf("unexpected authorization URL: %s", res.AuthorizationURL)
	}

	// Offline/unreachable issuer fallback URL + automatic openid scope injection
	offlineCtx, cancel := context.WithTimeout(context.Background(), 200*time.Millisecond)
	defer cancel()
	offlineRes, err := auth.DiscoverAndBuildAuthURL(offlineCtx, auth.OIDCProviderConfig{
		Code:        "offline-idp",
		IssuerURL:   "http://127.0.0.1:1/idp",
		ClientID:    "client-1",
		RedirectURL: "http://localhost:8080/cb",
		Scopes:      "profile,email",
		Enabled:     true,
	}, "st-9")
	if err != nil {
		t.Fatalf("offline fallback failed: %v", err)
	}
	if offlineRes.DiscoveryUsed || !strings.Contains(offlineRes.AuthorizationURL, "openid") {
		t.Fatalf("expected offline fallback with openid scope, got %+v", offlineRes)
	}

	// Invalid config rejected
	if _, err := auth.DiscoverAndBuildAuthURL(context.Background(), auth.OIDCProviderConfig{}, "st"); err == nil {
		t.Fatal("expected error for empty OIDC config")
	}
}

func TestClaimsContextAndDefaultManager(t *testing.T) {
	mgr := auth.NewTokenManager("", 0)
	tok, err := mgr.Sign(auth.AuthClaims{TenantID: 1001, UserID: 7, Username: "tester"}, time.Time{})
	if err != nil {
		t.Fatalf("Sign with default secret failed: %v", err)
	}
	claims, err := mgr.Verify(tok, time.Time{})
	if err != nil {
		t.Fatalf("Verify failed: %v", err)
	}

	if _, ok := auth.ClaimsFromContext(context.Background()); ok {
		t.Fatal("expected no claims in empty context")
	}
	ctx := auth.WithClaims(context.Background(), claims)
	got, ok := auth.ClaimsFromContext(ctx)
	if !ok || got.Username != "tester" {
		t.Fatalf("expected claims from context, got %+v ok=%v", got, ok)
	}
	if _, err := mgr.Verify("not-a-jwt", time.Now()); !errors.Is(err, auth.ErrInvalidToken) {
		t.Fatalf("expected ErrInvalidToken, got %v", err)
	}
}
