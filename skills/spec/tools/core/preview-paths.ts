const PREVIEW_PATHS = 3;

export function previewPaths(paths: readonly string[]): string {
  return paths.slice(0, PREVIEW_PATHS).join(", ") + (paths.length > PREVIEW_PATHS ? ", …" : "");
}
