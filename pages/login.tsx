/**
 * The sign-in page. The server passes the one user's name and portrait seed from its config, so
 * the card shows whose workspace opens before anything is typed.
 */
import type { GetServerSideProps } from "next";
import { Login, type LoginUser } from "@/modules/login";

/** Props of the sign-in page. */
interface LoginPageProps {
  /** The person who signs in. */
  user: LoginUser;
}

const LoginPage = ({ user }: LoginPageProps) => <Login user={user} />;

/**
 * Reads the one user's display name and portrait seed from the server config.
 *
 * @returns The page props.
 */
export const getServerSideProps: GetServerSideProps<
  LoginPageProps
> = async () => {
  const { SERVER_CONFIG } = await import("@/server/config");
  const { displayName, avatarSeed } = SERVER_CONFIG.defaultUser;
  return { props: { user: { displayName, avatarSeed } } };
};

export default LoginPage;
