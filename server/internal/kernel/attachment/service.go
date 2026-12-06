package attachment

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	sq "github.com/Masterminds/squirrel"

	"ops-platform/server/internal/kernel/dialect"
)

const (
	MaxFilesPerRecord       = 5
	MaxFileSizeBytes  int64 = 20 * 1024 * 1024 // 20 MB
)

var (
	ErrTooManyFiles      = errors.New("maximum 5 attachments allowed per record")
	ErrFileTooLarge      = errors.New("attachment size must be less than 20 MB")
	ErrUnsupportedFormat = errors.New("unsupported file format")
	ErrEmptyFile         = errors.New("file content is empty")
	ErrNotFound          = errors.New("attachment not found")
)

var allowedExtensions = map[string]bool{
	".pdf": true, ".doc": true, ".docx": true,
	".xls": true, ".xlsx": true, ".ppt": true, ".pptx": true,
	".txt": true, ".md": true, ".csv": true, ".log": true,
	".json": true, ".yaml": true, ".yml": true, ".xml": true,
	".png": true, ".jpg": true, ".jpeg": true, ".gif": true, ".webp": true, ".svg": true,
	".zip": true, ".tar": true, ".gz": true,
}

var unsafeNameRe = regexp.MustCompile(`[^a-zA-Z0-9._\-\p{Han}]+`)

// AttachmentDTO represents a persisted attachment metadata record.
type AttachmentDTO struct {
	ID             string `json:"id"`
	TenantID       int64  `json:"tenantId"`
	EntityType     string `json:"entityType"`
	RecordID       string `json:"recordId"`
	FileName       string `json:"fileName"`
	ContentType    string `json:"contentType"`
	SizeBytes      int64  `json:"sizeBytes"`
	UploadedBy     int64  `json:"uploadedBy"`
	UploadedByName string `json:"uploadedByName"`
	CreatedAtUTC   string `json:"createdAtUtc"`
}

type dbAttachmentRow struct {
	ID             int64     `db:"id"`
	TenantID       int64     `db:"tenant_id"`
	EntityType     string    `db:"entity_type"`
	RecordID       string    `db:"record_id"`
	FileName       string    `db:"file_name"`
	ContentType    string    `db:"content_type"`
	SizeBytes      int64     `db:"size_bytes"`
	StoragePath    string    `db:"storage_path"`
	UploadedBy     int64     `db:"uploaded_by"`
	UploadedByName string    `db:"uploaded_by_name"`
	CreatedAtUTC   time.Time `db:"created_at_utc"`
}

// Service manages tenant-isolated attachment uploads with strict quota and format rules.
type Service struct {
	db      *dialect.ScopedDB
	baseDir string
}

// NewService constructs a universal attachment service storing blobs under baseDir (default data/uploads).
func NewService(db *dialect.ScopedDB, baseDir string) *Service {
	if strings.TrimSpace(baseDir) == "" {
		baseDir = filepath.Join("data", "uploads")
	}
	return &Service{db: db, baseDir: baseDir}
}

func normalizeEntityType(raw string) (string, error) {
	v := strings.ToLower(strings.TrimSpace(raw))
	switch v {
	case "incident", "change", "service_request", "cmdb_ci", "workflow":
		return v, nil
	default:
		return "", fmt.Errorf("invalid entityType %q", raw)
	}
}

func sanitizeFileName(raw string) string {
	base := filepath.Base(strings.TrimSpace(raw))
	if base == "" || base == "." || base == string(filepath.Separator) {
		return "attachment.bin"
	}
	clean := unsafeNameRe.ReplaceAllString(base, "_")
	if len(clean) > 180 {
		ext := filepath.Ext(clean)
		clean = clean[:180-len(ext)] + ext
	}
	return clean
}

// AllowedExtensions returns the sorted list of permitted file extensions.
func AllowedExtensions() []string {
	out := make([]string, 0, len(allowedExtensions))
	for ext := range allowedExtensions {
		out = append(out, ext)
	}
	return out
}

// List returns all attachments belonging to a specific (entityType, recordId) within the active tenant.
func (s *Service) List(ctx context.Context, entityType, recordID string) ([]AttachmentDTO, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	et, err := normalizeEntityType(entityType)
	if err != nil {
		return nil, err
	}
	rid := strings.TrimSpace(recordID)
	if rid == "" {
		return make([]AttachmentDTO, 0), nil
	}
	q, args, _ := s.db.Builder().
		Select("id", "tenant_id", "entity_type", "record_id", "file_name", "content_type", "size_bytes", "storage_path", "uploaded_by", "uploaded_by_name", "created_at_utc").
		From("core_attachment").
		Where(sq.Eq{"tenant_id": tc.TenantID, "entity_type": et, "record_id": rid}).
		OrderBy("created_at_utc ASC").
		ToSql()
	var rows []dbAttachmentRow
	if err := s.db.SelectTenant(ctx, &rows, q, args...); err != nil {
		return nil, err
	}
	out := make([]AttachmentDTO, 0, len(rows))
	for _, r := range rows {
		out = append(out, rowToDTO(r))
	}
	return out, nil
}

