/**
 * Status-bar copy, resolved per locale, and the text of one message.
 */
import { defineStrings, formatUiString } from "@/modules/i18n";
import type { CommandStrings } from "@/modules/command/strings";
import type { StatusActivity, StatusMessage } from "@/modules/status/reducer";
import rawStrings from "@/modules/status/strings.yaml";
import { isPaneId, paneFamily } from "@/modules/workstation/panes";

/** Status-bar copy of one locale. */
export interface StatusStrings {
  messages: Record<string, string>;
  /** What runs now, by activity copy key (present continuous, ending in an ellipsis). */
  activities: Record<string, string>;
  /** An activity's share done, `{percent}`. */
  activityProgress: string;
  /** The right side's at-a-glance fragments. */
  glance: {
    today: string;
    todayNone: string;
    readTime: string;
    hold: string;
  };
  localResets: Record<string, string>;
  panes: Record<string, string>;
  counts: string;
  leaderPrefix: string;
  language: string;
}

/** Resolver of the status-bar copy. */
export const resolveStatusStrings = defineStrings<StatusStrings>(
  rawStrings,
  "modules/status/strings.yaml",
);

/**
 * The text of one running activity: its copy, then how far it got when known.
 *
 * @param activity - The activity.
 * @param strings - Status-bar copy.
 * @returns The label and the progress, the latter `null` while unknown.
 */
export const activityText = (
  activity: StatusActivity,
  strings: StatusStrings,
): { label: string; progress: string | null } => ({
  label: formatUiString(strings.activities[activity.key], activity.params),
  progress:
    activity.progress === null
      ? null
      : formatUiString(strings.activityProgress, {
          percent: Math.round(activity.progress * 100),
        }),
});

/**
 * The text of one message. Parameters named `…Key` are copy keys resolved first: `commandId`
 * names a command, `reasonKey` a command's reason, `paneKey` a pane, `whatKey` a local reset.
 *
 * @param message - The message.
 * @param strings - Status-bar copy.
 * @param commandStrings - Command copy.
 * @returns The line to show.
 */
export const messageText = (
  message: StatusMessage,
  strings: StatusStrings,
  commandStrings: CommandStrings,
): string => {
  const params: Record<string, string | number> = { ...message.params };
  if (typeof params.commandId === "string")
    params.command = commandStrings.titles[params.commandId];
  if (typeof params.reasonKey === "string")
    params.reason = commandStrings.reasons[params.reasonKey];
  if (typeof params.paneKey === "string")
    params.paneKey =
      strings.panes[
        isPaneId(params.paneKey) ? paneFamily(params.paneKey) : params.paneKey
      ];
  if (typeof params.whatKey === "string")
    params.whatKey = strings.localResets[params.whatKey];
  return formatUiString(strings.messages[message.key], params);
};
