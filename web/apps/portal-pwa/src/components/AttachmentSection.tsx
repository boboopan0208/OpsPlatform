import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, FileText, Paperclip, Trash2, UploadCloud } from "lucide-react";
import {
  deleteAttachment,
  fetchAttachments,
  getAttachmentDownloadUrl,
  uploadAttachment,
  type AttachmentEntityType,
} from "@opsplatform/api-client";

const MAX_FILES = 5;
const MAX_SIZE_BYTES = 20 * 1024 * 1024; // 20 MB
const ACCEPT_ATTR =
  ".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.md,.csv,.log,.json,.yaml,.yml,.xml,.png,.jpg,.jpeg,.gif,.webp,.svg,.zip,.tar,.gz";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function AttachmentSection({
  token,
  entityType,
  recordId,
  locale,
  readOnly = false,
  compact = false,
}: {
  token: string | null;
  entityType: AttachmentEntityType;
  recordId: string;
  locale: "zh-CN" | "en-US";
  readOnly?: boolean;
  compact?: boolean;
}) {
  const isZh = locale === "zh-CN";
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  const listQuery = useQuery({
    queryKey: ["attachments", entityType, recordId, token],
    queryFn: () => fetchAttachments(token!, entityType, recordId),
    enabled: Boolean(token) && Boolean(recordId),
  });

  const attachments = listQuery.data?.data.attachments ?? [];
  const remaining = Math.max(0, MAX_FILES - attachments.length);

  const handleFiles = async (fileList: FileList | null) => {
    if (!token || !recordId || !fileList || fileList.length === 0) return;
    setErrorMsg(null);
    setOkMsg(null);
    const files = Array.from(fileList);
    if (attachments.length + files.length > MAX_FILES) {
      setErrorMsg(
        isZh
          ? `最多允许上传 ${MAX_FILES} 个附件（当前已有 ${attachments.length} 个）`
          : `Maximum ${MAX_FILES} attachments allowed (${attachments.length} already uploaded)`,
      );
      return;
    }
    setUploading(true);
    try {
      for (const f of files) {
        if (f.size >= MAX_SIZE_BYTES) {
          throw new Error(
            isZh
              ? `文件 "${f.name}" 超过 20MB 限制 (${formatBytes(f.size)})`
              : `File "${f.name}" exceeds 20MB limit (${formatBytes(f.size)})`,
          );
        }
        await uploadAttachment(token, entityType, recordId, f);
      }
      await queryClient.invalidateQueries({ queryKey: ["attachments", entityType, recordId] });
      setOkMsg(isZh ? `已成功上传 ${files.length} 个附件` : `Uploaded ${files.length} file(s)`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const handleDelete = async (id: string, name: string) => {
    if (!token) return;
    setErrorMsg(null);
    try {
      await deleteAttachment(token, id);
      await queryClient.invalidateQueries({ queryKey: ["attachments", entityType, recordId] });
      setOkMsg(isZh ? `已删除附件 ${name}` : `Deleted ${name}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Delete failed");
    }
  };

  return (
    <div className={compact ? "space-y-2.5" : "space-y-3"}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
          <Paperclip className="h-3.5 w-3.5 text-indigo-600" />
          <span>{isZh ? "流程附件" : "Attachments"}</span>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-medium text-slate-600">
            {attachments.length} / {MAX_FILES}
          </span>
        </div>
        {!readOnly && (
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-slate-400">
              {isZh ? "常用文档/图片/日志/压缩包 · 单文件 < 20MB" : "Docs/Images/Logs/Zip · < 20MB each"}
            </span>
            <button
              type="button"
              disabled={uploading || remaining === 0}
              onClick={() => inputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-45 cursor-pointer"
            >
              <UploadCloud className="h-3.5 w-3.5" />
              <span>
                {uploading
                  ? isZh
                    ? "上传中..."
                    : "Uploading..."
                  : remaining === 0
                    ? isZh
                      ? "已达 5 个上限"
                      : "Max 5 Reached"
                    : isZh
                      ? "上传附件"
                      : "Upload File"}
              </span>
            </button>
            <input
              ref={inputRef}
              type="file"
              multiple
              accept={ACCEPT_ATTR}
              className="hidden"
              onChange={(e) => void handleFiles(e.target.files)}
            />
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700 ring-1 ring-rose-200">{errorMsg}</div>
      )}
      {okMsg && (
        <div className="rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-700 ring-1 ring-emerald-200">{okMsg}</div>
      )}

      {attachments.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-5 text-center text-xs text-slate-400">
          {isZh
            ? "暂无附件。支持上传 PDF、Word、Excel、PPT、图片、日志、YAML/JSON、ZIP 等常用格式（最多 5 个，单个 < 20MB）。"
            : "No attachments yet. Supports PDF, Office docs, images, logs, YAML/JSON, ZIP (max 5 files, < 20MB each)."}
        </div>
      ) : (
        <div className="divide-y divide-slate-100 rounded-xl bg-white ring-1 ring-slate-200/80">
          {attachments.map((att) => (
            <div key={att.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
              <div className="flex min-w-0 items-center gap-2.5">
                <FileText className="h-4 w-4 shrink-0 text-indigo-500" />
                <div className="min-w-0">
                  <div className="truncate font-medium text-slate-800">{att.fileName}</div>
                  <div className="text-[11px] text-slate-400">
                    {formatBytes(att.sizeBytes)} · {att.uploadedByName} · {att.createdAtUtc.slice(0, 16).replace("T", " ")} UTC
                  </div>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {token && (
                  <a
                    href={getAttachmentDownloadUrl(token, att.id)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 ring-1 ring-slate-200 hover:bg-indigo-50 hover:text-indigo-700"
                  >
                    <Download className="h-3 w-3" />
                    <span>{isZh ? "下载" : "Download"}</span>
                  </a>
                )}
                {!readOnly && (
                  <button
                    type="button"
                    onClick={() => void handleDelete(att.id, att.fileName)}
                    className="inline-flex items-center rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                    title={isZh ? "删除附件" : "Delete"}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
