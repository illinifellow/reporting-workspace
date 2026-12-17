/**
 * The seeded organization: created on boot when none exists, its logo key and URL set, and every
 * user without an organization put into it. The logo file itself is put into object storage once,
 * by hand, under that key; nothing here reads or uploads it. The only writer of `organizations`
 * and `users.organization_id`; no route changes either.
 */
import { asc, eq, isNull } from "drizzle-orm";
import { SERVER_CONFIG } from "@/server/config";
import type { Database } from "@/server/db";
import { organizations, users } from "@/server/db/schema";

/** Storage folder of organization logos. */
export const ORGANIZATION_LOGO_PREFIX = "organization-logos";

/**
 * Public URL of an organization's logo.
 *
 * @param organizationId - The organization.
 * @returns `/api/organizations/<id>/logo`.
 */
export const organizationLogoUrl = (organizationId: string) =>
  `/api/organizations/${organizationId}/logo`;

/**
 * Storage key of an organization's logo.
 *
 * @param organizationId - The organization.
 * @returns `organization-logos/<id>.png`.
 */
export const organizationLogoKey = (organizationId: string) =>
  `${ORGANIZATION_LOGO_PREFIX}/${organizationId}.png`;

/**
 * Makes sure the seeded organization exists with its logo key and URL, and that every user belongs
 * to an organization. Touches no storage. Idempotent: a second run changes nothing.
 *
 * @param database - Database.
 * @returns The seeded organization's id (the oldest organization when several exist).
 */
export const ensureDefaultOrganization = async (
  database: Database,
): Promise<string> => {
  const [existing] = await database
    .select({ id: organizations.id })
    .from(organizations)
    .orderBy(asc(organizations.createdAt))
    .limit(1);
  const organizationId = existing?.id ?? (await insertOrganization(database));
  await database
    .update(users)
    .set({ organizationId })
    .where(isNull(users.organizationId));
  return organizationId;
};

/**
 * Inserts the configured organization with its logo key and URL.
 *
 * @param database - Database.
 * @returns The new row's id.
 */
const insertOrganization = async (database: Database) => {
  const { name, address, email } = SERVER_CONFIG.organization;
  const [row] = await database
    .insert(organizations)
    .values({ name, address, email })
    .returning({ id: organizations.id });
  await database
    .update(organizations)
    .set({
      logoKey: organizationLogoKey(row.id),
      logoUrl: organizationLogoUrl(row.id),
    })
    .where(eq(organizations.id, row.id));
  return row.id;
};
