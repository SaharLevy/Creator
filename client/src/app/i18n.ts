import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import en from "../locales/en.json";

/**
 * Every string the user reads lives in `locales/<lang>.json`, read through
 * `t("page.key")`. English only for now; a second language is another JSON
 * file here, plus RTL in the theme if it is Hebrew. `escapeValue` is off
 * because React already escapes what it renders.
 */
i18n.use(initReactI18next).init({
  resources: { en: { translation: en } },
  lng: "en",
  fallbackLng: "en",
  interpolation: { escapeValue: false },
});

/** Makes `t()` keys type-checked against `en.json`: a typo fails `tsc`, not the screen. */
declare module "i18next" {
  interface CustomTypeOptions {
    resources: { translation: typeof en };
  }
}
