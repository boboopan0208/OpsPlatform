package dialect

import (
	"fmt"
	"hash/fnv"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	sq "github.com/Masterminds/squirrel"
	_ "github.com/go-sql-driver/mysql"
	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/jmoiron/sqlx"
	_ "modernc.org/sqlite"
)

// DialectType identifies a supported database engine family.
type DialectType string

const (
	DialectPostgres DialectType = "postgres"
	DialectMySQL    DialectType = "mysql"
	DialectSQLite   DialectType = "sqlite"
)

// Dialect abstracts SQL dialect differences across PostgreSQL, MySQL,
// domestic Xinchuang databases (KingbaseES, openGauss, DM8), and local SQLite.
type Dialect interface {
	Name() DialectType
	DriverName() string
	Placeholder(index int) string
	PlaceholderFormat() sq.PlaceholderFormat
	QuoteIdent(ident string) string
	JSONColumnType() string
}

type postgresDialect struct{}

func (postgresDialect) Name() DialectType                       { return DialectPostgres }
func (postgresDialect) DriverName() string                      { return "pgx" }
func (postgresDialect) Placeholder(index int) string            { return fmt.Sprintf("$%d", index) }
func (postgresDialect) PlaceholderFormat() sq.PlaceholderFormat { return sq.Dollar }
func (postgresDialect) QuoteIdent(ident string) string          { return `"` + ident + `"` }
func (postgresDialect) JSONColumnType() string                  { return "JSONB" }

type mysqlDialect struct{}

func (mysqlDialect) Name() DialectType                       { return DialectMySQL }
func (mysqlDialect) DriverName() string                      { return "mysql" }
func (mysqlDialect) Placeholder(_ int) string                { return "?" }
func (mysqlDialect) PlaceholderFormat() sq.PlaceholderFormat { return sq.Question }
func (mysqlDialect) QuoteIdent(ident string) string          { return "`" + ident + "`" }
func (mysqlDialect) JSONColumnType() string                  { return "JSON" }

type sqliteDialect struct{}

func (sqliteDialect) Name() DialectType                       { return DialectSQLite }
func (sqliteDialect) DriverName() string                      { return "sqlite" }
func (sqliteDialect) Placeholder(_ int) string                { return "?" }
func (sqliteDialect) PlaceholderFormat() sq.PlaceholderFormat { return sq.Question }
func (sqliteDialect) QuoteIdent(ident string) string          { return `"` + ident + `"` }
func (sqliteDialect) JSONColumnType() string                  { return "TEXT" }

// NewDialect returns a Dialect implementation by name.
func NewDialect(name string) (Dialect, error) {
	switch strings.ToLower(strings.TrimSpace(name)) {
	case "postgres", "postgresql", "pg", "kingbase", "opengauss":
		return postgresDialect{}, nil
	case "mysql", "mariadb":
		return mysqlDialect{}, nil
	case "sqlite", "sqlite3":
		return sqliteDialect{}, nil
	default:
		return nil, fmt.Errorf("unsupported database dialect: %q", name)
	}
}

// Config describes how to open a database connection.
type Config struct {
	Dialect string
	DSN     string
	Mode    string // "embedded-sqlite" or "external"
}

// ResolveConfig resolves database configuration from flags/env, automatically
// falling back to zero-dependency pure-Go SQLite at ./data/dev_ops.db when
// no external database is configured.
func ResolveConfig(dialectFlag, dsnFlag, fallbackDataDir string) Config {
	d := strings.TrimSpace(dialectFlag)
	if d == "" || strings.EqualFold(d, "auto") {
		d = strings.TrimSpace(os.Getenv("OPS_DB_DIALECT"))
	}
	dsn := strings.TrimSpace(dsnFlag)
	if dsn == "" {
		dsn = strings.TrimSpace(os.Getenv("OPS_DB_DSN"))
	}

	if d == "" || strings.EqualFold(d, "auto") {
		if dsn == "" {
			if fallbackDataDir == "" {
				fallbackDataDir = "./data"
			}
			dbPath := filepath.Join(fallbackDataDir, "dev_ops.db")
			return Config{
				Dialect: string(DialectSQLite),
				DSN:     dbPath,
				Mode:    "embedded-sqlite",
			}
		}
		switch {
		case strings.HasPrefix(dsn, "postgres://") || strings.HasPrefix(dsn, "postgresql://"):
			d = string(DialectPostgres)
		case strings.Contains(dsn, "@tcp("):
			d = string(DialectMySQL)
		default:
			d = string(DialectSQLite)
		}
	}

	mode := "external"
	if strings.EqualFold(d, string(DialectSQLite)) {
		mode = "embedded-sqlite"
		if dsn == "" {
			if fallbackDataDir == "" {
				fallbackDataDir = "./data"
			}
			dsn = filepath.Join(fallbackDataDir, "dev_ops.db")
		}
	}

	return Config{
		Dialect: strings.ToLower(d),
		DSN:     dsn,
		Mode:    mode,
	}
}

