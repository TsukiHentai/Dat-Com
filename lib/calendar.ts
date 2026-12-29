const isoDatePattern = /^\d{4}-\d{2}-\d{2}$/;

export function vietnamDate(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(now);
}

function parseIsoDate(value: string) {
  if (!isoDatePattern.test(value)) throw new Error("Ngày không hợp lệ");
  const date = new Date(`${value}T00:00:00.000Z`);
  if (date.toISOString().slice(0, 10) !== value)
    throw new Error("Ngày không hợp lệ");
  return date;
}

export function shiftIsoDate(value: string, days: number) {
  const date = parseIsoDate(value);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function startOfVietnamWeek(value: string) {
  const date = parseIsoDate(value);
  const mondayOffset = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - mondayOffset);
  return date.toISOString().slice(0, 10);
}

export function weekDates(monday: string) {
  if (startOfVietnamWeek(monday) !== monday)
    throw new Error("Ngày đầu tuần phải là Thứ Hai");
  return Array.from({ length: 7 }, (_, index) => shiftIsoDate(monday, index));
}

export function monthStart(day: string) {
  return day.slice(0, 7) + "-01";
}

export function shiftMonth(day: string, offset: number) {
  const date = parseIsoDate(monthStart(day));
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 10);
}

export function monthDays(month: string) {
  const first = monthStart(month);
  const count = Number(shiftIsoDate(shiftMonth(first, 1), -1).slice(-2));
  return Array.from({ length: count }, (_, i) => shiftIsoDate(first, i));
}

export type MealDay = { quantity: number; diners: string[]; buyers: string[] };
export type MonthlyMeals = Record<string, MealDay>;
