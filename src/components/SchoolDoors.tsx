import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { GROUP_PATH } from "@/lib/groupStory";

/**
 * /schools for anyone without a school: signed out, or signed in with no school membership.
 * Only doors that work today. A door for starting a class is added in the change that makes it
 * work, never before.
 */
export function SchoolDoors({
  signedOut,
  noRecords,
}: {
  signedOut: boolean;
  /** True only when the school records were read and there are none. */
  noRecords: boolean;
}) {
  const { t } = useTranslation();
  return (
    <main className="school-workspace school-front">
      <header>
        <Link to="/">← {t("schoolDoors.back")}</Link>
        <h1>{t("schoolDoors.title")}</h1>
        <p>{t("schoolDoors.who")}</p>
      </header>
      <nav aria-label={t("schoolDoors.doors")}>
        <Link className="school-door" to={GROUP_PATH}>
          <strong>{t("groupRead.door")}</strong>
          <span>{t("groupRead.doorNote")}</span>
        </Link>
        <Link className="school-door" to="/schools/sample">
          <strong>{t("schoolDoors.sampleDoor")}</strong>
          <span>{t("schoolDoors.sampleDoorNote")}</span>
        </Link>
      </nav>
      {noRecords && (
        <p role="status">
          {t("schoolDoors.noRecords")}{" "}
          <a href="mailto:privacy@time-2-read.com">privacy@time-2-read.com</a>
        </p>
      )}
      {signedOut && (
        <p>
          <Link to="/auth">{t("schoolDoors.signIn")}</Link>
        </p>
      )}
    </main>
  );
}
