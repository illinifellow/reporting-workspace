/**
 * @file The error screens: one plate with a heading, a sentence and one action, in two modes.
 *
 * - PAGE (default): fills the window on the ground, sets the document title and, when asked to,
 *   counts down `redirectSeconds` from `modules/error/config.yaml` and opens the workspace.
 * - EMBEDDED: fills one pane and touches nothing outside it (no title, no navigation), so a pane
 *   that failed never takes the rest of the workspace with it.
 *
 * {@link PageBoundary} and {@link PaneBoundary} put a screen in place of a subtree that crashed while
 * rendering, and log the crash.
 */
import classNames from "classnames";
import Head from "next/head";
import { useEffect, useState, type ReactNode } from "react";
import Button from "@/components/button";
import { ErrorBoundary } from "@/components/errorBoundary";
import { APP_CONFIG } from "@/config";
import { ERROR_CONFIG } from "@/modules/error/config";
import { resolveErrorStrings } from "@/modules/error";
import { formatUiString, useStrings } from "@/modules/i18n";
import { logger } from "@/modules/logger";
import { navigateTo } from "@/modules/navigation";
import { HOME_PATH } from "@/modules/routes";
import styles from "@/modules/error/screen.module.scss";

/** Props of {@link ErrorScreen}. */
export interface ErrorScreenProps {
  /** The heading, also the document title in page mode. */
  heading: string;
  /** One sentence under the heading. */
  message: string;
  /** The primary action's label. */
  actionLabel: string;
  /** What the primary action does. */
  onAction: () => void;
  /** The secondary action's label; without it only the primary action shows. */
  secondaryLabel?: string;
  /** What the secondary action does. */
  onSecondary?: () => void;
  /** The status the page stands for (`404`, `500`), drawn large and faint behind the heading in
   * page mode. */
  code?: string;
  /** A short reference support can find the failure by in the log, shown small; none when absent. */
  reference?: string;
  /** Fill one pane instead of the window; no title, no wordmark, no countdown. */
  embedded?: boolean;
  /** In page mode, open the workspace by itself after the configured seconds. */
  redirect?: boolean;
}

/**
 * @param props - See {@link ErrorScreenProps}.
 * @returns The screen.
 */
export const ErrorScreen = ({
  heading,
  message,
  actionLabel,
  onAction,
  secondaryLabel,
  onSecondary,
  code,
  reference,
  embedded = false,
  redirect = false,
}: ErrorScreenProps) => {
  const strings = useStrings(resolveErrorStrings).screen;
  const counting = redirect && !embedded;
  const [seconds, setSeconds] = useState(ERROR_CONFIG.redirectSeconds);
  useEffect(() => {
    if (!counting) return undefined;
    if (seconds <= 0) {
      navigateTo(HOME_PATH);
      return undefined;
    }
    const timer = window.setTimeout(() => setSeconds(seconds - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [counting, seconds]);
  return (
    <main className={classNames(styles.error, embedded && styles._embedded)}>
      {embedded ? null : (
        <Head>
          <title>{`${heading} · ${APP_CONFIG.productName}`}</title>
        </Head>
      )}
      <section className={styles.card} role={"alert"}>
        {embedded ? null : (
          <p className={styles.wordmark} aria-hidden={"true"}>
            {APP_CONFIG.productName}
          </p>
        )}
        {code && !embedded ? (
          <p className={styles.code} aria-hidden={"true"}>
            {code}
          </p>
        ) : null}
        <h1 className={styles.heading}>{heading}</h1>
        <p className={styles.message}>{message}</p>
        {counting ? (
          <p className={styles.countdown}>
            {formatUiString(strings.redirect, { seconds })}
          </p>
        ) : null}
        <div className={styles.actions}>
          <Button variant={"primary"} onClick={onAction}>
            {actionLabel}
          </Button>
          {secondaryLabel && onSecondary ? (
            <Button variant={"secondary"} onClick={onSecondary}>
              {secondaryLabel}
            </Button>
          ) : null}
        </div>
        {reference ? (
          <p className={styles.reference}>
            {formatUiString(strings.reference, { reference })}
          </p>
        ) : null}
      </section>
    </main>
  );
};

/** @returns A short reference for one failure, to show the reader and log beside it. */
export const newErrorReference = (): string =>
  Math.random().toString(36).slice(2, 10).toUpperCase();

/** Reloads the page. */
const reloadPage = () => window.location.reload();

/**
 * Guards the whole page: a render crash shows the page screen with Reload instead of a blank window.
 *
 * @param props.children - The page.
 * @returns The guarded page.
 */
export const PageBoundary = ({ children }: { children: ReactNode }) => {
  const strings = useStrings(resolveErrorStrings).screen;
  // One reference per mounted page: the crash is logged with it and the screen shows it.
  const [reference] = useState(newErrorReference);
  return (
    <ErrorBoundary
      onError={(error, componentStack) =>
        logger.error(
          "page crashed while rendering",
          { componentStack, reference },
          error,
        )
      }
      fallback={
        <ErrorScreen
          code={"500"}
          heading={strings.crashHeading}
          message={strings.crashMessage}
          actionLabel={strings.reload}
          onAction={reloadPage}
          secondaryLabel={strings.home}
          onSecondary={() => navigateTo(HOME_PATH)}
          reference={reference}
        />
      }
    >
      {children}
    </ErrorBoundary>
  );
};

/**
 * Guards one pane: a render crash shows the pane screen with Try again; the other panes keep working.
 *
 * @param props.pane - The pane's id, for the log.
 * @param props.children - The pane's body.
 * @returns The guarded body.
 */
export const PaneBoundary = ({
  pane,
  children,
}: {
  pane: string;
  children: ReactNode;
}) => {
  const strings = useStrings(resolveErrorStrings).screen;
  return (
    <ErrorBoundary
      onError={(error, componentStack) =>
        logger.error(
          "pane crashed while rendering",
          { pane, componentStack },
          error,
        )
      }
      fallback={(retry) => (
        <ErrorScreen
          embedded
          heading={strings.paneHeading}
          message={strings.paneMessage}
          actionLabel={strings.retry}
          onAction={retry}
        />
      )}
    >
      {children}
    </ErrorBoundary>
  );
};
