/**
 * The live map of the screen: every visible control with its accessible name and state, the
 * regions that scroll, and the seams that drag, read from the DOM and the accessibility attributes
 * the shared components set.
 *
 * A control's id is `<area>/<role>/<name>` — the pane or screen it sits in (`data-surface`), its
 * role and its accessible name — with `#2`, `#3` for repeats, so the same control keeps its id from
 * one look to the next and the language model reads it as words. An element's own `data-ui-id`
 * wins when it has one. Scroll regions are `<area>/scroll/<n>` (the largest of an area is `main`),
 * seams `<area>/seam/<name>`.
 *
 * Only what is on screen counts: hidden, inert and off-window elements are left out, and the map is
 * capped (`config.yaml`), so a request stays small.
 */
import { UIMAP_CONFIG } from "@/modules/uimap/config";

/** One control of the map. */
export interface UiControl {
  /** `<area>/<role>/<name>`. */
  id: string;
  /** States worth saying: `pressed`, `checked`, `unchecked`, `expanded`, `collapsed`, `selected`, `disabled`, `current`. */
  state?: string[];
  /** The value of a field, a select or a slider. */
  value?: string;
  /** The command the control runs, when it is a command's button. */
  command?: string;
  /** The arguments it runs the command with, when it gives some. */
  args?: Record<string, unknown>;
}

/** One scrollable region. */
export interface UiRegion {
  /** `<area>/scroll/<main|n>`. */
  id: string;
  /** Where it stands: at the top, in the middle, at the bottom. */
  at: "top" | "middle" | "bottom";
}

/** One draggable seam between panes. */
export interface UiSeam {
  /** `<area>/seam/<name>`. */
  id: string;
  orientation: "horizontal" | "vertical";
}

/** The map sent with a request. */
export interface UiSnapshot {
  controls: UiControl[];
  regions: UiRegion[];
  seams: UiSeam[];
}

/** Roles a tag stands for without an explicit `role`. */
const IMPLIED_ROLES: Readonly<
  Record<string, (element: Element) => string | null>
> = {
  BUTTON: () => "button",
  A: (element) => (element.hasAttribute("href") ? "link" : null),
  SELECT: () => "combobox",
  TEXTAREA: () => "textbox",
  SUMMARY: () => "button",
  INPUT: (element) => {
    const type = (element as HTMLInputElement).type;
    if (type === "hidden") return null;
    if (type === "checkbox") return "checkbox";
    if (type === "radio") return "radio";
    if (type === "range") return "slider";
    if (type === "button" || type === "submit") return "button";
    return type === "search" ? "searchbox" : "textbox";
  },
};

/** Roles of the config, for a quick check. */
const ROLES = new Set(UIMAP_CONFIG.roles);

/**
 * @param element - An element.
 * @returns Its role, explicit or implied by its tag; `textbox` for an editable region; `null` for none.
 */
const roleOf = (element: Element): string | null => {
  const explicit = element.getAttribute("role");
  if (explicit) return explicit;
  if (
    (element as HTMLElement).isContentEditable &&
    element.getAttribute("contenteditable") === "true"
  )
    return "textbox";
  return IMPLIED_ROLES[element.tagName]?.(element) ?? null;
};

/**
 * @param text - Any text.
 * @returns The text on one line, cut to the configured length.
 */
const tidy = (text: string | null | undefined): string =>
  (text ?? "").replace(/\s+/g, " ").trim().slice(0, UIMAP_CONFIG.maxNameChars);

/**
 * The accessible name, as assistive technology would read it first.
 *
 * @param element - A control.
 * @returns `aria-label`, the `aria-labelledby` texts, a `<label>`, the placeholder, `title`, or the
 *   text inside; empty when it has none.
 */
export const accessibleName = (element: Element): string => {
  const label = element.getAttribute("aria-label");
  if (label?.trim()) return tidy(label);
  const labelledBy = element.getAttribute("aria-labelledby");
  if (labelledBy) {
    const text = labelledBy
      .split(/\s+/)
      .map((id) => element.ownerDocument.getElementById(id)?.textContent ?? "")
      .join(" ");
    if (text.trim()) return tidy(text);
  }
  const labels = (element as HTMLInputElement).labels;
  if (labels?.length) return tidy(labels[0].textContent);
  const placeholder = element.getAttribute("placeholder");
  if (placeholder?.trim()) return tidy(placeholder);
  const title = element.getAttribute("title");
  if (title?.trim()) return tidy(title);
  return tidy(element.textContent);
};

/**
 * @param element - An element.
 * @returns The pane or screen it sits in: the dock box around it (`data-pane`, its header included),
 *   else the `pane.*` surface around it (a pane in its own window), else the nearest surface
 *   (`settings`, `stats`, `sync`, `rail`, `statusBar`), else `app`.
 */
