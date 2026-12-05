package auth

import (
	"context"
	"fmt"
	"net/url"
	"strings"

	"github.com/coreos/go-oidc/v3/oidc"
	"golang.org/x/oauth2"
)

// OIDCProviderConfig describes a tenant-scoped Enterprise OIDC Identity Provider.
type OIDCProviderConfig struct {
	ID          int64  `json:"id"`
	TenantID    int64  `json:"tenantId"`
	Code        string `json:"code"`
	IssuerURL   string `json:"issuerUrl"`
	ClientID    string `json:"clientId"`
	RedirectURL string `json:"redirectUrl"`
	Scopes      string `json:"scopes"`
	Enabled     bool   `json:"enabled"`
}

// OIDCAuthURLResult contains the constructed authorization redirect URL and discovery status.
type OIDCAuthURLResult struct {
	ProviderCode     string `json:"providerCode"`
	AuthorizationURL string `json:"authorizationUrl"`
	DiscoveryUsed    bool   `json:"discoveryUsed"`
}

// DiscoverAndBuildAuthURL attempts live OIDC discovery via coreos/go-oidc/v3 and builds
// the standard OAuth2 authorization code URL. If the external IdP is unreachable in an
// offline/air-gapped demo environment, it falls back deterministically to the standard
// <issuer>/authorize endpoint while reporting DiscoveryUsed=false.
func DiscoverAndBuildAuthURL(ctx context.Context, cfg OIDCProviderConfig, state string) (*OIDCAuthURLResult, error) {
	if strings.TrimSpace(cfg.IssuerURL) == "" || strings.TrimSpace(cfg.ClientID) == "" {
		return nil, fmt.Errorf("OIDC provider issuerUrl and clientId are required")
	}

	scopes := splitScopes(cfg.Scopes)
	provider, err := oidc.NewProvider(ctx, cfg.IssuerURL)
	if err == nil {
		oauthCfg := oauth2.Config{
			ClientID:    cfg.ClientID,
			Endpoint:    provider.Endpoint(),
			RedirectURL: cfg.RedirectURL,
			Scopes:      scopes,
		}
		return &OIDCAuthURLResult{
			ProviderCode:     cfg.Code,
			AuthorizationURL: oauthCfg.AuthCodeURL(state),
			DiscoveryUsed:    true,
		}, nil
	}

	// Offline/air-gapped deterministic fallback URL
	base := strings.TrimRight(cfg.IssuerURL, "/") + "/authorize"
	u, parseErr := url.Parse(base)
	if parseErr != nil {
		return nil, fmt.Errorf("invalid OIDC issuer URL %q: %w", cfg.IssuerURL, parseErr)
	}
	q := u.Query()
	q.Set("response_type", "code")
	q.Set("client_id", cfg.ClientID)
	q.Set("redirect_uri", cfg.RedirectURL)
	q.Set("scope", strings.Join(scopes, " "))
	q.Set("state", state)
	u.RawQuery = q.Encode()

	return &OIDCAuthURLResult{
		ProviderCode:     cfg.Code,
		AuthorizationURL: u.String(),
		DiscoveryUsed:    false,
	}, nil
}

// VerifyIDToken validates an OIDC ID token against the provider's live JWKS using go-oidc/v3.
func VerifyIDToken(ctx context.Context, cfg OIDCProviderConfig, rawIDToken string) (*oidc.IDToken, error) {
	provider, err := oidc.NewProvider(ctx, cfg.IssuerURL)
	if err != nil {
		return nil, fmt.Errorf("OIDC discovery failed for %s: %w", cfg.IssuerURL, err)
	}
	verifier := provider.Verifier(&oidc.Config{ClientID: cfg.ClientID})
	return verifier.Verify(ctx, rawIDToken)
}

func splitScopes(raw string) []string {
	fields := strings.Fields(strings.ReplaceAll(raw, ",", " "))
	hasOpenID := false
	for _, f := range fields {
		if f == oidc.ScopeOpenID {
			hasOpenID = true
		}
	}
	if !hasOpenID {
		fields = append([]string{oidc.ScopeOpenID}, fields...)
	}
	return fields
}
