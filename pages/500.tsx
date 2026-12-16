/**
 * `/500`: the page for a failure on the server while a page was rendered. Apologises on the error
 * plate and opens the workspace by itself after the configured seconds.
 */
import { resolveErrorStrings } from "@/modules/error";
import { ErrorScreen } from "@/modules/error/screen";
import { useStrings } from "@/modules/i18n";
import { navigateTo } from "@/modules/navigation";
import { HOME_PATH } from "@/modules/routes";

const ServerErrorPage = () => {
  const strings = useStrings(resolveErrorStrings).screen;
  return (
    <ErrorScreen
      redirect
      heading={strings.serverHeading}
      message={strings.serverMessage}
      actionLabel={strings.home}
      onAction={() => navigateTo(HOME_PATH)}
    />
  );
};

export default ServerErrorPage;
