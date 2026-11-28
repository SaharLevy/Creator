/**
 * Every page's URL, named. The router and every link read from here, so a
 * path changes in one place instead of in each `to="..."`.
 */
export const paths = {
  home: "/",
  login: "/login",
  register: "/register",
  characters: "/characters",
  newCharacter: "/characters/new",
  template: "/templates/:slug",
} as const;

/** The page of one template, for links. */
export function templatePath(slug: string): string {
  return paths.template.replace(":slug", encodeURIComponent(slug));
}