// Upload validates size (<20MB), format whitelist, and per-record quota (<=5), then writes file + metadata.
func (s *Service) Upload(
	ctx context.Context,
	entityType, recordID, fileName, contentType string,
	data []byte,
	uploadedBy int64,
	uploadedByName string,
) (*AttachmentDTO, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	et, err := normalizeEntityType(entityType)
	if err != nil {
		return nil, err
	}
	rid := strings.TrimSpace(recordID)
	if rid == "" {
		return nil, errors.New("recordId is required")
	}
	if len(data) == 0 {
		return nil, ErrEmptyFile
	}
	if int64(len(data)) >= MaxFileSizeBytes {
		return nil, ErrFileTooLarge
	}
	cleanName := sanitizeFileName(fileName)
	ext := strings.ToLower(filepath.Ext(cleanName))
	if !allowedExtensions[ext] {
		return nil, fmt.Errorf("%w: %s", ErrUnsupportedFormat, ext)
	}

	// Enforce max 5 attachments per record
	var count int
	qCnt, aCnt, _ := s.db.Builder().
		Select("COUNT(1)").
		From("core_attachment").
		Where(sq.Eq{"tenant_id": tc.TenantID, "entity_type": et, "record_id": rid}).
		ToSql()
	if err := s.db.GetTenant(ctx, &count, qCnt, aCnt...); err != nil {
		return nil, err
	}
	if count >= MaxFilesPerRecord {
		return nil, ErrTooManyFiles
	}

	id := s.db.NextID()
	safeRid := unsafeNameRe.ReplaceAllString(rid, "_")
	dir := filepath.Join(s.baseDir, fmt.Sprintf("%d", tc.TenantID), et, safeRid)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, fmt.Errorf("mkdir attachment dir: %w", err)
	}
	diskName := fmt.Sprintf("%d_%s", id, cleanName)
	fullPath := filepath.Join(dir, diskName)
	if err := os.WriteFile(fullPath, data, 0o600); err != nil {
		return nil, fmt.Errorf("write attachment blob: %w", err)
	}

	if strings.TrimSpace(contentType) == "" {
		contentType = "application/octet-stream"
	}
	if strings.TrimSpace(uploadedByName) == "" {
		uploadedByName = "system"
	}
	now := time.Now().UTC().Truncate(time.Second)
	qIns, aIns, _ := s.db.Builder().
		Insert("core_attachment").
		Columns("id", "tenant_id", "entity_type", "record_id", "file_name", "content_type", "size_bytes", "storage_path", "uploaded_by", "uploaded_by_name", "created_at_utc").
		Values(id, tc.TenantID, et, rid, cleanName, contentType, int64(len(data)), fullPath, uploadedBy, uploadedByName, now).
		ToSql()
	if err := s.db.ExecTenant(ctx, qIns, aIns...); err != nil {
		_ = os.Remove(fullPath)
		return nil, err
	}

	dto := AttachmentDTO{
		ID:             fmt.Sprintf("%d", id),
		TenantID:       tc.TenantID,
		EntityType:     et,
		RecordID:       rid,
		FileName:       cleanName,
		ContentType:    contentType,
		SizeBytes:      int64(len(data)),
		UploadedBy:     uploadedBy,
		UploadedByName: uploadedByName,
		CreatedAtUTC:   now.Format(time.RFC3339),
	}
	return &dto, nil
}

// ReadBlob fetches the attachment metadata and raw bytes for authenticated download.
func (s *Service) ReadBlob(ctx context.Context, attachmentID int64) (*AttachmentDTO, []byte, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, nil, err
	}
	q, args, _ := s.db.Builder().
		Select("id", "tenant_id", "entity_type", "record_id", "file_name", "content_type", "size_bytes", "storage_path", "uploaded_by", "uploaded_by_name", "created_at_utc").
		From("core_attachment").
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": attachmentID}).
		Limit(1).
		ToSql()
	var row dbAttachmentRow
	if err := s.db.GetTenant(ctx, &row, q, args...); err != nil {
		return nil, nil, ErrNotFound
	}
	blob, err := os.ReadFile(row.StoragePath)
	if err != nil {
		return nil, nil, fmt.Errorf("read attachment file: %w", err)
	}
	dto := rowToDTO(row)
	return &dto, blob, nil
}

// Delete removes the attachment metadata row and best-effort deletes the blob from disk.
func (s *Service) Delete(ctx context.Context, attachmentID int64) error {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return err
	}
	q, args, _ := s.db.Builder().
		Select("id", "tenant_id", "entity_type", "record_id", "file_name", "content_type", "size_bytes", "storage_path", "uploaded_by", "uploaded_by_name", "created_at_utc").
		From("core_attachment").
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": attachmentID}).
		Limit(1).
		ToSql()
	var row dbAttachmentRow
	if err := s.db.GetTenant(ctx, &row, q, args...); err != nil {
		return ErrNotFound
	}
	qDel, aDel, _ := s.db.Builder().
		Delete("core_attachment").
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": attachmentID}).
		ToSql()
	if err := s.db.ExecTenant(ctx, qDel, aDel...); err != nil {
		return err
	}
	_ = os.Remove(row.StoragePath)
	return nil
}

func rowToDTO(r dbAttachmentRow) AttachmentDTO {
	return AttachmentDTO{
		ID:             fmt.Sprintf("%d", r.ID),
		TenantID:       r.TenantID,
		EntityType:     r.EntityType,
		RecordID:       r.RecordID,
		FileName:       r.FileName,
		ContentType:    r.ContentType,
		SizeBytes:      r.SizeBytes,
		UploadedBy:     r.UploadedBy,
		UploadedByName: r.UploadedByName,
		CreatedAtUTC:   r.CreatedAtUTC.UTC().Format(time.RFC3339),
	}
}
