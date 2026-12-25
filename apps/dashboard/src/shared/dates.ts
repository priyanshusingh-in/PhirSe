/** A `YYYY-MM-DD` day (India time) written out, for example "24 January 2027". Matches the player app's `longDate`. */
export function longDay(day: string): string {
  return new Date(`${day}T00:00:00+05:30`).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
}
