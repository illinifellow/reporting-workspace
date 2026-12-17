/**
 * A floating note pinned under a point on screen (usually the pointer): the menu's floating surface
 * (plate, hairline, lift, radius) with free content, portalled into `body`. It opens while `point`
 * is set and leaves on the shared popover motion; while leaving it keeps the last point and
 * content. It flips above the point and shifts sideways so it never leaves the viewport, and lets
 * the pointer through, so it never takes the hover from what is under it. It takes the theme of the
 * element under its point, so a note opened inside a pane shown in the other theme wears that
 * pane's theme.
 */
import classnames from "classnames";
import {
  autoUpdate,
  flip,
  FloatingPortal,
  offset,
  shift,
  useFloating,
  useMergeRefs,
} from "@floating-ui/react";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { usePresence } from "@/components/presence";
import { themeScopeOf } from "@/components/themescope";
import styles from "@/components/popover/index.module.scss";

/** Gap between the point and the note, px. */
const POINT_GAP = 12;
/** Least distance from the viewport edges, px. */
const VIEWPORT_MARGIN = 8;

/** A point in viewport coordinates. */
export interface PopoverPoint {
  x: number;
  y: number;
}

/** Props of {@link Popover}. */
export interface PopoverProps {
  /** Where the note hangs from, or `null` to close it. */
  point: PopoverPoint | null;
  /** Content of the note. */
  children: ReactNode;
  /** Extra class of the note. */
  className?: string;
  /** Id of the note (for `aria-describedby` on what it explains), or omitted. */
  id?: string;
}

/**
 * @param props - {@link PopoverProps}.
 * @returns The note while open or leaving, else nothing.
 */
export const Popover = ({ point, children, className, id }: PopoverProps) => {
  const open = point !== null;
  const last = useRef<{
    point: PopoverPoint;
    children: ReactNode;
    theme: string | undefined;
  } | null>(null);
  if (point)
    last.current = {
      point,
      children,
      theme:
        last.current?.point === point
          ? last.current.theme
          : themeScopeOf(document.elementFromPoint?.(point.x, point.y)),
    };
  const { refs, floatingStyles } = useFloating({
    open,
    placement: "bottom-start",
    // jsdom lays out nothing, so the auto-update loop only adds noise under test.
    ...(process.env.NODE_ENV === "test"
      ? {}
      : { whileElementsMounted: autoUpdate }),
    middleware: [
      offset(POINT_GAP),
      flip({ padding: VIEWPORT_MARGIN }),
      shift({ padding: VIEWPORT_MARGIN }),
    ],
  });
  const shownPoint = last.current?.point;
  useLayoutEffect(() => {
    if (!shownPoint) return;
    const { x, y } = shownPoint;
    refs.setPositionReference({
      getBoundingClientRect: () => ({
        x,
        y,
        top: y,
        left: x,
        right: x,
        bottom: y,
        width: 0,
        height: 0,
      }),
    });
  }, [refs, shownPoint]);
  const presence = usePresence<HTMLDivElement>(open);
  const noteRef = useMergeRefs([refs.setFloating, presence.ref]);
  if (!presence.mounted || !last.current) return null;
  return (
    <FloatingPortal>
      <div
        ref={noteRef}
        id={id}
        role={"tooltip"}
        data-theme={last.current.theme}
        className={classnames(styles.popover, className)}
        style={floatingStyles}
        {...presence.exitProps}
      >
        {last.current.children}
      </div>
    </FloatingPortal>
  );
};

export default Popover;
