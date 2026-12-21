export function parseDoctorFiles(args: readonly string[]) {
  const [spec, ...pairs] = args;
  if (!spec || !pairs.length) return;
  const paths = new Set<string>();
  for (let i = 0; i < pairs.length; i += 2) {
    const path = pairs[i + 1];
    if (pairs[i] !== "--file" || !path || path === "--file") return;
    paths.add(path);
  }
  return { spec, paths: [...paths], batch: pairs.length > 2 };
}
