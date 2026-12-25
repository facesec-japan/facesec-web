/**
 * 提交时有没填好的：光标放到第一个有问题的栏，整栏（标题和红字）露出来（ISSUE-20261225-0529）。
 * 不这样做的话，红字在屏幕外面，住客以为钮坏了、一直按。
 * 找的是 Field 给控件加的 aria-invalid，日期、选择框一样；手机上会弹键盘，可以。
 */
export function focusFirstInvalid(root: ParentNode | null | undefined): boolean {
  const el = root?.querySelector<HTMLElement>('[aria-invalid="true"]');
  if (!el) return false;
  el.focus({ preventScroll: true });
  (el.closest<HTMLElement>(".field") ?? el).scrollIntoView?.({ block: "start" });
  return true;
}

/**
 * 换一步时把光标放到这一步的标题上，读屏的人才知道换页了（ISSUE-20261225-0529 顺带）。
 * 标题加 tabindex="-1"，不画框（styles.css `.screen-title:focus`）。
 */
export function focusStepTitle(root: ParentNode | null | undefined): void {
  const h = root?.querySelector<HTMLElement>("h1.screen-title");
  if (!h) return;
  if (!h.hasAttribute("tabindex")) h.setAttribute("tabindex", "-1");
  h.focus({ preventScroll: true });
}
