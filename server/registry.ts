/**
 * Registry of every API endpoint: the file under `pages/api` that serves it and its routes.
 *
 * The OpenAPI document is built from this list, and `server/test/registry.test.ts` fails when a file
 * under `pages/api` is missing here, when a listed file does not exist, or when a file exports an
 * endpoint other than the one listed. Adding an endpoint = a route module, a `pages/api` file
 * re-exporting its endpoint, and one line here.
 */
import { sessionEndpoint } from "@/server/auth/routes";
import {
  caseEndpoint,
  casesEndpoint,
  reopenEndpoint,
  signEndpoint,
  versionEndpoint,
  versionsEndpoint,
} from "@/server/cases/routes";
import { dicomwebEndpoint } from "@/server/dicomweb/routes";
import { healthEndpoint } from "@/server/health/routes";
import type { AnyRouteDefinition, Endpoint } from "@/server/http/route";
import { keyImageEndpoint } from "@/server/keyimages/routes";
import { levelMapsEndpoint } from "@/server/levelmaps/routes";
import { meEndpoint } from "@/server/me/routes";
import {
  docsAssetEndpoint,
  docsPageEndpoint,
  openApiEndpoint,
} from "@/server/openapi/routes";

/** Every endpoint by its file, relative to the repository root. */
export const ENDPOINTS_BY_FILE: Readonly<Record<string, Endpoint>> = {
  "pages/api/session.ts": sessionEndpoint,
  "pages/api/health.ts": healthEndpoint,
  "pages/api/me.ts": meEndpoint,
  "pages/api/cases/index.ts": casesEndpoint,
  "pages/api/cases/[id]/index.ts": caseEndpoint,
  "pages/api/cases/[id]/report/versions/index.ts": versionsEndpoint,
  "pages/api/cases/[id]/report/versions/[seq].ts": versionEndpoint,
  "pages/api/cases/[id]/report/sign.ts": signEndpoint,
  "pages/api/cases/[id]/report/reopen.ts": reopenEndpoint,
  "pages/api/cases/[id]/level-maps.ts": levelMapsEndpoint,
  "pages/api/key-images/[id].ts": keyImageEndpoint,
  "pages/api/dicom-web/[...path].ts": dicomwebEndpoint,
  "pages/api/openapi.json.ts": openApiEndpoint,
  "pages/api/docs/index.ts": docsPageEndpoint,
  "pages/api/docs/[asset].ts": docsAssetEndpoint,
};

/** Every registered route. */
export const REGISTERED_ROUTES: readonly AnyRouteDefinition[] = Object.values(
  ENDPOINTS_BY_FILE,
).flatMap((endpoint) => endpoint.routes);
