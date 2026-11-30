import { useId, type ReactNode } from "react";

export interface FieldControlProps {
  id: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
}

/** 表单的一项：标签用 htmlFor 指向输入框，说明和错误用 aria-describedby 关联（读屏只念标签作为名字） */
export function Field({
  label,
  hint,
  warn,
  error,
  className,
  children,
}: {
  label: string;
  hint?: string | null;
  warn?: string | null;
  error?: string | null;
  className?: string;
  children: (p: FieldControlProps) => ReactNode;
}) {
  const id = useId();
  const ids = [warn && `${id}-warn`, hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;
  return (
    <div className={`field ${className ?? ""}`}>
      <label htmlFor={id}>{label}</label>
      {children({ id, "aria-describedby": ids, "aria-invalid": error ? true : undefined })}
      {warn ? (
        <small id={`${id}-warn`} className="hint warn">
          {warn}
        </small>
      ) : null}
      {hint ? (
        <small id={`${id}-hint`} className="hint">
          {hint}
        </small>
      ) : null}
      {error ? (
        <small id={`${id}-error`} className="field-error">
          {error}
        </small>
      ) : null}
    </div>
  );
}
