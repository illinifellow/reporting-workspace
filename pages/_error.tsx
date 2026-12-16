/**
 * The framework's last-resort error page, for a failure outside everything the application catches
 * (a throw while a page renders on the server, a data fetch that threw). It logs the failure and
 * renders the framework's own error component on purpose: this page may be shown because the
 * application's providers failed, and a fallback that needs the store, the locale or the theme to
 * paint is no fallback. Render crashes inside the page are caught earlier by `PageBoundary`.
 */
import type { NextPageContext } from "next";
import NextErrorComponent, { type ErrorProps } from "next/error";
import { logger } from "@/modules/logger";

/**
 * @param props.statusCode - The status the framework resolved.
 * @returns The framework's error page.
 */
const ErrorPage = ({ statusCode }: ErrorProps) => (
  <NextErrorComponent statusCode={statusCode} />
);

/**
 * Logs the failure, then lets the framework resolve the status code.
 *
 * @param context - The page context carrying the error and the response.
 * @returns The props of the framework's error component.
 */
ErrorPage.getInitialProps = async (
  context: NextPageContext,
): Promise<ErrorProps> => {
  const props = await NextErrorComponent.getInitialProps(context);
  if (context.err)
    logger.error(
      "page failed outside the application",
      { statusCode: props.statusCode, path: context.asPath ?? null },
      context.err,
    );
  return props;
};

export default ErrorPage;