export const areaOf = (element: Element): string => {
  const box = element.closest("[data-pane]")?.getAttribute("data-pane");
  if (box) return box;
  const pane = element.closest('[data-surface^="pane."]');
  if (pane) return (pane.getAttribute("data-surface") ?? "").slice(5);
  const surface = element
    .closest("[data-surface]")
    ?.getAttribute("data-surface");
  return surface ? surface.split(".")[0] : "app";
};

/**
 * Whether an element is on screen: rendered, not hidden from assistive technology, not inert, and
 * at least partly inside the window.
 *
 * @param element - An element.
 * @returns True when the reader can see it.
 */
const isShown = (element: Element): boolean => {
  if (element.closest('[aria-hidden="true"], [inert], [hidden]')) return false;
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  const view = element.ownerDocument.defaultView;
  if (view) {
    if (rect.bottom <= 0 || rect.right <= 0) return false;
    if (rect.top >= view.innerHeight || rect.left >= view.innerWidth)
      return false;
    const style = view.getComputedStyle(element);
    if (style.visibility === "hidden" || style.display === "none") return false;
  }
  return true;
};

/**
 * @param element - A control.
 * @returns Its states worth saying, in a fixed order; empty when none.
 */
const statesOf = (element: Element): string[] => {
  const states: string[] = [];
  const input = element as HTMLInputElement;
  const pressed = element.getAttribute("aria-pressed");
  if (pressed === "true") states.push("pressed");
  const checked =
    element.getAttribute("aria-checked") ??
    (input.type === "checkbox" || input.type === "radio"
      ? String(input.checked)
      : null);
  if (checked === "true") states.push("checked");
  if (checked === "false") states.push("unchecked");
  const expanded = element.getAttribute("aria-expanded");
  if (expanded) states.push(expanded === "true" ? "expanded" : "collapsed");
  if (element.getAttribute("aria-selected") === "true") states.push("selected");
  if (
    element.getAttribute("aria-current") &&
    element.getAttribute("aria-current") !== "false"
  )
    states.push("current");
  if (input.disabled || element.getAttribute("aria-disabled") === "true")
    states.push("disabled");
  return states;
};

/**
 * @param element - A control.
 * @param role - Its role.
 * @returns The value of a field, select or slider, cut; `undefined` for other controls.
 */
const valueOf = (element: Element, role: string): string | undefined => {
  if (role === "slider" || role === "spinbutton")
    return (
      element.getAttribute("aria-valuetext") ??
      element.getAttribute("aria-valuenow") ??
      (element as HTMLInputElement).value
    );
  if (element.tagName === "SELECT") {
    const select = element as HTMLSelectElement;
    return tidy(select.selectedOptions[0]?.textContent ?? select.value);
  }
  if (element.tagName === "INPUT" || element.tagName === "TEXTAREA")
    return tidy((element as HTMLInputElement).value) || undefined;
  return undefined;
};

/**
 * Gives ids to elements, numbering repeats of one id in DOM order.
 *
 * @param entries - Elements with their base ids, in DOM order.
 * @returns The same entries with unique ids.
 */
const uniqueIds = <Entry extends { id: string }>(entries: Entry[]): Entry[] => {
  const seen = new Map<string, number>();
  return entries.map((entry) => {
    const count = (seen.get(entry.id) ?? 0) + 1;
    seen.set(entry.id, count);
    return count === 1 ? entry : { ...entry, id: `${entry.id}#${count}` };
  });
};

/** A control found on screen, with its element. */
interface FoundControl {
  id: string;
  element: Element;
  role: string;
}

/**
 * Every visible, named control, with its id, in DOM order.
 *
 * @param root - Where to look (the document).
 * @returns The controls.
 */
const findControls = (root: ParentNode): FoundControl[] =>
  uniqueIds(
    [...root.querySelectorAll("*")].flatMap((element) => {
      const role = roleOf(element);
      if (!role || !ROLES.has(role) || !isShown(element)) return [];
      const own = element.getAttribute("data-ui-id");
      const name = accessibleName(element);
      if (!own && !name) return [];
      return [
        { id: own ?? `${areaOf(element)}/${role}/${name}`, element, role },
      ];
    }),
  );

/** A region found on screen, with its element. */
interface FoundRegion {
  id: string;
  element: HTMLElement;
}

/**
 * Every visible element that scrolls vertically, its area's largest named `main`.
 *
 * @param root - Where to look.
 * @returns The regions, in DOM order.
 */
