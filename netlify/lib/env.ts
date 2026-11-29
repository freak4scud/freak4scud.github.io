export function env(name: string): string | undefined {
  // Netlify Functions v2 expose Netlify.env; process.env works locally and in tests.
  const g = globalThis as any;
  const v = g.Netlify?.env?.get?.(name) ?? process.env[name];
  return v && v.trim() ? v.trim() : undefined;
}
