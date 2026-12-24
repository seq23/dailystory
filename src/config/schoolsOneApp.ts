/**
 * One app for schools. OFF until the owner says yes to the school-page wording.
 *
 * On only when the site is built with VITE_SCHOOLS_ONE_APP="on". Nothing that deploys sets it (the
 * CI school walk builds a throwaway copy with it on to look at those screens), and any
 * other value (or none) is off. There is no store to read, so an outage cannot turn it on.
 *
 * It changes one thing: the one-app sentence on /schools. The "pictures are off" stand-in a school
 * or class-linked account sees does not wait for it (it is true today). It changes nothing about
 * privacy: the school lane (supabase/functions/_shared/privacyLane.ts) is decided by the database
 * and never reads this.
 */
export const schoolsOneAppOn = (value: unknown = import.meta.env.VITE_SCHOOLS_ONE_APP): boolean => value === "on";
