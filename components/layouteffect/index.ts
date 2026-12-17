/**
 * @file The layout effect that is safe on the server.
 *
 * `useLayoutEffect` runs before paint in the browser, so a measurement or a mount decision lands
 * without a flash, but under the server render (Pages Router) it does nothing and React warns on
 * every render. {@link useIsomorphicLayoutEffect} is `useLayoutEffect` in the browser and
 * `useEffect` on the server, where neither runs.
 */
import { useEffect, useLayoutEffect } from "react";

/** `useLayoutEffect` in the browser, `useEffect` on the server. */
export const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;
