// The mod runtime can ignore locale formatting options, so format counts directly.
export const exact = (value) => String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

export function compact(value) {
  const units = ["", "K", "M", "B", "T", "Q"];
  let scaled = value, unit = 0;
  while (scaled >= 999.995 && unit < units.length - 1) {
    scaled /= 1000;
    unit++;
  }
  return unit ? `${Number(scaled.toFixed(2))}${units[unit]}` : exact(value);
}
