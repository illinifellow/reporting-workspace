/**
 * Typed React-Redux hooks.
 */
import {
  useDispatch,
  useSelector,
  useStore,
  type TypedUseSelectorHook,
} from "react-redux";
import type { AppDispatch, AppStore } from "@/store/configureStore";
import type { RootState } from "@/store/state";

/** `useDispatch` typed for this store. */
export const useAppDispatch: () => AppDispatch = useDispatch;

/** `useSelector` typed for this store. */
export const useAppSelector: TypedUseSelectorHook<RootState> = useSelector;

/** `useStore` typed for this store (for handlers that read the state at call time). */
export const useAppStore: () => AppStore = useStore;
