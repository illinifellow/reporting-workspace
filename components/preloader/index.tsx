/**
 * The preloader: a wordmark and a turning ring centred on the ground over the whole window, so the
 * reader never sees a half-drawn page. It covers the window until `ready`, then fades out in one
 * step with the shared motion tokens.
 */
import { Spinner } from "@/components/spinner";
import { Wordmark } from "@/components/wordmark";
import styles from "@/components/preloader/index.module.scss";

/**
 * @param props.ready - Whether the page beneath is ready; the preloader then fades out and stops
 * taking the pointer.
 * @param props.wordmark - The product name drawn in the centre.
 * @param props.label - What the ring announces to assistive technology while it turns.
 * @returns The preloader.
 */
export const Preloader = ({
  ready,
  wordmark,
  label,
}: {
  ready: boolean;
  wordmark: string;
  label: string;
}) => (
  <div
    className={styles.preloader}
    data-surface={"preloader"}
    data-ready={ready || undefined}
    aria-hidden={ready || undefined}
  >
    <Wordmark className={styles.wordmark}>{wordmark}</Wordmark>
    <Spinner className={styles.spinner} label={label} />
  </div>
);

export default Preloader;
