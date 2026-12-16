/**
 * Registry completeness: every file under `pages/api` is registered with exactly the endpoint it
 * exports and turns Next's body parser off; every registered file exists; the OpenAPI document
 * covers every route. Breaks when an endpoint is added without registering it (it would escape the
 * docs and this check) or a file keeps the default body parser (the guards would never see raw bytes).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { buildOpenApiDocument } from "@/server/openapi/build";
import { ENDPOINTS_BY_FILE, REGISTERED_ROUTES } from "@/server/registry";

const ROOT = process.cwd();

const listFiles = (directory: string): string[] =>
  readdirSync(directory).flatMap((name) => {
    const full = path.join(directory, name);
    return statSync(full).isDirectory()
      ? listFiles(full)
      : [path.relative(ROOT, full)];
  });

describe("API registry", () => {
  const files = listFiles(path.join(ROOT, "pages/api")).sort();

  it("lists exactly the files under pages/api", () => {
    expect(Object.keys(ENDPOINTS_BY_FILE).sort()).toEqual(files);
  });

  it.each(files)(
    "%s exports its registered endpoint with the body parser off",
    async (file) => {
      const module = await import(`@/${file.replace(/\.ts$/, "")}`);
      expect(module.default).toBe(ENDPOINTS_BY_FILE[file]);
      expect(module.config).toEqual({
        api: { bodyParser: false, externalResolver: true },
      });
      expect(readFileSync(path.join(ROOT, file), "utf8")).toContain(
        "bodyParser: false",
      );
    },
  );

  it("documents every route in OpenAPI", () => {
    const document = buildOpenApiDocument(REGISTERED_ROUTES);
    const operations = Object.values(document.paths).flatMap((methods) =>
      Object.values(methods).map(
        (operation) => (operation as { operationId: string }).operationId,
      ),
    );
    expect(operations.sort()).toEqual(
      REGISTERED_ROUTES.map((route) => route.id).sort(),
    );
  });
});
