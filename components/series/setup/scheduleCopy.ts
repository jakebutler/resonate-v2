export type ScheduleCadence = { everyWeeks: number; weekdays: number[]; time: string; startDate: string; timezone: string };
export type CadencePart = { postId: string; seq: number; partId: string; scheduledDate: string; scheduledTime: string;
  timezone: string; status: "proposed" | "already-placed" | "clash"; clash?: { code: "cadence-clash"; message: string } };
export type CadencePreview = { canPlace: boolean; outOfOrder: boolean; note?: string; parts: CadencePart[]; reason?: string };
export const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export function localDate(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
export function defaultCadence(): ScheduleCadence {
  const next = new Date();
  // Only the initial Starting control is a browser date. Part dates always come from the server preview.
  next.setDate(next.getDate() + ((2 - next.getDay() + 7) % 7 || 7));
  return { everyWeeks: 1, weekdays: [2], time: "09:00", startDate: localDate(next), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone };
}
export function dateWords(date: string, withDay = false) {
  const parsed = new Date(`${date}T12:00:00Z`);
  return Number.isNaN(parsed.getTime()) ? date : parsed.toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", ...(withDay ? { weekday: "short" } : {}) });
}
export function timeWords(time: string) {
  if (!/^\d{2}:\d{2}$/.test(time)) return time;
  const [hour, minute] = time.split(":").map(Number);
  return `${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
}
export function timezoneWords(timezone: string) {
  try { return new Intl.DateTimeFormat("en-US", { timeZone: timezone, timeZoneName: "longGeneric" }).formatToParts(new Date()).find(p => p.type === "timeZoneName")?.value ?? timezone; }
  catch { return timezone; }
}
export function rhythmSentence(cadence: ScheduleCadence) {
  const names = [...cadence.weekdays].sort((a, b) => a - b).map(day => weekdays[day - 1]);
  const days = new Intl.ListFormat("en-US", { style: "long", type: "conjunction" }).format(names);
  const count = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven"][names.length];
  const rhythm = cadence.everyWeeks === 1 ? "every week" : `every ${cadence.everyWeeks} weeks`;
  if (cadence.everyWeeks === 1 && (names.length === 7 || (names.length === 5 && cadence.weekdays.every(day => day <= 5)))) {
    const interval = names.length === 7 ? "every day" : "each weekday";
    return `One part ${interval} at ${timeWords(cadence.time)} starting ${dateWords(cadence.startDate)}`;
  }
  return names.length === 1 ? `One part ${rhythm} on ${days} at ${timeWords(cadence.time)} starting ${dateWords(cadence.startDate)}` :
    `${count} parts ${rhythm}, on ${days}, at ${timeWords(cadence.time)} starting ${dateWords(cadence.startDate)}`;
}
export type CadenceFailure = { code: string; message: string; field?: string };
export function cadenceFailure(error: unknown, fallback = "The dates could not be checked. Try again."): CadenceFailure {
  const data = error && typeof error === "object" && "data" in error ? error.data : undefined;
  if (data && typeof data === "object" && "code" in data && "message" in data && typeof data.code === "string" &&
    ["invalid-cadence", "cadence-route", "cadence-clash", "cadence-blocked"].includes(data.code) && typeof data.message === "string") {
    return { code: data.code, message: data.message, field: "field" in data && typeof data.field === "string" ? data.field : undefined };
  }
  return { code: "unknown", message: fallback };
}
