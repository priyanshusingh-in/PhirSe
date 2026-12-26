// India time is a fixed UTC+05:30, with no summer time.
const IST_MS = 330 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** `YYYY-MM-DD` in India. */
export const indiaDay = (now: Date): string => new Date(now.getTime() + IST_MS).toISOString().slice(0, 10);

export const startOfIndiaDay = (now: Date): Date => new Date(Date.parse(`${indiaDay(now)}T00:00:00.000Z`) - IST_MS);

/** The last second of the `days`th India day, counting today as the first. */
export const endOfIndiaDay = (now: Date, days = 1): Date => new Date(startOfIndiaDay(now).getTime() + days * DAY_MS - 1000);
