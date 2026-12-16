/**
 * `/404`: the page for an address the workspace does not have. Says so on the error plate and opens
 * the workspace by itself after the configured seconds.
 */
import { resolveErrorStrings } from "@/modules/error";
import { ErrorScreen } from "@/modules/error/screen";
import { useStrings } from "@/modules/i18n";
import { navigateTo } from "@/modules/navigation";
import { HOME_PATH } from "@/modules/routes";

const NotFoundPage = () => {
  const strings = useStrings(resolveErrorStrings).screen;
  return (
    <ErrorScreen
      redirect
      heading={strings.notFoundHeading}
      message={strings.notFoundMessage}
      actionLabel={strings.home}
      onAction={() => navigateTo(HOME_PATH)}
    />
  );
};

export default NotFoundPage;
