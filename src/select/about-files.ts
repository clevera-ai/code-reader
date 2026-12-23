/**
 * The few documents of a repository that say what the app includes and what it doesn't: its README, a list of features or
 * editions. Facts never come from them, because they are often out of date. But an app can have the code of something that
 * was taken out of it, and then only a sentence in the README says so (`read/what-exists.ts`).
 */
const SAYS_WHAT_IS_INCLUDED =
  /^(?:docs?\/)?(?:readme|features?|editions?|pricing|comparison)(?:\.en)?(?:\.(?:md|mdx|markdown|rst|adoc|txt))?$/i;
export const LARGEST_ABOUT_FILE = 60_000;

export const isAboutFile = (path: string): boolean => SAYS_WHAT_IS_INCLUDED.test(path);
