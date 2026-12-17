import type { MouseEvent } from "react";

const controls = [
  "button", "a", "input", "textarea", "select", "label", "summary", "audio", "video", "img", "svg",
  "[contenteditable]", "[data-card-control]", "[data-slot=trigger]", "[aria-haspopup]",
  "[role=button]", "[role=menu]", "[role=menuitem]", "[role=checkbox]", "[role=link]",
  ".blinko-tag", ".blinko-reference", ".cursor-pointer",
].join(",");

export type Press = { x: number; y: number };
type Click = Pick<MouseEvent, "defaultPrevented" | "button" | "detail" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "clientX" | "clientY">;

export function isPlainClick(e: Click, start: Press | null) {
  if (e.defaultPrevented || e.button !== 0 || e.detail > 1 || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return false;
  // Keyboard activation has no preceding pointer event.
  return e.detail === 0 || (start !== null && Math.hypot(e.clientX - start.x, e.clientY - start.y) <= 8);
}

export function isCardClick(e: MouseEvent<HTMLDivElement>, start: Press | null) {
  if (!isPlainClick(e, start)) return false;
  const { target, currentTarget } = e;
  if (!(target instanceof Element) || !currentTarget.contains(target)) return false;
  const control = target.closest(controls);
  // Article cards themselves have cursor-pointer. Only exclude controls inside the card.
  if (control && control !== currentTarget.firstElementChild && currentTarget.contains(control)) return false;
  const selection = window.getSelection();
  return !selection || selection.isCollapsed || !selection.containsNode(currentTarget, true);
}
