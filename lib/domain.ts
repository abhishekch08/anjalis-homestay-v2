export const ROOMS = ["101", "201", "301", "401", "402", "403"] as const;
export const PLATFORMS = ["Airbnb", "MMT", "Booking.com", "Manual"] as const;
export const OTA_PLATFORMS = ["Airbnb", "MMT", "Booking.com"] as const;

export type Room = (typeof ROOMS)[number];
export type Platform = (typeof PLATFORMS)[number];

export function validIsoDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${value}T00:00:00Z`));
}

export function bookingLabel(booking: {
  guestName: string;
  platform: string;
  room: string;
  checkinDate: string;
  checkoutDate: string;
}) {
  return `${booking.guestName}_${booking.platform}_R_${booking.room}_${formatDate(booking.checkinDate)} to ${formatDate(booking.checkoutDate)}`;
}

export function targetPlatforms(source: string) {
  return source === "Manual"
    ? [...OTA_PLATFORMS]
    : OTA_PLATFORMS.filter((platform) => platform !== source);
}

export function datesOverlap(firstStart: string, firstEnd: string, secondStart: string, secondEnd: string) {
  return firstStart < secondEnd && firstEnd > secondStart;
}

export function releasePlatforms(source: string, completedPlatforms: string[]) {
  const sourcePlatforms = OTA_PLATFORMS.includes(source as (typeof OTA_PLATFORMS)[number]) ? [source] : [];
  return [...new Set([...sourcePlatforms, ...completedPlatforms.filter((platform) => OTA_PLATFORMS.includes(platform as (typeof OTA_PLATFORMS)[number]))])];
}

export function editedActionType(target: string, previousSource: string, completedPlatforms: string[]) {
  return target === previousSource || completedPlatforms.includes(target) ? "Update" : "Block";
}
