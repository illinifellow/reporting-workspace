/**
 * A filled UI string with its values set in the mono face: the template's words stay in the text
 * face, the numbers, dates and times that fill it are set apart (`.mono`), so a row of mixed text
 * reads as words to read and values to scan.
 */
import { Fragment } from "react";
import { formatUiParts } from "@/modules/i18n/strings";

/** Props of {@link ValueText}. */
export interface ValueTextProps {
  /** Text with `{placeholder}` marks. */
  template: string;
  /** Values by placeholder name. */
  values: Record<string, string | number>;
}

/**
 * @param props - {@link ValueTextProps}.
 * @returns The runs: words as text, values in a `.mono` span.
 */
export const ValueText = ({ template, values }: ValueTextProps) => (
  <>
    {formatUiParts(template, values).map((part, index) =>
      part.value ? (
        <span key={index} className={"mono"}>
          {part.text}
        </span>
      ) : (
        <Fragment key={index}>{part.text}</Fragment>
      ),
    )}
  </>
);
