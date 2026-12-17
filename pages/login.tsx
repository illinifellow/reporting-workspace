/**
 * The sign-in page. The server reads the default user from the database and passes only what the
 * card shows (name and portrait as last drawn), so the card says whose workspace opens before
 * anything is typed; with no default user the card shows no person.
 */
import type { GetServerSideProps } from "next";
import { Login, type LoginUser } from "@/modules/login";

/** Props of the sign-in page. */
interface LoginPageProps {
  /** The person who signs in, `null` while no user is marked default. */
  user: LoginUser | null;
}

const LoginPage = ({ user }: LoginPageProps) => (
  <Login user={user ?? undefined} />
);

/**
 * Reads the default user's card from the database.
 *
 * @returns The page props.
 */
export const getServerSideProps: GetServerSideProps<
  LoginPageProps
> = async () => {
  const { getDatabase } = await import("@/server/db");
  const { readDefaultPerson } = await import("@/server/auth/session");
  const { signInPersonOf } = await import("@/modules/user/mark");
  const person = await readDefaultPerson(await getDatabase());
  return { props: { user: person ? signInPersonOf(person) : null } };
};

export default LoginPage;
