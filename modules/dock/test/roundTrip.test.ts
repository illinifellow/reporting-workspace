/**
 * @file Dock round trips: any operation that hides a pane and brings it back (close and show,
 * minify and restore, removal and return) must give every pane the share it had before, however
 * many times it is repeated. Catches the drift where a returning pane takes its share of an older,
 * fuller row and its neighbour grows a little on every cycle.
 */
import {
  collapsePanel,
  collectLeaves,
  expandPanel,
  reconcileLayout,
  restoreAbsentPanels,
} from "@/modules/dock/layoutModel";
import type { DockNode, PanelId } from "@/modules/dock/types";
import { WORKSTATION_CONFIG } from "@/modules/workstation/config";

const FLOOR = WORKSTATION_CONFIG.dock.floor;
const DEFAULTS = WORKSTATION_CONFIG.defaultLayout as DockNode;
const ALL: PanelId[] = ["worklist", "viewer", "report", "voice"];

/** Each pane's share of the window: the product of its share at every level. */
const shares = (root: DockNode): Record<string, number> => {
  const out: Record<string, number> = {};
  const walk = (node: DockNode, scale: number) => {
    const own = scale * (node.size ?? 1);
    if (node.kind === "leaf")
      node.panels.forEach((panel) => (out[panel] = Number(own.toFixed(6))));
    else node.children.forEach((child) => walk(child, own));
  };
  walk(root, 1);
  return out;
};

/** The dock's own cycle: reconcile the present panes against memory, then refresh memory. */
const dock = () => {
  let root = reconcileLayout(DEFAULTS, ALL, DEFAULTS, undefined, FLOOR).root;
  let memory = root;
  const settle = (present: PanelId[]) => {
    root = reconcileLayout(
      root,
      present,
      DEFAULTS,
      undefined,
      FLOOR,
      memory,
    ).root;
    memory = restoreAbsentPanels(root, memory, FLOOR);
  };
  return {
    settle,
    set: (next: DockNode) => {
      root = next;
      memory = restoreAbsentPanels(root, memory, FLOOR);
    },
    get root() {
      return root;
    },
  };
};

describe("dock round trips", () => {
  it.each([
    ["voice", ["worklist", "viewer", "report"]],
    ["report", ["worklist", "viewer", "voice"]],
    ["worklist", ["viewer", "report", "voice"]],
  ] as const)(
    "hiding and showing %s ten times returns every share",
    (_pane, without) => {
      const subject = dock();
      const before = shares(subject.root);
      for (let round = 0; round < 10; round += 1) {
        subject.settle([...without]);
        subject.settle(ALL);
      }
      expect(shares(subject.root)).toEqual(before);
    },
  );

  it("a pane shown again with only some neighbours present keeps the proportions", () => {
    const subject = dock();
    subject.settle(["worklist", "voice"]);
    const before = shares(subject.root);
    for (let round = 0; round < 10; round += 1) {
      subject.settle(["worklist"]);
      subject.settle(["worklist", "voice"]);
    }
    expect(shares(subject.root)).toEqual(before);
  });

  it("random sequences of hide, show, minify and restore return to the start", () => {
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let run = 0; run < 50; run += 1) {
      const subject = dock();
      const before = shares(subject.root);
      const hidden = new Set<PanelId>();
      const folded = new Set<PanelId>();
      for (let step = 0; step < 30; step += 1) {
        const pane = ALL[Math.floor(random() * ALL.length)];
        if (random() < 0.5) {
          if (hidden.has(pane)) hidden.delete(pane);
          else if (hidden.size < ALL.length - 1) hidden.add(pane);
          subject.settle(ALL.filter((id) => !hidden.has(id)));
        } else if (!hidden.has(pane)) {
          if (folded.has(pane)) {
            folded.delete(pane);
            subject.set(expandPanel(subject.root, pane));
          } else {
            folded.add(pane);
            subject.set(collapsePanel(subject.root, pane));
          }
        }
      }
      folded.forEach((pane) => subject.set(expandPanel(subject.root, pane)));
      subject.settle(ALL);
      const after = shares(subject.root);
      ALL.forEach((pane) => expect(after[pane]).toBeCloseTo(before[pane], 4));
      expect(collectLeaves(subject.root)).toHaveLength(ALL.length);
    }
  });
});
