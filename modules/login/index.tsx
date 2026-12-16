/**
 * The sign-in screen: the one person's portrait and name, then one password field.
 *
 * The password decides the role (radiologist, tester, admin) on the server. While the request runs
 * the button shows a spinner and the field is read-only. A refused password, a pause after repeated
 * failures (with the seconds counted down from `Retry-After`) and server problems are said in a
 * sentence under the field; on success the browser opens the workspace.
 */
import { useEffect, useState, type FormEvent } from "react";
import { Userpic } from "@/components/userpic";
import { Likeness } from "@/components/userpic/likeness";
import { Spinner } from "@/components/spinner";
import {
  describeErrorCode,
  ERROR_CODES,
  resolveErrorStrings,
} from "@/modules/error";
import { apiRequest, ApiRequestError } from "@/modules/http";
import { navigateTo } from "@/modules/navigation";
import {
  defineStrings,
  formatUiString,
  LanguageSwitch,
  useStrings,
} from "@/modules/i18n";
import rawStrings from "@/modules/login/strings.yaml";
import { initialsOf } from "@/modules/user/avatar";
import styles from "@/modules/login/index.module.scss";

/** Strings of the sign-in screen. */
interface LoginStrings {
  title: string;
  passwordLabel: string;
  passwordPlaceholder: string;
  submit: string;
  pending: string;
  rateLimited: string;
  languageLabel: string;
}

const resolveLoginStrings = defineStrings<LoginStrings>(
  rawStrings,
  "modules/login/strings.yaml",
);

/** Where the browser goes after signing in. */
const HOME_PATH = "/";

/**
 * @param props.onSignedIn - Called after a successful sign-in (navigates by default).
 * @returns The screen.
 */
/** The one person who signs in here, shown above the password so the screen says whose it is. */
export interface LoginUser {
  /** The name shown under the portrait. */
  displayName: string;
  /** The seed the portrait is drawn from. */
  avatarSeed: string;
}

export const Login = ({
  onSignedIn = () => navigateTo(HOME_PATH),
  user,
}: {
  onSignedIn?: () => void;
  /** The person signing in; without it the card shows the password alone. */
  user?: LoginUser;
}) => {
  const strings = useStrings(resolveLoginStrings);
  const errorStrings = useStrings(resolveErrorStrings);
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [waitSeconds, setWaitSeconds] = useState(0);
  useEffect(() => {
    if (waitSeconds <= 0) return undefined;
    const timer = window.setTimeout(
      () => setWaitSeconds((seconds) => seconds - 1),
      1000,
    );
    return () => window.clearTimeout(timer);
  }, [waitSeconds]);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (pending || waitSeconds > 0 || !password) return;
    setPending(true);
    setErrorCode(null);
    try {
      await apiRequest("/api/session", { method: "POST", body: { password } });
      onSignedIn();
    } catch (error) {
      const failure = error instanceof ApiRequestError ? error : null;
      setErrorCode(failure?.code ?? null);
      setWaitSeconds(failure?.retryAfterSeconds ?? 0);
      setPassword("");
      setPending(false);
    }
  };
  const message =
    waitSeconds > 0 && errorCode === ERROR_CODES.RATE_LIMITED
      ? formatUiString(strings.rateLimited, { seconds: waitSeconds })
      : errorCode !== null || waitSeconds > 0
        ? describeErrorCode(errorStrings, errorCode)
        : null;
  const blocked = pending || waitSeconds > 0;
  return (
    <main className={styles.login}>
      <form className={styles.card} onSubmit={submit} aria-busy={pending}>
        <h1 className={styles.title}>{strings.title}</h1>
        {user ? (
          <div className={styles.person}>
            <Userpic
              className={styles.avatar}
              letters={initialsOf(user.displayName)}
              seed={user.avatarSeed}
              likeness={Likeness}
              showLikeness
            />
            <span className={styles.name}>{user.displayName}</span>
          </div>
        ) : null}
        <label className={styles.label} htmlFor={"password"}>
          {strings.passwordLabel}
        </label>
        <input
          id={"password"}
          className={styles.field}
          type={"password"}
          autoComplete={"current-password"}
          autoFocus
          placeholder={strings.passwordPlaceholder}
          value={password}
          readOnly={pending}
          onChange={(event) => setPassword(event.target.value)}
          aria-invalid={message !== null}
          aria-describedby={message ? "loginMessage" : undefined}
        />
        <p id={"loginMessage"} className={styles.message} role={"alert"}>
          {message}
        </p>
        <button
          className={styles.submit}
          type={"submit"}
          disabled={blocked || !password}
        >
          {pending ? <Spinner label={strings.pending} /> : null}
          <span>{pending ? strings.pending : strings.submit}</span>
        </button>
        <LanguageSwitch label={strings.languageLabel} />
      </form>
    </main>
  );
};
