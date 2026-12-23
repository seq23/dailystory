/**
 * One app for schools. OFF until the owner says yes to the school-page wording.
 *
 * On only when the site is built with VITE_SCHOOLS_ONE_APP="on". Nothing that deploys sets it (the
 * CI school walk builds a throwaway copy with it on to look at those screens), and any
 * other value (or none) is off. There is no store to read, so an outage cannot turn it on.
 *
 * It changes what a school account sees: the one-app sentence on /schools, the picture
 * placeholder that says pictures are off, and no "pictures come back" notice over it. It changes
 * nothing about privacy: the school lane
 * (supabase/functions/_shared/privacyLane.ts) is decided by the database and never reads this.
 */
export const schoolsOneAppOn = (value: unknown = import.meta.env.VITE_SCHOOLS_ONE_APP): boolean => value === "on";
