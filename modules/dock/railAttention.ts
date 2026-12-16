/**
 * @file workstation/dock/railAttention — decides which minified panes changed since the
 * reader last had them open, from the opaque revision each descriptor carries.
 */
import type { PanelId } from "@/modules/dock/types";

/** One pane as the resolver sees it: its revision token and whether it sits on a rail. */
export interface RailAttentionPane {
  id: PanelId;
  revision?: string;
  collapsed: boolean;
}

/** The resolver's memory: the revision last seen open per pane, and the panes flagged. */
export interface RailAttentionState {
  seen: ReadonlyMap<PanelId, string>;
  flagged: ReadonlySet<PanelId>;
}

/** The state before any pane has been seen. */
export const EMPTY_RAIL_ATTENTION: RailAttentionState = {
  seen: new Map(),
  flagged: new Set(),
};

/**
 * Advances the attention state. An open pane records its revision and drops its flag; a
 * railed pane is flagged once its revision differs from the one recorded; a pane first
 * met on a rail records its revision as the baseline; an absent revision changes nothing;
 * a pane no longer described is forgotten.
 *
 * @param previous - The state after the last call.
 * @param panes - Every pane currently described.
 * @returns The next state.
 */
export const resolveRailAttention = (
  previous: RailAttentionState,
  panes: readonly RailAttentionPane[],
): RailAttentionState => {
  const seen = new Map<PanelId, string>();
  const flagged = new Set<PanelId>();
  for (const { id, revision, collapsed } of panes) {
    const last = previous.seen.get(id);
    if (revision === undefined) {
      if (last !== undefined) seen.set(id, last);
      if (previous.flagged.has(id)) flagged.add(id);
      continue;
    }
    if (!collapsed || last === undefined) {
      seen.set(id, revision);
      continue;
    }
    seen.set(id, last);
    if (previous.flagged.has(id) || revision !== last) flagged.add(id);
  }
  return { seen, flagged };
};

/**
 * @param a - One set.
 * @param b - The other.
 * @returns Whether both hold the same ids.
 */
export const haveSameIds = (a: ReadonlySet<PanelId>, b: ReadonlySet<PanelId>) =>
  a.size === b.size && [...a].every((id) => b.has(id));
