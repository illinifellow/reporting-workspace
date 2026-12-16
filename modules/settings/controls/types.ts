/**
 * The contract between the settings rows and the named controls they draw.
 */

/** Props every named control receives from its row. */
export interface SettingsControlProps {
  /** Id of the row's description, for `aria-describedby`; absent for a block. */
  describedById?: string;
  /** The row's label, for the control's accessible name; empty for a block. */
  label: string;
  /** The row's `argument` from the config (which local data a reset clears); absent: none. */
  argument?: string;
  /** Why the section is inert (its `disabled` text); absent: the control works. */
  disabledReason?: string;
}
