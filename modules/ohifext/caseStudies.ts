/**
 * The open case's studies, readable from OHIF's React trees.
 *
 * Every viewer instance runs its own React root outside the workspace's store, yet its series
 * panel names the case's studies (role, accession, date). The bridge publishes the studies here
 * whenever the case changes; OHIF-side components subscribe.
 */
import { useSyncExternalStore } from "react";
import type { ViewerStudy } from "@/modules/ohifext/reducer";

let studies: readonly ViewerStudy[] = [];
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const snapshot = () => studies;

/**
 * Replaces the published studies and notifies subscribers.
 *
 * @param next - The open case's studies, target first; empty when no case is open.
 */
export const publishCaseStudies = (next: readonly ViewerStudy[]) => {
  studies = next;
  listeners.forEach((listener) => listener());
};

/**
 * The published studies, re-rendering the caller when they change.
 *
 * @returns The open case's studies, target first; empty before a case is read.
 */
export const useCaseStudies = (): readonly ViewerStudy[] =>
  useSyncExternalStore(subscribe, snapshot, snapshot);
