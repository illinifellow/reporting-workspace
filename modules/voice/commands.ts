/**
 * Commands of voice: switch between commands and dictation, cancel the steps still waiting, show
 * the "What can I say?" list.
 *
 * Listening itself (`voice.listen`) and the Voice pane (`voice.panel.toggle`) are commands of the
 * workstation, whose microphone and pane they drive.
 */
import {
  LuBan,
  LuCircleHelp,
  LuMessageSquare,
  LuTextCursorInput,
} from "react-icons/lu";
import { workstationActions } from "@/modules/workstation/reducer";
import type { CommandDescriptor } from "@/modules/command/types";
import { voiceActions } from "@/modules/voice/reducer";

/** Voice's commands. */
export const VOICE_COMMANDS: readonly CommandDescriptor[] = [
  {
    id: "voice.mode.command",
    area: "voice",
    icon: LuMessageSquare,
    surface: () => "pane.voice",
    run: () => voiceActions.SET_MODE("command"),
  },
  {
    id: "voice.mode.dictation",
    area: "voice",
    icon: LuTextCursorInput,
    surface: () => "pane.voice",
    run: () => voiceActions.SET_MODE("dictation"),
  },
  {
    id: "voice.help",
    area: "voice",
    icon: LuCircleHelp,
    surface: () => "pane.voice",
    run: (_args, context) =>
      context.closedPanes.includes("voice")
        ? [workstationActions.SHOW_PANE("voice"), voiceActions.SET_HELP(true)]
        : voiceActions.SET_HELP(undefined),
  },
  {
    id: "voice.cancel",
    area: "voice",
    icon: LuBan,
    run: () => voiceActions.CANCEL(),
  },
];
