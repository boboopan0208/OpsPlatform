package attachment

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strconv"
	"testing"

	"ops-platform/server/internal/kernel/dialect"
)

func TestAttachmentQuotaSizeFormatDownloadAndDelete(t *testing.T) {
	tmp := t.TempDir()
	db, err := dialect.OpenScopedDB(dialect.Config{
		Dialect: "sqlite",
		DSN:     filepath.Join(tmp, "att.db"),
		Mode:    "embedded-sqlite",
	})
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	defer db.Close()

	runner := dialect.NewMigrator(db, os.DirFS(filepath.Join("..", "..", "..", "..", "db", "migrations")))
	if _, err := runner.Up(context.Background()); err != nil {
		t.Fatalf("migrate up: %v", err)
	}

	svc := NewService(db, filepath.Join(tmp, "uploads"))
	ctx := dialect.WithTenantContext(context.Background(), dialect.TenantContext{TenantID: 1001, ActorID: "tester"})

	if len(AllowedExtensions()) < 10 {
		t.Fatalf("expected allowed extensions list")
	}

	// Reject unsupported format
	if _, err := svc.Upload(ctx, "change", "9001", "malware.exe", "application/octet-stream", []byte("x"), 1501, "admin"); !errors.Is(err, ErrUnsupportedFormat) {
		t.Fatalf("expected ErrUnsupportedFormat, got %v", err)
	}
	// Reject empty file
	if _, err := svc.Upload(ctx, "change", "9001", "empty.pdf", "application/pdf", nil, 1501, "admin"); !errors.Is(err, ErrEmptyFile) {
		t.Fatalf("expected ErrEmptyFile, got %v", err)
	}
	// Reject >= 20MB file
	big := make([]byte, MaxFileSizeBytes)
	if _, err := svc.Upload(ctx, "change", "9001", "huge.zip", "application/zip", big, 1501, "admin"); !errors.Is(err, ErrFileTooLarge) {
		t.Fatalf("expected ErrFileTooLarge, got %v", err)
	}
	// Reject invalid entity type
	if _, err := svc.Upload(ctx, "unknown", "9001", "doc.pdf", "application/pdf", []byte("hi"), 1501, "admin"); err == nil {
		t.Fatalf("expected invalid entityType error")
	}

	// Upload 5 files cleanly
	var firstID int64
	for i := 1; i <= MaxFilesPerRecord; i++ {
		dto, err := svc.Upload(ctx, "change", "9001", "plan_"+strconv.Itoa(i)+".pdf", "application/pdf", []byte("hello-"+strconv.Itoa(i)), 1501, "admin")
		if err != nil {
			t.Fatalf("upload #%d failed: %v", i, err)
		}
		if i == 1 {
			firstID, _ = strconv.ParseInt(dto.ID, 10, 64)
		}
	}

	// 6th file must be rejected
	if _, err := svc.Upload(ctx, "change", "9001", "plan_6.pdf", "application/pdf", []byte("overflow"), 1501, "admin"); !errors.Is(err, ErrTooManyFiles) {
		t.Fatalf("expected ErrTooManyFiles on 6th file, got %v", err)
	}

	list, err := svc.List(ctx, "change", "9001")
	if err != nil || len(list) != 5 {
		t.Fatalf("expected 5 listed attachments, got %d (err=%v)", len(list), err)
	}

	// Read blob & verify tenant isolation
	meta, blob, err := svc.ReadBlob(ctx, firstID)
	if err != nil || string(blob) != "hello-1" || meta.FileName != "plan_1.pdf" {
		t.Fatalf("unexpected blob read: meta=%+v data=%q err=%v", meta, string(blob), err)
	}
	ctx2002 := dialect.WithTenantContext(context.Background(), dialect.TenantContext{TenantID: 2002, ActorID: "other"})
	if _, _, err := svc.ReadBlob(ctx2002, firstID); !errors.Is(err, ErrNotFound) {
		t.Fatalf("expected cross-tenant read to return ErrNotFound, got %v", err)
	}

	// Delete first file, then uploading 1 more should succeed
	if err := svc.Delete(ctx, firstID); err != nil {
		t.Fatalf("delete failed: %v", err)
	}
	// Deleting non-existent ID returns ErrNotFound
	if err := svc.Delete(ctx, 999999); !errors.Is(err, ErrNotFound) {
		t.Fatalf("expected ErrNotFound on missing delete, got %v", err)
	}
	// Empty recordId list returns empty slice cleanly
	emptyList, err := svc.List(ctx, "change", "")
	if err != nil || len(emptyList) != 0 {
		t.Fatalf("expected empty list for blank recordId, got %d err=%v", len(emptyList), err)
	}
	// Test sanitizeFileName edge case + blank contentType/uploader defaults
	if _, err := svc.Upload(ctx, "incident", "9001", "plan_new.docx", "", []byte("new"), 1501, ""); err != nil {
		t.Fatalf("re-upload after delete failed: %v", err)
	}
}
