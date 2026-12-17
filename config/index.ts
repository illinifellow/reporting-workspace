/**
 * Global configuration loader: `config/app.yaml` parsed and validated once.
 *
 * Product-wide values only (product name, locale list); a module keeps its own values in its own
 * `config.yaml` beside its code. A file that does not match the schema throws at import, naming the
 * field, so a broken config never runs half-applied.
 */
import { z } from "zod";
import rawAppConfig from "@/config/app.yaml";

/** Shape of `config/app.yaml`. */
const APP_CONFIG_SCHEMA = z
  .object({
    productName: z.string().min(1),
    locales: z.array(z.string().regex(/^[a-z]{2}$/)).min(1),
    pluralForms: z.record(
      z.string(),
      z.array(z.enum(["zero", "one", "two", "few", "many", "other"])).min(1),
    ),
  })
  .strict()
  .refine(
    (config) => config.locales.every((locale) => config.pluralForms[locale]),
    {
      message: "pluralForms needs an entry for every locale",
      path: ["pluralForms"],
    },
  );

/** The validated global configuration. */
export type AppConfig = z.infer<typeof APP_CONFIG_SCHEMA>;

/**
 * Validates a parsed config value against a schema.
 *
 * @param schema - The zod schema of the file.
 * @param value - The parsed YAML.
 * @param fileName - File name used in the error message.
 * @returns The typed value.
 * @throws Error naming the file and every failing field when the value does not match.
 */
export const parseConfig = <TSchema extends z.ZodType>(
  schema: TSchema,
  value: unknown,
  fileName: string,
): z.infer<TSchema> => {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const fields = result.error.issues
    .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
    .join("; ");
  throw new Error(`Invalid config ${fileName}: ${fields}`);
};

/** The global configuration of the application. */
export const APP_CONFIG: AppConfig = parseConfig(
  APP_CONFIG_SCHEMA,
  rawAppConfig,
  "config/app.yaml",
);
