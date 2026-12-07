import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search, User, X } from "lucide-react";

export interface SearchableUserOption {
  id: number;
  name: string;
  username?: string;
  email?: string;
  phone?: string;
  subtitle?: string;
  groupLabel?: string;
}

/**
 * Universal Searchable User / Customer / Requester / Assignee Combobox.
 * Supports real-time fuzzy search by name, username, email, phone, or job title/group,
 * plus optional free-text custom customer entry (`allowFreeText`).
 */
export function SearchableUserSelect({
  users,
  selectedId = 0,
  selectedText = "",
  allowFreeText = false,
  placeholder = "搜索并选择人员（姓名 / 账号 / 邮箱 / 电话）...",
  emptyOptionLabel,
  disabled = false,
  onSelectUser,
  onFreeTextChange,
  className = "",
}: {
  users: SearchableUserOption[];
  selectedId?: number;
  selectedText?: string;
  allowFreeText?: boolean;
  placeholder?: string;
  emptyOptionLabel?: string;
  disabled?: boolean;
  onSelectUser: (user: SearchableUserOption | null) => void;
  onFreeTextChange?: (text: string) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const selectedObj = useMemo(
    () => (selectedId > 0 ? users.find((u) => u.id === selectedId) ?? null : null),
    [users, selectedId],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) =>
      `${u.name} ${u.username ?? ""} ${u.email ?? ""} ${u.phone ?? ""} ${u.subtitle ?? ""} ${u.groupLabel ?? ""}`
        .toLowerCase()
        .includes(q),
    );
  }, [users, query]);

  const grouped = useMemo(() => {
    const groups: { label: string; items: SearchableUserOption[] }[] = [];
    const map = new Map<string, SearchableUserOption[]>();
    for (const u of filtered) {
      const g = u.groupLabel || "";
      let arr = map.get(g);
      if (!arr) {
        arr = [];
        map.set(g, arr);
        groups.push({ label: g, items: arr });
      }
      arr.push(u);
    }
    return groups;
  }, [filtered]);

  const displayLabel = selectedObj
    ? `${selectedObj.name}${selectedObj.username ? ` (@${selectedObj.username})` : ""}`
    : selectedText || "";

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <div
        onClick={() => {
          if (disabled) return;
          setOpen((v) => !v);
          setTimeout(() => inputRef.current?.focus(), 20);
        }}
        className={`flex w-full items-center justify-between gap-1.5 rounded-xl border bg-white px-3 py-2 text-xs transition ${
          disabled
            ? "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400"
            : open
              ? "cursor-pointer border-indigo-500 ring-2 ring-indigo-500/20"
              : "cursor-pointer border-slate-200 hover:border-slate-300"
        }`}
      >
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <User className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          <span className={`truncate ${displayLabel ? "font-medium text-slate-900" : "text-slate-400"}`}>
            {displayLabel || emptyOptionLabel || placeholder}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {!disabled && (selectedObj || (allowFreeText && selectedText)) && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSelectUser(null);
                onFreeTextChange?.("");
                setQuery("");
              }}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              title="清除选择"
            >
              <X className="h-3 w-3" />
            </button>
          )}
          <ChevronDown className={`h-3.5 w-3.5 text-slate-400 transition ${open ? "rotate-180" : ""}`} />
        </div>
      </div>

      {open && !disabled && (
        <div className="absolute left-0 right-0 z-50 mt-1.5 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
          {/* Embedded Live Search Input */}
          <div className="relative border-b border-slate-100 bg-slate-50/70 p-2">
            <Search className="pointer-events-none absolute left-4 top-4 h-3.5 w-3.5 text-slate-400" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="输入姓名、账号、邮箱、电话或部门搜索..."
              className="w-full rounded-lg border border-slate-200 bg-white pl-7 pr-7 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="absolute right-4 top-4 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          {/* Searchable Results List */}
          <div className="max-h-60 overflow-y-auto p-1 text-xs">
            {emptyOptionLabel && !query.trim() && (
              <button
                type="button"
                onClick={() => {
                  onSelectUser(null);
                  setOpen(false);
                  setQuery("");
                }}
                className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left transition cursor-pointer ${
                  selectedId === 0 && !selectedText
                    ? "bg-indigo-50 font-semibold text-indigo-700"
                    : "text-slate-500 hover:bg-slate-50"
                }`}
              >
                <span>{emptyOptionLabel}</span>
                {selectedId === 0 && !selectedText && <Check className="h-3.5 w-3.5 text-indigo-600" />}
              </button>
            )}

            {allowFreeText && query.trim() && (
              <button
                type="button"
                onClick={() => {
                  onSelectUser(null);
                  onFreeTextChange?.(query.trim());
                  setOpen(false);
                  setQuery("");
                }}
                className="mb-1 flex w-full items-center gap-1.5 rounded-lg bg-indigo-50/70 px-2.5 py-2 text-left font-medium text-indigo-700 hover:bg-indigo-100 cursor-pointer"
              >
                <span>使用自定义名称：</span>
                <strong className="truncate">「{query.trim()}」</strong>
              </button>
            )}

            {filtered.length === 0 ? (
              <div className="py-5 text-center text-[11px] text-slate-400">未找到匹配人员</div>
            ) : (
              grouped.map((grp) => (
                <div key={grp.label || "_all"} className="space-y-0.5">
                  {grp.label && (
                    <div className="px-2.5 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">
                      {grp.label}
                    </div>
                  )}
                  {grp.items.map((u) => {
                    const isSel = selectedId > 0 && u.id === selectedId;
                    return (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => {
                          onSelectUser(u);
                          onFreeTextChange?.(u.name);
                          setOpen(false);
                          setQuery("");
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition cursor-pointer ${
                          isSel ? "bg-indigo-50 text-indigo-800" : "text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate font-semibold text-slate-900">{u.name}</span>
                            {u.username && (
                              <code className="shrink-0 rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px] text-indigo-700">
                                @{u.username}
                              </code>
                            )}
                          </div>
                          {(u.email || u.phone || u.subtitle) && (
                            <div className="truncate text-[10px] text-slate-500">
                              {[u.subtitle, u.email, u.phone].filter(Boolean).join(" · ")}
                            </div>
                          )}
                        </div>
                        {isSel && <Check className="h-3.5 w-3.5 shrink-0 text-indigo-600" />}
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
