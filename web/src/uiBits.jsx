import { useEffect, useRef } from "react";

export const SYNC_STATE_LABELS = {
  synced: "已同步",
  dirty: "有改动",
  behind: "落后",
  ahead: "超前",
  diverged: "分歧",
  missing: "路径丢失",
  broken: "异常",
  "no-upstream": "无上游",
  unknown: "未知",
};

export function getSyncBadgeClass(syncState) {
  const key = String(syncState || "unknown");
  if (key === "synced") return "status-badge status-synced";
  if (key === "dirty") return "status-badge status-dirty";
  if (key === "behind" || key === "diverged") return "status-badge status-behind";
  if (key === "broken" || key === "missing") return "status-badge status-broken";
  if (key === "ahead") return "status-badge status-ahead";
  return "status-badge status-unknown";
}

export function StatusBadge({ gitStatus }) {
  const syncState = gitStatus?.syncState || "unknown";
  const health = gitStatus?.healthLevel || "";
  const label = SYNC_STATE_LABELS[syncState] || syncState;
  const tip = [
    label,
    health ? `健康:${health}` : "",
    gitStatus?.ahead ? `ahead ${gitStatus.ahead}` : "",
    gitStatus?.behind ? `behind ${gitStatus.behind}` : "",
    gitStatus?.brokenReason || "",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <span className={getSyncBadgeClass(syncState)} title={tip}>
      {label}
      {health && health !== "unknown" ? <em>{health}</em> : null}
    </span>
  );
}

export function ToastStack({ toasts, onDismiss }) {
  return (
    <div className="toast-stack" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.type || "info"}`} role="status">
          <span>{t.message}</span>
          <button type="button" className="toast-close" onClick={() => onDismiss(t.id)} aria-label="关闭">
            ×
          </button>
        </div>
      ))}
    </div>
  );
}

export function ConfirmModal({ open, title, message, path, confirmLabel, danger, onConfirm, onCancel }) {
  if (!open) return null;
  return (
    <div className="modal-mask confirm-modal-mask" onClick={onCancel}>
      <div className="modal confirm-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{title || "确认操作"}</h3>
          <button type="button" onClick={onCancel}>
            关闭
          </button>
        </div>
        <div className="tab-panel">
          <p>{message}</p>
          {path ? (
            <p className="confirm-path" title={path}>
              路径：{path}
            </p>
          ) : null}
          <div className="schedule-action-row">
            <button type="button" className={danger ? "danger-btn" : ""} onClick={onConfirm}>
              {confirmLabel || "确认"}
            </button>
            <button type="button" className="ghost-btn" onClick={onCancel}>
              取消
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ActionMenu({ open, onClose, items }) {
  const menuRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    function onDoc(e) {
      if (menuRef.current?.contains(e.target)) return;
      onClose?.();
    }
    function onKey(e) {
      if (e.key === "Escape") onClose?.();
    }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="action-menu" ref={menuRef} role="menu">
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          className={`action-menu-item ${item.danger ? "danger" : ""}`}
          disabled={item.disabled}
          onClick={() => {
            onClose?.();
            item.onClick?.();
          }}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

export function PathChips({ paths, onPick, label = "最近路径" }) {
  if (!paths?.length) return null;
  return (
    <div className="path-chips-row">
      <span className="muted">{label}：</span>
      {paths.map((p) => (
        <button key={p} type="button" className="path-chip" title={p} onClick={() => onPick(p)}>
          {p}
        </button>
      ))}
    </div>
  );
}
