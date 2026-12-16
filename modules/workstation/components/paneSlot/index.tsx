/**
 * The calm body of a pane whose module arrives in a later step: its glyph, what it will hold,
 * and nothing pretending to be content.
 */
import { EmptyState } from "@/components/emptyState";
import { useStrings } from "@/modules/i18n";
import { PANE_ICONS } from "@/modules/workstation/commands";
import type { PaneId } from "@/modules/workstation/panes";
import { resolveWorkstationStrings } from "@/modules/workstation/strings";

/**
 * @param props.pane - The pane.
 * @returns The empty state.
 */
export const PanePlaceholder = ({ pane }: { pane: PaneId }) => {
  const strings = useStrings(resolveWorkstationStrings);
  return (
    <EmptyState
      icon={PANE_ICONS[pane]}
      title={strings.placeholders[pane].title}
      body={strings.placeholders[pane].body}
    />
  );
};

export default PanePlaceholder;
