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
  myVideos: "/videos",
} as const;

/**
 * The page of one template, for links. With `projectId` it reopens that
 * project, a draft or a failed first render, instead of starting a new one.
 */
export function templatePath(slug: string, projectId?: string): string {
  const path = paths.template.replace(":slug", encodeURIComponent(slug));
  return projectId ? `${path}?project=${encodeURIComponent(projectId)}` : path;
}
