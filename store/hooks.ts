/**
 * Typed React-Redux hooks.
 */
import {
  useDispatch,
  useSelector,
  type TypedUseSelectorHook,
} from "react-redux";
import type { AppDispatch } from "@/store/configureStore";
import type { RootState } from "@/store/state";

/** `useDispatch` typed for this store. */
export const useAppDispatch: () => AppDispatch = useDispatch;

/** `useSelector` typed for this store. */
export const useAppSelector: TypedUseSelectorHook<RootState> = useSelector;
