const calendarDate = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit"
});

function manilaDateKey(date) {
  const parts = Object.fromEntries(calendarDate.formatToParts(date).map(part => [part.type, part.value]));
  return parts.year + "-" + parts.month + "-" + parts.day;
}

// Each saved purchase counts once on its Philippine calendar date.
export function buildPurchaseChart(logs, { now = new Date() } = {}) {
  const today = manilaDateKey(now);
  const chartDays = [];
  for (let offset = 6; offset >= 0; offset -= 1) {
    // UTC is used only to step through calendar dates, not to group purchases.
    const date = new Date(today + "T00:00:00.000Z");
    date.setUTCDate(date.getUTCDate() - offset);
    chartDays.push({
      label: date.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" }),
      date: date.toISOString().slice(0, 10),
      purchases: 0
    });
  }
  const daysByDate = new Map(chartDays.map(day => [day.date, day]));
  for (const log of logs) {
    if (log.activityType !== "purchase") continue;
    const activityAt = new Date(log.activityAt);
    if (Number.isNaN(activityAt.getTime())) continue;
    const day = daysByDate.get(manilaDateKey(activityAt));
    if (day) day.purchases += 1;
  }
  const chartMax = Math.max(...chartDays.map(day => day.purchases), 1);
  for (const day of chartDays) day.height = (day.purchases / chartMax) * 82;
  return { chartDays, chartMax, todayPurchases: chartDays.at(-1).purchases };
}
