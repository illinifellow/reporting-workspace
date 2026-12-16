/**
 * @file ErrorBoundary — catches an error thrown while its subtree renders and shows a fallback in
 * its place, instead of React unmounting the whole page into a blank document.
 *
 * Impersonal: the fallback and what to do with the error come from the caller. A class component
 * because `getDerivedStateFromError` and `componentDidCatch` have no hook form.
 */
import { Component, type ErrorInfo, type ReactNode } from "react";

/** Props of {@link ErrorBoundary}. */
export interface ErrorBoundaryProps {
  /** The subtree to guard. */
  children: ReactNode;
  /**
   * Shown instead of the subtree once it failed. A function gets `retry`, which renders the subtree
   * again from scratch.
   */
  fallback: ReactNode | ((retry: () => void) => ReactNode);
  /** Called once per caught error, with React's component stack. */
  onError?: (error: Error, componentStack: string) => void;
}

/** Whether the subtree failed. */
interface ErrorBoundaryState {
  failed: boolean;
}

/** Guards a subtree against render errors; see the file header. */
export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  override state: ErrorBoundaryState = { failed: false };

  /** @returns The failed state, so the next render shows the fallback. */
  static getDerivedStateFromError(): ErrorBoundaryState {
    return { failed: true };
  }

  /**
   * @param error - What the subtree threw.
   * @param info - React's description of where.
   */
  override componentDidCatch(error: Error, info: ErrorInfo) {
    this.props.onError?.(error, info.componentStack ?? "");
  }

  /** Renders the subtree again. */
  private retry = () => this.setState({ failed: false });

  override render() {
    const { children, fallback } = this.props;
    if (!this.state.failed) return children;
    return typeof fallback === "function" ? fallback(this.retry) : fallback;
  }
}

export default ErrorBoundary;
