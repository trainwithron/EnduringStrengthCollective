import { meetsMinimumAge } from "@/lib/coppa";

// A coach corrects a client's birthday (Ron, Dec 7: a client typed the wrong date and the app had them a year old, so they were stopped as under 13 and nobody could change it in the app).

// Nobody under 5 is typing their own birthday: a date that says so has the wrong year (a phone's date picker opens on today). Asked again instead of saved, because a saved date is locked.
// The same lowest age as the "About you" form.
export const CHECK_THE_YEAR = "Check the year. That date of birth is less than 5 years ago.";
export const yearLooksWrong = (date: string, now: Date = new Date()): boolean => !meetsMinimumAge(date, 5, now);

export const longDate = (key: string) => new Date(`${key.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

// "September 10, 2005 (age 21)"
export function birthdayText(date: string, now: Date = new Date()): string {
  const key = date.slice(0, 10);
  let age = now.getFullYear() - Number(key.slice(0, 4));
  if (!meetsMinimumAge(key, age, now)) age -= 1;
  return `${longDate(key)} (age ${Math.max(age, 0)})`;
}
