import i18n from './config';

/** Reading time in the screen's own language: "8m" and "1h 8m" in English, "8 د" in Arabic. */
export function shortDuration(minutes: number): string {
  const part = (unit: 'hour' | 'minute', value: number) =>
    new Intl.NumberFormat(i18n.language, { style: 'unit', unit, unitDisplay: 'narrow' }).format(value);
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${part('hour', hours)} ${part('minute', minutes % 60)}` : part('minute', minutes);
}