const findRegions = (root: ParentNode): FoundRegion[] => {
  const scrollers = [...root.querySelectorAll<HTMLElement>("*")].filter(
    (element) => {
      if (element.scrollHeight <= element.clientHeight + 4) return false;
      const style =
        element.ownerDocument.defaultView?.getComputedStyle(element);
      return Boolean(
        style && /(auto|scroll)/.test(style.overflowY) && isShown(element),
      );
    },
  );
  const byArea = new Map<string, HTMLElement[]>();
  for (const element of scrollers) {
    const area = areaOf(element);
    byArea.set(area, [...(byArea.get(area) ?? []), element]);
  }
  return [...byArea].flatMap(([area, elements]) => {
    const largest = elements.reduce((top, element) =>
      element.clientHeight * element.clientWidth >
      top.clientHeight * top.clientWidth
        ? element
        : top,
    );
    let index = 0;
    return elements.map((element) => ({
      id: `${area}/scroll/${element === largest ? "main" : String((index += 1))}`,
      element,
    }));
  });
};

/**
 * Every visible seam between panes.
 *
 * @param root - Where to look.
 * @returns The seams with their elements.
 */
const findSeams = (root: ParentNode) =>
  uniqueIds(
    [...root.querySelectorAll('[role="separator"]')]
      .filter(
        (element) =>
          isShown(element) && element.getAttribute("aria-hidden") !== "true",
      )
      .map((element) => ({
        id: `${areaOf(element)}/seam/${accessibleName(element) || "split"}`,
        element,
        orientation:
          element.getAttribute("aria-orientation") === "horizontal"
            ? ("horizontal" as const)
            : ("vertical" as const),
      })),
  );

/**
 * @param element - A scroll region.
 * @returns Where it stands.
 */
const scrollPosition = (element: HTMLElement): UiRegion["at"] =>
  element.scrollTop <= 2
    ? "top"
    : element.scrollTop + element.clientHeight >= element.scrollHeight - 2
      ? "bottom"
      : "middle";

/**
 * @param element - A control marked with the command it runs, or `null`.
 * @returns The arguments of `data-command-args`, or `undefined` when it has none or they do not
 *   parse as an object.
 */
const commandArgsOf = (
  element: Element | null,
): Record<string, unknown> | undefined => {
  const raw = element?.getAttribute("data-command-args");
  if (!raw) return undefined;
  try {
    const args: unknown = JSON.parse(raw);
    return typeof args === "object" && args !== null && !Array.isArray(args)
      ? (args as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
};

/**
 * Reads the map of the screen.
 *
 * @param root - Where to look; the document by default.
 * @returns The controls, regions and seams on screen, each list capped.
 */
export const snapshotUi = (root: ParentNode = document): UiSnapshot => ({
  controls: findControls(root)
    .slice(0, UIMAP_CONFIG.maxControls)
    .map(({ id, element, role }) => {
      const state = statesOf(element);
      const value = valueOf(element, role);
      const marked = element.closest("[data-command]");
      const command = marked?.getAttribute("data-command") ?? undefined;
      const args = commandArgsOf(marked);
      return {
        id,
        ...(state.length ? { state } : {}),
        ...(value ? { value } : {}),
        ...(command ? { command } : {}),
        ...(command && args ? { args } : {}),
      };
    }),
  regions: findRegions(root)
    .slice(0, UIMAP_CONFIG.maxRegions)
    .map(({ id, element }) => ({ id, at: scrollPosition(element) })),
  seams: findSeams(root)
    .slice(0, UIMAP_CONFIG.maxSeams)
    .map(({ id, orientation }) => ({ id, orientation })),
});

/**
 * Finds a control of the map by its id.
 *
 * @param id - The id from a snapshot.
 * @param root - Where to look.
 * @returns The element with its role, or `null` when it is no longer on screen.
 */
export const findControl = (
  id: string,
  root: ParentNode = document,
): { element: Element; role: string } | null => {
  const found = findControls(root).find((entry) => entry.id === id);
  return found ? { element: found.element, role: found.role } : null;
};

/**
 * Finds a scroll region: by its id, else the main one of a pane or screen.
 *
 * @param target - `{ region }` (an id) or `{ area }` (`worklist`, `report`, `settings`…).
 * @param root - Where to look.
 * @returns The element, or `null`.
 */
export const findRegion = (
  target: { region?: string; area?: string },
  root: ParentNode = document,
): HTMLElement | null => {
  const regions = findRegions(root);
  const id = target.region ?? `${target.area}/scroll/main`;
  return regions.find((entry) => entry.id === id)?.element ?? null;
};

/**
 * Finds a seam by its id.
 *
 * @param id - The id from a snapshot.
 * @param root - Where to look.
 * @returns The element, or `null`.
 */
export const findSeam = (
  id: string,
  root: ParentNode = document,
): Element | null =>
  findSeams(root).find((entry) => entry.id === id)?.element ?? null;
