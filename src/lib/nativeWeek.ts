export const fmtNativeIso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export const getNativeWeekDays = (d: Date) => {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = copy.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  copy.setDate(copy.getDate() + diff);
  return Array.from({ length: 7 }, (_, i) => {
    const x = new Date(copy.getFullYear(), copy.getMonth(), copy.getDate());
    x.setDate(copy.getDate() + i);
    return x;
  });
};

export const nativeWeekdayShort = (locale: string, d: Date) =>
  new Intl.DateTimeFormat(locale, { weekday: "short" }).format(d).replace(".", "").slice(0, 3);

export const nativeWeekRangeLabel = (locale: string, days: Date[]) => {
  const fmt = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" });
  return `${fmt.format(days[0])} – ${fmt.format(days[6])}`;
};

export const nativeDayHeading = (locale: string, d: Date) =>
  new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long" }).format(d);
