/** Name a new scan gets until the user renames it, e.g. "Scan Dec 1, 2026". */
export function defaultScanTitle(date = new Date()): string {
  return `Scan ${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;
}