// OpenScopedDB opens a database connection wrapped in a tenant-aware ScopedDB.
func OpenScopedDB(cfg Config) (*ScopedDB, error) {
	d, err := NewDialect(cfg.Dialect)
	if err != nil {
		return nil, err
	}

	dsn := cfg.DSN
	if d.Name() == DialectSQLite && dsn != ":memory:" && !strings.HasPrefix(dsn, "file:") {
		dir := filepath.Dir(dsn)
		if dir != "" && dir != "." {
			if mkErr := os.MkdirAll(dir, 0o755); mkErr != nil {
				return nil, fmt.Errorf("create sqlite data directory %q: %w", dir, mkErr)
			}
		}
		dsn = filepath.ToSlash(dsn)
	}

	db, err := sqlx.Open(d.DriverName(), dsn)
	if err != nil {
		return nil, fmt.Errorf("open %s database: %w", d.Name(), err)
	}

	if d.Name() == DialectSQLite {
		db.SetMaxOpenConns(1)
		pragmas := "PRAGMA busy_timeout = 10000; PRAGMA foreign_keys = ON;"
		if dsn != ":memory:" && !strings.Contains(dsn, "mode=memory") {
			pragmas = "PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 10000; PRAGMA foreign_keys = ON;"
		}
		if _, pragmaErr := db.Exec(pragmas); pragmaErr != nil {
			_ = db.Close()
			return nil, fmt.Errorf("configure sqlite pragmas: %w", pragmaErr)
		}
	} else {
		maxOpen := parseEnvInt("OPS_DB_MAX_OPEN", 50)
		maxIdle := parseEnvInt("OPS_DB_MAX_IDLE", 10)
		db.SetMaxOpenConns(maxOpen)
		db.SetMaxIdleConns(maxIdle)
		db.SetConnMaxLifetime(30 * time.Minute)
	}

	mode := cfg.Mode
	if mode == "" {
		if d.Name() == DialectSQLite {
			mode = "embedded-sqlite"
		} else {
			mode = "external"
		}
	}

	return &ScopedDB{
		db:      db,
		dialect: d,
		mode:    mode,
		idGen:   NewIDGenerator(resolveReplicaNodeID()),
	}, nil
}

func parseEnvInt(key string, fallback int) int {
	raw := strings.TrimSpace(os.Getenv(key))
	if raw == "" {
		return fallback
	}
	v, err := strconv.Atoi(raw)
	if err != nil || v <= 0 {
		return fallback
	}
	return v
}

// resolveReplicaNodeID derives a unique 10-bit Snowflake node ID (1..1023) for stateless HA clusters
// from OPS_NODE_ID, or hashes OPS_INSTANCE_ID / hostname+PID to prevent cross-replica ID collisions.
func resolveReplicaNodeID() int64 {
	if raw := strings.TrimSpace(os.Getenv("OPS_NODE_ID")); raw != "" {
		if v, err := strconv.ParseInt(raw, 10, 64); err == nil && v >= 0 {
			return v & 0x3FF
		}
	}
	seed := strings.TrimSpace(os.Getenv("OPS_INSTANCE_ID"))
	if seed == "" {
		host, _ := os.Hostname()
		seed = fmt.Sprintf("%s-%d", host, os.Getpid())
	}
	h := fnv.New32a()
	_, _ = h.Write([]byte(seed))
	node := int64(h.Sum32()) & 0x3FF
	if node == 0 {
		node = 1
	}
	return node
}
