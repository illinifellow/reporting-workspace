/**
 * `/500`: the page for a failure on the server while a page was rendered. Apologises, offers Reload
 * and the way into the workspace, and shows the reference the failure was logged with.
 */
import { useEffect, useState } from "react";
import { resolveErrorStrings } from "@/modules/error";
import { ErrorScreen, newErrorReference } from "@/modules/error/screen";
import { useStrings } from "@/modules/i18n";
import { logger } from "@/modules/logger";
import { navigateTo } from "@/modules/navigation";
import { HOME_PATH } from "@/modules/routes";

const ServerErrorPage = () => {
  const strings = useStrings(resolveErrorStrings).screen;
  // Made after mount: the page is prerendered, and a reference drawn on the server would differ.
  const [reference, setReference] = useState<string>();
  useEffect(() => {
    const created = newErrorReference();
    logger.error("server error page shown", {
      reference: created,
      path: window.location.pathname,
    });
    setReference(created);
  }, []);
  return (
    <ErrorScreen
      code={"500"}
      heading={strings.serverHeading}
      message={strings.serverMessage}
      actionLabel={strings.reload}
      onAction={() => window.location.reload()}
      secondaryLabel={strings.home}
      onSecondary={() => navigateTo(HOME_PATH)}
      reference={reference}
    />
  );
};

export default ServerErrorPage;
