/**
 * The window family's channel: one `BroadcastChannel` every window of the workspace on this
 * origin joins — the main window and each pane popped out into its own browser window.
 *
 * Messages are small and typed: who is alive (`hello`, `ping`, `bye`), what a window asks of
 * another (`return`, `close`, `raise`), where a pane window now is (`bounds`) and mirrored store actions (`action`), which keep the
 * windows of one family in the same state.
 */
import type { UnknownAction } from "@reduxjs/toolkit";
import type { WindowBounds } from "@/modules/winsync/placement";
import type { PaneId } from "@/modules/workstation/panes";

/** Name of the family's channel. */
export const WINSYNC_CHANNEL_NAME = "reporting-workspace.windows";

/** A message on the channel. */
export type WinsyncMessage =
  | { kind: "ping" }
  | { kind: "hello"; pane: PaneId }
  | { kind: "bye"; pane: PaneId }
  | { kind: "return"; pane: PaneId }
  | { kind: "close"; pane: PaneId }
  | { kind: "raise"; pane: PaneId }
  | { kind: "bounds"; pane: PaneId; bounds: WindowBounds }
  | { kind: "action"; action: UnknownAction };

/** A joined channel. */
export interface WinsyncChannel {
  post: (message: WinsyncMessage) => void;
  listen: (handler: (message: WinsyncMessage) => void) => () => void;
  close: () => void;
}

/**
 * Narrows a received value to a message.
 *
 * @param value - `MessageEvent.data`.
 * @returns True for a well-formed message.
 */
export const isWinsyncMessage = (value: unknown): value is WinsyncMessage =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as { kind?: unknown }).kind === "string";

/**
 * Joins the family's channel.
 *
 * @param name - Channel name (tests pass their own).
 * @returns The channel, or `null` where `BroadcastChannel` does not exist (server render).
 */
export const openWinsyncChannel = (
  name: string = WINSYNC_CHANNEL_NAME,
): WinsyncChannel | null => {
  if (typeof BroadcastChannel === "undefined") return null;
  const channel = new BroadcastChannel(name);
  return {
    post: (message) => channel.postMessage(message),
    listen: (handler) => {
      const listener = (event: MessageEvent) => {
        if (isWinsyncMessage(event.data)) handler(event.data);
      };
      channel.addEventListener("message", listener);
      return () => channel.removeEventListener("message", listener);
    },
    close: () => channel.close(),
  };
};
