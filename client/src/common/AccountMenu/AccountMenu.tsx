import type { User } from "@creator/shared";
import { Alert, Divider, MenuItem, MenuList, Popover, Typography } from "@mui/material";
import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLogout } from "../../api/users";
import { errorKey } from "../errorKey";
import { Initial, Summary, Trigger } from "./AccountMenu.style";

/**
 * The avatar button and its panel. It opens on click, not hover as in the
 * mockup, so it works the same on touch and keyboard. The summary (who you
 * are, your credits) sits above the menu rather than in it, and focus moves
 * to the first action once the panel has finished opening, so arrow keys
 * work straight away. Only what exists today is listed.
 */
export function AccountMenu({ user }: { user: User }) {
  const { t } = useTranslation();
  const logout = useLogout();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const panelId = useId();
  const firstItem = useRef<HTMLLIElement>(null);
  const open = anchor !== null;

  return (
    <>
      <Trigger
        aria-label={t("accountMenu.open")}
        aria-haspopup="menu"
        aria-controls={open ? panelId : undefined}
        aria-expanded={open}
        onClick={(event) => setAnchor(event.currentTarget)}
      >
        <Initial>{user.email.charAt(0).toUpperCase()}</Initial>
      </Trigger>
      <Popover
        id={panelId}
        anchorEl={anchor}
        open={open}
        onClose={() => setAnchor(null)}
        slotProps={{ transition: { onEntered: () => firstItem.current?.focus() } }}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
      >
        <Summary>
          <Typography sx={{ fontWeight: 600 }}>{user.email}</Typography>
          <Typography variant="body2" color="text.secondary">
            {t("accountMenu.creditsLeft", { count: user.creditBalance })}
          </Typography>
        </Summary>
        <Divider />
        {logout.error && <Alert severity="error">{t(errorKey(logout.error))}</Alert>}
        <MenuList aria-label={t("accountMenu.open")}>
          <MenuItem ref={firstItem} onClick={() => logout.mutate()} disabled={logout.isPending}>
            {t("accountMenu.logout")}
          </MenuItem>
        </MenuList>
      </Popover>
    </>
  );
}
