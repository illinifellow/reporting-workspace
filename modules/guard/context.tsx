"use client";
/**
 * @file modules/guard/context — the guard for React. {@link GuardProvider}, mounted once at the app
 * root, makes the `Guard` for the signed-in user's role; {@link useGuard} hands it to a component.
 * Not kept in redux: sagas and selectors take the same guard from `selectGuard`.
 */
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { createGuard, type Guard } from "@/modules/guard";
import { selectRole } from "@/modules/user/selectors";
import { useAppSelector } from "@/store/hooks";

/** Outside a provider the role is unknown: every role rule fails, case-state rules still answer. */
const GuardContext = createContext<Guard>(createGuard(null));

/**
 * Makes the guard for the signed-in user's role and hands it to the tree.
 *
 * @param props.children - The application.
 * @returns The provider.
 */
export const GuardProvider = ({ children }: { children: ReactNode }) => {
  const role = useAppSelector(selectRole);
  const guard = useMemo(() => createGuard(role), [role]);
  return (
    <GuardContext.Provider value={guard}>{children}</GuardContext.Provider>
  );
};

/**
 * @returns The signed-in user's guard: `guard(name, state?)` answers one rule of
 *   `modules/guard/config.yaml`; a rule that reads the role fails while it is unknown.
 */
export const useGuard = (): Guard => useContext(GuardContext);
