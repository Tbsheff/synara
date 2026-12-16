import { CircleAlertIcon, CircleCheckIcon, InfoIcon, TriangleAlertIcon } from "~/lib/icons";
import { cn } from "~/lib/utils";
import styles from "./ArcAlert.module.css";

export type ArcAlertTone = "info" | "success" | "warning" | "danger";

export interface ArcAlertProps {
  readonly tone?: ArcAlertTone;
  readonly title?: string | undefined;
  readonly text: string;
  readonly className?: string;
}

const ICONS = {
  info: InfoIcon,
  success: CircleCheckIcon,
  warning: TriangleAlertIcon,
  danger: CircleAlertIcon,
} as const;

export function ArcAlert({ tone: toneProp, title, text, className }: ArcAlertProps) {
  const tone = toneProp ?? "info";
  const Icon = ICONS[tone];
  return (
    <aside
      className={cn(styles.alert, styles[tone], className)}
      role={tone === "danger" ? "alert" : "status"}
    >
      <span className={styles.icon} aria-hidden="true">
        <Icon className="size-4" strokeWidth={1.75} />
      </span>
      <div className={styles.copy}>
        {title ? <div className={styles.title}>{title}</div> : null}
        <p className={cn(styles.body, !title && styles.bodySolo)}>{text}</p>
      </div>
    </aside>
  );
}
