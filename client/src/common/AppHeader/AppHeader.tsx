import { useTranslation } from "react-i18next";
import { useMe } from "../../api/users";
import { AccountMenu } from "../AccountMenu/AccountMenu";
import { paths } from "../paths";
import { Account, Bar, Brand, Credits, Nav, NavItem } from "./AppHeader.style";

/**
 * The top bar of every signed-in page. The nav lists only pages that exist;
 * each new page adds its own link here (decided 2026-11-24).
 */
export function AppHeader() {
  const { t } = useTranslation();
  const { data: user } = useMe();

  return (
    <Bar>
      <Brand to={paths.home}>CREATOR</Brand>
      <Nav aria-label={t("header.nav")}>
        <NavItem to={paths.home} end>
          {t("header.browse")}
        </NavItem>
        <NavItem to={paths.characters}>{t("header.characters")}</NavItem>
        <NavItem to={paths.myVideos}>{t("header.myVideos")}</NavItem>
      </Nav>
      {user && (
        <Account>
          <Credits>{t("header.credits", { count: user.creditBalance })}</Credits>
          <AccountMenu user={user} />
        </Account>
      )}
    </Bar>
  );
}
