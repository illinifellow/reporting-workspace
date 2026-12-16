/**
 * A select: the platform's own list of options, dressed in the workstation's control look.
 *
 * Impersonal: options and the accessible name come from the caller. A disabled select stays in
 * place, dimmed, and its `title` says why.
 */
import classnames from "classnames";
import { LuChevronDown } from "react-icons/lu";
import styles from "@/components/select/index.module.scss";

/** One option. */
export interface SelectOption {
  value: string;
  label: string;
}

/** Props of {@link Select}. */
export interface SelectProps {
  value: string;
  options: readonly SelectOption[];
  onChange: (value: string) => void;
  /** Accessible name. */
  label: string;
  disabled?: boolean;
  /** Why it is disabled, or a hint. */
  title?: string;
  describedById?: string;
  className?: string;
}

/**
 * @param props - {@link SelectProps}.
 * @returns The select.
 */
export const Select = ({
  value,
  options,
  onChange,
  label,
  disabled = false,
  title,
  describedById,
  className,
}: SelectProps) => (
  <span className={classnames(styles.select, className)} title={title}>
    <select
      className={styles.native}
      value={value}
      aria-label={label}
      aria-describedby={describedById}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
    <LuChevronDown className={styles.caret} aria-hidden={"true"} />
  </span>
);

export default Select;
