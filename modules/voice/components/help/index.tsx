/**
 * The "What can I say?" list of the Voice pane: what voice understands, grouped by area, each
 * command with a few ways to say it.
 *
 * Impersonal: the groups, words and the close handler come through props.
 */
import styles from "@/modules/voice/components/help/index.module.scss";

/** One command of the list. */
export interface HelpItem {
  id: string;
  /** What it does. */
  title: string;
  /** Ways to say it. */
  examples: string[];
}

/** One area of the list. */
export interface HelpGroup {
  id: string;
  title: string;
  items: HelpItem[];
}

/** Props of {@link VoiceHelp}. */
export interface VoiceHelpProps {
  title: string;
  /** A line under the title. */
  lead: string;
  groups: HelpGroup[];
}

/**
 * @param props - See {@link VoiceHelpProps}.
 * @returns The list; a lone group carries no heading.
 */
export const VoiceHelp = ({ title, lead, groups }: VoiceHelpProps) => (
  <section className={styles.help} aria-label={title}>
    <h2 className={styles.title}>{title}</h2>
    <p className={styles.lead}>{lead}</p>
    {groups.map((group) => (
      <section key={group.id} className={styles.group}>
        {groups.length > 1 ? (
          <h3 className={styles.groupTitle}>{group.title}</h3>
        ) : null}
        <dl className={styles.items}>
          {group.items.map((item) => (
            <div key={item.id} className={styles.item}>
              <dt>{item.title}</dt>
              <dd className={"wrap"}>
                {item.examples.map((example) => (
                  <q key={example} className={styles.example}>
                    {example}
                  </q>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    ))}
  </section>
);

export default VoiceHelp;
