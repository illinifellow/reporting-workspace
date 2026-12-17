/**
 * The plate's "?": a small bare glyph at the end of the composer's hint line that runs
 * `voice.help` (the list of what voice understands, in the Voice pane).
 */
import { CommandButton } from "@/modules/command/commandButton";
import styles from "@/modules/voice/components/helpbutton/index.module.scss";
import { selectVoiceHelpOpen } from "@/modules/voice/selectors";
import { useAppSelector } from "@/store/hooks";

/** @returns The "?" of the voice plate, lit while the list shows. */
export const HelpButton = () => (
  <CommandButton
    id={"voice.help"}
    size={"small"}
    active={useAppSelector(selectVoiceHelpOpen)}
    className={styles.help}
  />
);

export default HelpButton;
