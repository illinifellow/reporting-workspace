/**
 * The native menu's command list: the command registry projected into the flat descriptors the
 * desktop shell draws (`electron/menu.js`). Pure, so the menu and the command palette are two
 * renderings of one list.
 */
import type {
  CommandContext,
  CommandDescriptor,
} from "@/modules/command/types";
import { commandBlockOf } from "@/modules/command/selectors";
import { DESKTOP_CONFIG, type DesktopMenu } from "@/modules/desktop/config";
import type { Binding } from "@/modules/shortcuts/keymap";

/** One item of the native menu, as the shell receives it. */
export interface MenuCommandDescriptor {
  id: string;
  label: string;
  menu: DesktopMenu;
  /** Section inside the menu (the area's place in the config); a separator runs between sections. */
  section: number;
  /** Place inside the section (the palette order). */
  order: number;
  /** Electron accelerator of the command's direct chord, when it has one. */
  accelerator?: string;
  isEnabled: boolean;
}

/** Where each area is filed: menu and section. */
const PLACE_OF_AREA = new Map(
  Object.entries(DESKTOP_CONFIG.menus).flatMap(([menu, areas]) =>
    areas.map((area, section) => [
      area,
      { menu: menu as DesktopMenu, section },
    ]),
  ),
);

/** Chord key names that differ from Electron's accelerator key names. */
const ACCELERATOR_KEYS: Record<string, string> = {
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  Escape: "Esc",
  Enter: "Return",
  Backquote: "`",
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Comma: ",",
  Period: ".",
  Slash: "/",
};

/**
 * The Electron accelerator of a chord (`Mod+Shift+KeyK` → `CmdOrCtrl+Shift+K`).
 *
 * @param chord - A chord in the shortcuts module's notation.
 * @returns The accelerator.
 */
export const acceleratorOf = (chord: string): string =>
  chord
    .split("+")
    .map((part) => {
      if (part === "Mod") return "CmdOrCtrl";
      if (part === "Ctrl") return "Control";
      if (/^Key[A-Z]$/.test(part)) return part.slice(3);
      if (/^Digit\d$/.test(part)) return part.slice(5);
      return ACCELERATOR_KEYS[part] ?? part;
    })
    .join("+");

/**
 * Projects the commands into menu descriptors: only commands listed in the palette whose area the
 * config files under a menu, and that run without arguments; enabled when available now, with the
 * accelerator of their direct chord (a leader sequence has no accelerator).
 *
 * @param commands - The registry, in palette order.
 * @param context - The command context now.
 * @param keymap - Effective bindings.
 * @param titles - Command titles by id.
 * @returns The descriptors, in palette order.
 */
export const buildMenuDescriptors = (
  commands: readonly CommandDescriptor[],
  context: CommandContext,
  keymap: readonly Binding[],
  titles: Readonly<Record<string, string>>,
): MenuCommandDescriptor[] => {
  const chords = new Map(
    keymap.map((binding) => [binding.command, binding.chord]),
  );
  return commands.flatMap((command, order) => {
    const place = PLACE_OF_AREA.get(command.area);
    const runsBare = !command.args || command.args.safeParse(undefined).success;
    if (!place || command.palette === false || !runsBare) return [];
    const chord = chords.get(command.id);
    return [
      {
        id: command.id,
        label: titles[command.id] ?? command.id,
        ...place,
        order,
        ...(chord ? { accelerator: acceleratorOf(chord) } : {}),
        isEnabled: commandBlockOf(command, context) === null,
      },
    ];
  });
};
