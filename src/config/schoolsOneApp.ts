/**
 * One app for schools. OFF until the owner says yes to the school-page wording.
 *
 * On only when the site is built with VITE_SCHOOLS_ONE_APP="on"; nothing sets it today, and any
 * other value (or none) is off. There is no store to read, so an outage cannot turn it on.
 *
 * It changes two things a school account sees: the one-app sentence on /schools, and the picture
 * placeholder that says pictures are off. It changes nothing about privacy: the school lane
 * (supabase/functions/_shared/privacyLane.ts) is decided by the database and never reads this.
 */
export const schoolsOneAppOn = (value: unknown = import.meta.env.VITE_SCHOOLS_ONE_APP): boolean => value === "on";
