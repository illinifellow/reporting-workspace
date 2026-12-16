/**
 * @file dock/resizing — whether a seam or the dock is being resized right now. A pane whose
 * content is costly to lay out (an image viewer) reads it to hold its size for the length of the
 * gesture and take the new one once, on release, instead of on every frame of the drag.
 */
import { createContext, useContext } from "react";

/** `true` while a resize gesture runs; provided by the dock around its panes. */
export const DockResizingContext = createContext(false);

/** @returns Whether a resize gesture of the enclosing dock is running. */
export const useDockResizing = () => useContext(DockResizingContext);
