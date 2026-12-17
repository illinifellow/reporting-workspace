"use client";
/**
 * @file Search: the text-search field a list filters by.
 *
 * A single-line {@link Input} with a leading magnifier and the shared inline clear (×) button. Its
 * own component so every list header draws the same field: the same placeholder handling, the same
 * clear behaviour, the same height. It owns no copy and no state (value, handler, placeholder and
 * the clear button's name come from the composing list's `strings.yaml`) and no height: the row it
 * joins supplies that through `className`.
 */
import classnames from "classnames";
import { GoSearch } from "react-icons/go";
import Input from "@/components/input";
import styles from "@/components/search/index.module.scss";

/** Props of {@link Search}. */
interface SearchProps {
  /** Current text, owned by the composing list. */
  value: string;
  /** Called with the new text on every keystroke and on a clear; the field shows only what is stored. */
  onChange: (value: string) => void;
  /** Placeholder from the consumer; `""` draws an empty one, how a consumer opts out of hint text. */
  placeholder: string;
  /** Accessible name of the clear (×) button; absent leaves it unnamed. */
  clearInputAriaLabel?: string;
  /** Class merged on the root: the row's control height and how the field shares the row's width. */
  className?: string;
}

/**
 * Renders the list's search field.
 *
 * @param props - {@link SearchProps}.
 * @returns The search {@link Input}; a host wanting no search does not render it.
 */
const Search = ({
  value,
  onChange,
  placeholder,
  clearInputAriaLabel,
  className,
}: SearchProps) => (
  <Input
    className={classnames(styles.search, className)}
    name={"search"}
    Icon={GoSearch}
    value={value}
    onChange={(event) => onChange(event.target.value)}
    placeholder={placeholder}
    clearInputAriaLabel={clearInputAriaLabel}
  />
);

export default Search;
