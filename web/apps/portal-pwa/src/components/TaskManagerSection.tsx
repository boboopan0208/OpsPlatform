import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarClock,
  CheckCircle2,
  Clock,
  Edit3,
  GripVertical,
  Plus,
  Save,
  Trash2,
  User,
  X,
} from "lucide-react";
import {
  createTask,
  deleteTask,
  fetchOrgHierarchy,
  fetchTasks,
  reorderTasks,
  updateTask,
  type TaskDTO,
} from "@opsplatform/api-client";
import { SearchableUserSelect } from "./SearchableUserSelect";

const TASK_STATUS_META: Record<string, { zh: string; en: string; cls: string }> = {
  PENDING: { zh: "待处理", en: "Pending", cls: "bg-slate-100 text-slate-700 ring-slate-200" },
  IN_PROGRESS: { zh: "进行中", en: "In Progress", cls: "bg-sky-50 text-sky-700 ring-sky-200" },
  BLOCKED: { zh: "已阻塞", en: "Blocked", cls: "bg-amber-50 text-amber-800 ring-amber-200" },
  COMPLETED: { zh: "已完成", en: "Completed", cls: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  CANCELLED: { zh: "已取消", en: "Cancelled", cls: "bg-rose-50 text-rose-700 ring-rose-200" },
};

function toLocalDatetimeInput(utcIso?: string): string {
  if (!utcIso) return "";
  const d = new Date(utcIso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromLocalDatetimeInput(localStr: string): string {
  if (!localStr.trim()) return "";
  const d = new Date(localStr);
  if (Number.isNaN(d.getTime())) return localStr;
  return d.toISOString();
}

function formatShortTime(utcIso?: string, locale = "zh-CN"): string {
  if (!utcIso) return "—";
  const d = new Date(utcIso);
  if (Number.isNaN(d.getTime())) return utcIso;
  return new Intl.DateTimeFormat(locale, {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
}

/**
 * Reusable Plug-and-Play Task Management Module Component.
 * Can be embedded into Incident, Change, Service Request, CMDB CI, or any future module
 * simply by passing `moduleKey` and `recordId`.
 * Supports:
 * - Full Create/Edit/Delete (title, description, assignee, status, planned start/end, actual completion time)
 * - HTML5 Drag-and-Drop row reordering
 * - Strictly integer sequence number (seqNo) at front of every row with direct inline editing
 */
export function TaskManagerSection({
  token,
  moduleKey,
  recordId,
  recordNo = "",
  locale = "zh-CN",
  currentUserId,
  readOnly = false,
  onMutated,
}: {
  token: string;
  moduleKey: string;
  recordId: string;
  recordNo?: string;
  locale?: "zh-CN" | "en-US";
  currentUserId?: number;
  readOnly?: boolean;
  onMutated?: () => void;
}) {
  const isZh = locale === "zh-CN";
  const queryClient = useQueryClient();

  const [modalOpen, setModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskDTO | null>(null);
  const [seqNoInput, setSeqNoInput] = useState("1");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState("PENDING");
  const [assigneeUserId, setAssigneeUserId] = useState<number>(0);
  const [plannedStart, setPlannedStart] = useState("");
  const [plannedEnd, setPlannedEnd] = useState("");
  const [actualCompleted, setActualCompleted] = useState("");
  const [saving, setSaving] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  // Drag & Drop state + inline integer seqNo editing
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [inlineSeqDrafts, setInlineSeqDrafts] = useState<Record<string, string>>({});

  const tasksQuery = useQuery({
    queryKey: ["universal-tasks", moduleKey, recordId, token],
    queryFn: () => fetchTasks(token, moduleKey, recordId),
    enabled: Boolean(token) && Boolean(recordId),
  });

  const orgQuery = useQuery({
    queryKey: ["org-hierarchy", token],
    queryFn: () => fetchOrgHierarchy(token),
    enabled: Boolean(token),
  });

  const tasks = tasksQuery.data?.data.tasks ?? [];
  const orgUsers = orgQuery.data?.data.users ?? [];

  const doneCount = useMemo(() => tasks.filter((t) => t.status === "COMPLETED").length, [tasks]);

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["universal-tasks", moduleKey, recordId] });
    void queryClient.invalidateQueries({ queryKey: ["global-audit-logs", moduleKey, recordId] });
    onMutated?.();
  };

  const openCreateModal = () => {
    setEditingTask(null);
    const nextSeq = tasks.length > 0 ? Math.max(...tasks.map((t) => Math.floor(t.seqNo))) + 1 : 1;
    setSeqNoInput(String(nextSeq));
    setTitle("");
    setDescription("");
    setStatus("PENDING");
    setAssigneeUserId(currentUserId ?? orgUsers[0]?.id ?? 0);
    setPlannedStart("");
    setPlannedEnd("");
    setActualCompleted("");
    setErrMsg(null);
    setModalOpen(true);
  };

  const openEditModal = (t: TaskDTO) => {
    setEditingTask(t);
    setSeqNoInput(String(Math.max(1, Math.floor(t.seqNo))));
    setTitle(t.title);
    setDescription(t.description || "");
    setStatus(t.status || "PENDING");
    setAssigneeUserId(t.assigneeUserId || 0);
    setPlannedStart(toLocalDatetimeInput(t.plannedStartUtc));
    setPlannedEnd(toLocalDatetimeInput(t.plannedEndUtc));
    setActualCompleted(toLocalDatetimeInput(t.actualCompletedUtc));
    setErrMsg(null);
    setModalOpen(true);
  };

  const handleSaveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg(null);
    if (!title.trim()) {
      setErrMsg(isZh ? "请填写任务名称。" : "Task title is required.");
      return;
    }
    const parsedSeq = Math.max(1, parseInt(seqNoInput.replace(/[^\d]/g, ""), 10) || 1);
    const userObj = orgUsers.find((u) => u.id === assigneeUserId);
    const assigneeName = userObj ? userObj.displayName[locale] || userObj.username : "";

    setSaving(true);
    try {
      if (editingTask) {
        await updateTask(token, editingTask.id, {
          seqNo: parsedSeq,
          title: title.trim(),
          description: description.trim(),
          status,
          assigneeUserId,
          assigneeName,
          plannedStartUtc: fromLocalDatetimeInput(plannedStart),
          plannedEndUtc: fromLocalDatetimeInput(plannedEnd),
          actualCompletedUtc: fromLocalDatetimeInput(actualCompleted),
        });
      } else {
        await createTask(token, {
          moduleKey,
          recordId,
          recordNo,
          seqNo: parsedSeq,
          title: title.trim(),
          description: description.trim(),
          status,
          assigneeUserId,
          assigneeName,
          plannedStartUtc: fromLocalDatetimeInput(plannedStart),
          plannedEndUtc: fromLocalDatetimeInput(plannedEnd),
          actualCompletedUtc: fromLocalDatetimeInput(actualCompleted),
        });
      }
      setModalOpen(false);
      invalidateAll();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : isZh ? "保存任务失败" : "Failed to save task");
    } finally {
      setSaving(false);
    }
  };

  const handleQuickComplete = async (t: TaskDTO) => {
    const nextStatus = t.status === "COMPLETED" ? "IN_PROGRESS" : "COMPLETED";
    await updateTask(token, t.id, {
      status: nextStatus,
      actualCompletedUtc: nextStatus === "COMPLETED" ? new Date().toISOString() : "",
    });
    invalidateAll();
  };

  const handleDelete = async (t: TaskDTO) => {
    await deleteTask(token, t.id);
    invalidateAll();
  };

  const handleInlineSeqCommit = async (t: TaskDTO, rawVal: string) => {
    const cleaned = rawVal.replace(/[^\d]/g, "");
    const nextSeq = Math.max(1, parseInt(cleaned, 10) || t.seqNo);
    setInlineSeqDrafts((prev) => {
      const cp = { ...prev };
      delete cp[t.id];
      return cp;
    });
    if (nextSeq === t.seqNo) return;
    await updateTask(token, t.id, { seqNo: nextSeq });
    invalidateAll();
  };

  const handleDropOnRow = async (targetId: string) => {
    if (!draggedId || draggedId === targetId) {
      setDraggedId(null);
      setDragOverId(null);
      return;
    }
    const list = [...tasks];
    const fromIdx = list.findIndex((x) => x.id === draggedId);
    const toIdx = list.findIndex((x) => x.id === targetId);
    if (fromIdx < 0 || toIdx < 0) {
      setDraggedId(null);
      setDragOverId(null);
      return;
    }
    const [moved] = list.splice(fromIdx, 1);
    list.splice(toIdx, 0, moved);
    const items = list.map((item, idx) => ({
      id: Number(item.id),
      seqNo: idx + 1,
    }));
    setDraggedId(null);
    setDragOverId(null);
    await reorderTasks(token, { moduleKey, recordId, items });
    invalidateAll();
  };

  return (
    <div className="space-y-3 text-xs">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="font-bold text-slate-800">
            {isZh ? `关联任务列表 (${doneCount}/${tasks.length} 已完成)` : `Tasks (${doneCount}/${tasks.length} done)`}
          </span>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] text-slate-500">
            {isZh ? "支持拖拽排序 · 整数序号可直接修改" : "Drag to reorder · Editable integer seq"}
          </span>
        </div>
        {!readOnly && (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white shadow-2xs hover:bg-indigo-700 transition cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{isZh ? "新建任务" : "New Task"}</span>
          </button>
        )}
      </div>

      {/* Task Table */}
      {tasks.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 py-6 text-center text-slate-400">
          {isZh ? "暂无关联任务，点击右上角「新建任务」拆分协同执行步骤。" : "No tasks yet. Click New Task to add work items."}
        </div>
      ) : (
        <div className="space-y-2">
          {tasks.map((task) => {
            const stMeta = TASK_STATUS_META[task.status] ?? TASK_STATUS_META.PENDING;
            const seqVal = inlineSeqDrafts[task.id] ?? String(Math.max(1, Math.floor(task.seqNo)));
            const isOver = dragOverId === task.id && draggedId !== task.id;
            return (
              <div
                key={task.id}
                draggable={!readOnly}
                onDragStart={() => setDraggedId(task.id)}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverId(task.id);
                }}
                onDragLeave={() => setDragOverId((cur) => (cur === task.id ? null : cur))}
                onDrop={() => void handleDropOnRow(task.id)}
                onDragEnd={() => {
                  setDraggedId(null);
                  setDragOverId(null);
                }}
                className={`group rounded-xl bg-white p-3 ring-1 transition ${
                  isOver
                    ? "ring-2 ring-indigo-500 bg-indigo-50/30"
                    : draggedId === task.id
                      ? "opacity-50 ring-slate-300"
                      : "ring-slate-200/80 hover:ring-indigo-200"
                }`}
              >
                <div className="flex flex-wrap items-start gap-2.5">
                  {/* Drag Handle + Editable Integer Sequence Number */}
                  <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                    {!readOnly && (
                      <span
                        title={isZh ? "按住拖拽排序" : "Drag to reorder"}
                        className="cursor-grab text-slate-300 hover:text-indigo-500 active:cursor-grabbing"
                      >
                        <GripVertical className="h-4 w-4" />
                      </span>
                    )}
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      disabled={readOnly}
                      value={seqVal}
                      onChange={(e) => {
                        const digitsOnly = e.target.value.replace(/[^\d]/g, "");
                        setInlineSeqDrafts((prev) => ({ ...prev, [task.id]: digitsOnly }));
                      }}
                      onBlur={() => void handleInlineSeqCommit(task, seqVal)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          (e.target as HTMLInputElement).blur();
                        }
                      }}
                      title={isZh ? "整数任务序号（可直接输入修改，回车保存）" : "Integer sequence number"}
                      className="w-10 rounded-lg border border-slate-200 bg-slate-50 py-1 text-center font-mono text-[11px] font-bold text-indigo-700 focus:border-indigo-500 focus:bg-white focus:outline-none"
                    />
                  </div>

                  {/* Main Task Info */}
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={readOnly}
                        onClick={() => void handleQuickComplete(task)}
                        title={isZh ? "点击快速切换完成状态并记录实际完成时间" : "Toggle completed"}
                        className={`shrink-0 transition cursor-pointer ${
                          task.status === "COMPLETED" ? "text-emerald-600" : "text-slate-300 hover:text-emerald-500"
                        }`}
                      >
                        <CheckCircle2 className="h-4 w-4" />
                      </button>
                      <span
                        className={`font-semibold text-[13px] ${
                          task.status === "COMPLETED" ? "line-through text-slate-400" : "text-slate-900"
                        }`}
                      >
                        {task.title}
                      </span>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ${stMeta.cls}`}>
                        {isZh ? stMeta.zh : stMeta.en}
                      </span>
                      {task.assigneeName && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                          <User className="h-3 w-3 text-slate-400" />
                          {task.assigneeName}
                        </span>
                      )}
                    </div>

                    {task.description && (
                      <p className="text-[11px] text-slate-600 leading-relaxed pl-6">{task.description}</p>
                    )}

                    {/* Planned Start / End & Actual Completed Time */}
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pl-6 text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <CalendarClock className="h-3 w-3 text-indigo-400" />
                        <span>
                          {isZh ? "计划：" : "Planned: "}
                          <strong className="font-mono text-slate-700">
                            {formatShortTime(task.plannedStartUtc, locale)} ~ {formatShortTime(task.plannedEndUtc, locale)}
                          </strong>
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3 text-emerald-500" />
                        <span>
                          {isZh ? "实际完成：" : "Actual Completed: "}
                          <strong
                            className={`font-mono ${
                              task.actualCompletedUtc ? "text-emerald-700" : "text-slate-400"
                            }`}
                          >
                            {formatShortTime(task.actualCompletedUtc, locale)}
                          </strong>
                        </span>
                      </span>
                    </div>
                  </div>

                  {/* Row Actions */}
                  {!readOnly && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditModal(task)}
                        title={isZh ? "编辑任务 / 填写实际完成时间" : "Edit Task"}
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-indigo-50 hover:text-indigo-700 cursor-pointer"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(task)}
                        title={isZh ? "删除任务" : "Delete Task"}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Task Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs">
          <form
            noValidate
            onSubmit={handleSaveModal}
            className="w-full max-w-xl rounded-2xl bg-white p-6 shadow-2xl ring-1 ring-slate-900/10 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {editingTask
                    ? isZh ? `编辑任务 #${editingTask.seqNo}` : `Edit Task #${editingTask.seqNo}`
                    : isZh ? "新建关联任务" : "Create Associated Task"}
                </h3>
                <p className="text-[11px] text-slate-400">
                  {isZh
                    ? `关联模块：${moduleKey}${recordNo ? ` · ${recordNo}` : ""}`
                    : `Linked Module: ${moduleKey}${recordNo ? ` · ${recordNo}` : ""}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {errMsg && (
              <div className="rounded-xl bg-rose-50 px-3 py-2 text-rose-700 ring-1 ring-rose-200 font-medium">
                {errMsg}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">{isZh ? "任务序号 (整数) *" : "Seq # (Int) *"}</span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={seqNoInput}
                  onChange={(e) => setSeqNoInput(e.target.value.replace(/[^\d]/g, ""))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono font-bold text-indigo-700"
                />
              </label>

              <label className="sm:col-span-3 space-y-1">
                <span className="font-semibold text-slate-700">
                  {isZh ? "任务名称 *" : "Task Title *"}
                </span>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={isZh ? "例如：执行数据库主从切换前全量备份校验" : "Task summary..."}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </label>

              <label className="sm:col-span-4 space-y-1">
                <span className="font-semibold text-slate-700">{isZh ? "任务描述" : "Description"}</span>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={isZh ? "填写详细执行步骤、验收标准或注意事项..." : "Detailed instructions & acceptance criteria..."}
                  className="w-full rounded-xl border border-slate-200 p-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </label>

              <div className="sm:col-span-2 space-y-1">
                <span className="font-semibold text-slate-700">{isZh ? "分派给谁 (执行人 · 支持搜索)" : "Assignee (Searchable)"}</span>
                <SearchableUserSelect
                  users={orgUsers.map((u) => ({
                    id: u.id,
                    name: u.displayName[locale] || u.username,
                    username: u.username,
                    email: u.email,
                    phone: u.phone,
                    subtitle: u.jobTitle,
                  }))}
                  selectedId={assigneeUserId}
                  emptyOptionLabel={isZh ? "-- 未指派 --" : "-- Unassigned --"}
                  onSelectUser={(u) => setAssigneeUserId(u?.id ?? 0)}
                />
              </div>

              <label className="sm:col-span-2 space-y-1">
                <span className="font-semibold text-slate-700">{isZh ? "任务状态" : "Status"}</span>
                <select
                  value={status}
                  onChange={(e) => {
                    const next = e.target.value;
                    setStatus(next);
                    if (next === "COMPLETED" && !actualCompleted) {
                      setActualCompleted(toLocalDatetimeInput(new Date().toISOString()));
                    }
                  }}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-semibold"
                >
                  {Object.entries(TASK_STATUS_META).map(([k, v]) => (
                    <option key={k} value={k}>
                      {isZh ? v.zh : v.en}
                    </option>
                  ))}
                </select>
              </label>

              <label className="sm:col-span-2 space-y-1">
                <span className="font-semibold text-slate-700">{isZh ? "任务计划开始时间" : "Planned Start"}</span>
                <input
                  type="datetime-local"
                  value={plannedStart}
                  onChange={(e) => setPlannedStart(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono"
                />
              </label>

              <label className="sm:col-span-2 space-y-1">
                <span className="font-semibold text-slate-700">{isZh ? "任务计划结束时间" : "Planned End"}</span>
                <input
                  type="datetime-local"
                  value={plannedEnd}
                  onChange={(e) => setPlannedEnd(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono"
                />
              </label>

              <div className="sm:col-span-4 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-emerald-800">
                    {isZh ? "任务实际完成时间（由任务执行人填写）" : "Actual Completed Time (by Executor)"}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setActualCompleted(toLocalDatetimeInput(new Date().toISOString()));
                      setStatus("COMPLETED");
                    }}
                    className="text-[11px] font-semibold text-emerald-700 hover:underline cursor-pointer"
                  >
                    {isZh ? "填入当前时间并标为已完成" : "Fill Now & Mark Completed"}
                  </button>
                </div>
                <input
                  type="datetime-local"
                  value={actualCompleted}
                  onChange={(e) => setActualCompleted(e.target.value)}
                  className="w-full rounded-xl border border-emerald-200 bg-emerald-50/30 px-3 py-2 font-mono"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-xl bg-slate-100 px-4 py-2 font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                {isZh ? "取消" : "Cancel"}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{saving ? (isZh ? "保存中..." : "Saving...") : isZh ? "保存任务" : "Save Task"}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
