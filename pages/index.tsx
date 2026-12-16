/**
 * `/`: the workstation entry. Until the shell lands it shows the product name and the signed-in user.
 */
import { APP_CONFIG } from "@/config";
import { UserLine } from "@/modules/user";
import styles from "@/pages/index.module.scss";

const Home = () => (
  <main className={styles.home}>
    <h1 className={styles.title}>{APP_CONFIG.productName}</h1>
    <UserLine />
  </main>
);

export default Home;
