import { SITE } from "@config/site";
import styles from "./admin.module.css";

/** Authentication is handled by the Access application, never by browser passwords. */
export function AdminLoginForm() {
  return <div className={styles.form}>
    <p>Use your authorized A5 account to continue.</p>
    <form action="/admin" method="get"><button className={styles.primaryButton} type="submit">Continue to Operations</button></form>
    <a href={`/cdn-cgi/access/logout?returnTo=${encodeURIComponent(new URL("/admin", SITE.url).toString())}`}>Use a different account</a>
  </div>;
}
