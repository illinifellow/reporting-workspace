/**
 * The window family's channel: one `BroadcastChannel` per family (`windowFamilyToken`), joined by
 * the main window and each pane it popped out into its own browser window. Another tab of the
 * workspace is another family on another channel, so it never receives this family's messages.
 *
 * Messages are small and typed: who is alive (`hello`, `ping`, `bye`), what a window asks of
 * another (`return`, `close`, `raise`), where a pane window now is (`bounds`) and mirrored store actions (`action`), which keep the
 * windows of one family in the same state.
 */
import type { UnknownAction } from "@reduxjs/toolkit";
import { windowFamilyToken } from "@/modules/winsync/family";
import type { WindowBounds } from "@/modules/winsync/placement";
import type { PaneId } from "@/modules/workstation/panes";

/** Prefix of every family's channel name. */
export const WINSYNC_CHANNEL_NAME = "reporting-workspace.windows";

/**
 * @param token - A window family's token.
 * @returns The name of that family's channel.
 */
export const familyChannelName = (token: string): string =>
  `${WINSYNC_CHANNEL_NAME}:${token}`;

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
 * @param name - Channel name; defaults to this window's family channel (tests pass their own).
 * @returns The channel, or `null` where `BroadcastChannel` does not exist (server render).
 */
export const openWinsyncChannel = (name?: string): WinsyncChannel | null => {
  if (typeof BroadcastChannel === "undefined") return null;
  const channel = new BroadcastChannel(
    name ?? familyChannelName(windowFamilyToken()),
  );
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
