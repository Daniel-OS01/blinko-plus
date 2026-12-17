import { expect, test } from "bun:test";
import { isCardClick, isPlainClick } from "../src/components/BlinkoCard/cardClick";

const press = { x: 20, y: 30 };
const click = {
  button: 0, detail: 1, clientX: 20, clientY: 30, defaultPrevented: false,
  ctrlKey: false, metaKey: false, altKey: false, shiftKey: false,
};

test("a single press or slightly displaced tap activates the surface", () => {
  expect(isPlainClick(click, press)).toBe(true);
  expect(isPlainClick({ ...click, clientX: 23, clientY: 29 }, press)).toBe(true);
  expect(isPlainClick({ ...click, detail: 0 }, null)).toBe(true);
});

test("cancelled gestures, scrolling, selection drags and repeated clicks do not activate", () => {
  expect(isPlainClick(click, null)).toBe(false);
  for (const change of [
    { clientX: 65 }, { clientY: 2 }, { defaultPrevented: true }, { detail: 2 },
    { button: 2 }, { shiftKey: true }, { ctrlKey: true }, { altKey: true }, { metaKey: true },
  ]) {
    expect(isPlainClick({ ...click, ...change }, press)).toBe(false);
  }
});

test("card text and blank space activate while controls, portals and selections stay independent", () => {
  class Target {
    constructor(selector, parent) { this.selector = selector; this.parent = parent; }
    closest(selectors) { return selectors.split(",").includes(this.selector) ? this : this.parent?.closest(selectors) ?? null; }
  }
  const previous = { window: globalThis.window, Element: globalThis.Element };
  let selected = false;
  globalThis.Element = Target;
  globalThis.window = { getSelection: () => ({ isCollapsed: !selected, containsNode: () => selected }) };
  try {
    const article = new Target(".cursor-pointer");
    const portal = new Target();
    const currentTarget = { firstElementChild: article, contains: target => target !== portal };
    const activate = target => isCardClick({ ...click, target, currentTarget }, press);
    expect(activate(new Target("p"))).toBe(true);
    expect(activate(article)).toBe(true);
    expect(activate(portal)).toBe(false);
    for (const selector of ["a", "button", ".blinko-tag", "[role=menu]", "[data-card-control]", "input"]) {
      expect(activate(new Target(selector))).toBe(false);
      expect(activate(new Target("p", new Target(selector)))).toBe(false);
    }
    selected = true;
    expect(activate(new Target("p"))).toBe(false);
  } finally {
    Object.assign(globalThis, previous);
  }
});
