export function indiaDateOffsetDays(offset) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  const base = Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day));
  return new Date(base + offset * 86_400_000).toISOString().slice(0, 10);
}
export function proratedTargetPaise(monthlyTargetPaise, businessStartDate, to) {
  if (to < businessStartDate) return 0;
  let total = 0;
  let cursor = businessStartDate;
  while (cursor <= to) {
    const [year, month] = cursor.split("-").map(Number);
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const monthEnd = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
    const obligation = cursor === businessStartDate
      ? Math.floor((monthlyTargetPaise * (daysInMonth - Number(cursor.slice(8)) + 1) * 2 + daysInMonth) / (2 * daysInMonth))
      : monthlyTargetPaise;
    if (monthEnd >= businessStartDate && cursor <= to) total += obligation;
    cursor = new Date(Date.parse(monthEnd + "T00:00:00Z") + 86_400_000).toISOString().slice(0, 10);
  }
  return total;
}
export function moneyFromPaise(paise) {
  return "₹" + (paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
export function monthTargetPaise(month, businessStartDate, to, monthlyTargetPaise) {
  if (month < businessStartDate.slice(0, 7) || month > to.slice(0, 7)) return 0;
  if (month !== businessStartDate.slice(0, 7)) return monthlyTargetPaise;
  const [year, monthNumber] = month.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return Math.floor((monthlyTargetPaise * (daysInMonth - Number(businessStartDate.slice(8)) + 1) * 2 + daysInMonth) /
    (2 * daysInMonth));
}
export function previousMonthDate(day) {
  const today = indiaDateOffsetDays(0);
  const [year, month] = today.split("-").map(Number);
  const previous = new Date(Date.UTC(year, month - 2, 1));
  return previous.toISOString().slice(0, 7) + "-" + String(day).padStart(2, "0");
}
