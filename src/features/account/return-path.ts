export function adminReturnPath(value: unknown) {
  if (typeof value !== "string" || !value.startsWith("/") || value.length > 1000) return null;
  const base = "https://derbynames.invalid";
  try {
    const url = new URL(value, base);
    if (url.origin === base && /^\/admin(?:\/|$)/.test(url.pathname)) return url.pathname + url.search;
  } catch { /* Invalid destinations are ignored. */ }
  return null;
}
