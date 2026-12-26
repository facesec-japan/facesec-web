import type { ReactNode } from "react";

export function ErrorNotice({ children }: { children: ReactNode }) {
  return (
    <div className="notice notice-error" role="alert">
      {children}
    </div>
  );
}

export function InfoNotice({ children }: { children: ReactNode }) {
  return <div className="notice notice-info">{children}</div>;
}

export function Loading({ label }: { label: string }) {
  return (
    <div className="loading" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

/**
 * 读整页时先画版面的灰块（T20 页面清单第 5 节「読み込み中」），不转圈挡整页。
 * 读屏照旧念「読み込み中」。正在送、正在识别这种“在做事”的还用 Loading（转圈＋字）。
 */
export function Skeleton({ label, lines = 3 }: { label: string; lines?: number }) {
  return (
    <div className="skeleton card" role="status" aria-live="polite" data-testid="skeleton">
      <span className="visually-hidden">{label}</span>
      <div className="sk sk-title" />
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="sk sk-line" style={{ width: `${92 - i * 14}%` }} />
      ))}
      <div className="sk sk-button" />
    </div>
  );
}

