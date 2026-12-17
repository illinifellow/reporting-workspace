/**
 * The dashed leader between a label and its value, as a form draws between a question and its
 * answer. Placed between them in a row whose items align on their baseline, it stretches over the
 * free space, sits on the label's baseline, gives way first when the row is short and disappears
 * once shorter than `1rem`. Denser while the row is hovered (`.leaderRow:hover`). Decorative only.
 */
import classnames from "classnames";
import styles from "@/components/leader/index.module.scss";

/** Props of {@link Leader}. */
export interface LeaderProps {
  className?: string;
}

/**
 * @param props - {@link LeaderProps}.
 * @returns The leader, hidden from assistive technology.
 */
export const Leader = ({ className }: LeaderProps) => (
  <span className={classnames(styles.leader, className)} aria-hidden={"true"} />
);

export default Leader;
