"use client";
/**
 * @file SearchBox: the text field preset for searching a list: a magnifier in front, a clear button
 * once there is text, and a width that grows with its row up to a reading measure.
 */
import classnames from "classnames";
import type { KeyboardEvent, RefObject } from "react";
import { LuSearch } from "react-icons/lu";
import TextField from "@/components/textfield";
import styles from "@/components/searchbox/index.module.scss";

/** Props of {@link SearchBox}. */
export interface SearchBoxProps {
  /** The query. */
  value: string;
  /** Called with the new query. */
  onChange: (value: string) => void;
  /** Hint inside the empty box; also its accessible name. */
  placeholder: string;
  /** Name of the clear button; none without it. */
  clearLabel?: string;
  /** Keys pressed in the box (a list that moves its cursor from the search). */
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
  /** Ref of the `<input>`. */
  inputRef?: RefObject<HTMLInputElement>;
  /** Focus on mount. */
  autoFocus?: boolean;
  /** Extra class. */
  className?: string;
}

/**
 * @param props - See {@link SearchBoxProps}.
 * @returns The search field.
 */
export const SearchBox = ({
  className,
  placeholder,
  ...fieldProps
}: SearchBoxProps) => (
  <TextField
    {...fieldProps}
    className={classnames(styles.searchbox, className)}
    type={"search"}
    name={"search"}
    Icon={LuSearch}
    placeholder={placeholder}
    ariaLabel={placeholder}
  />
);

export default SearchBox;
