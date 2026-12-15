/**
 * Escapes a single CSV cell per RFC-4180 while neutralizing spreadsheet
 * formula-injection prefixes (=, +, -, @, tab, CR) even after leading spaces.
 */
export function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const trimmedStart = raw.replace(/^ +/, "");
  const neutralized = /^[=+\-@\t\r]/.test(trimmedStart) ? `'${raw}` : raw;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

/** Builds a formula-safe RFC-4180 CSV document from headers and rows. */
export function buildCsv(
  headers: (string | number)[],
  rows: (string | number | null | undefined)[][],
): string {
  const lines = [headers, ...rows].map((row) => row.map(escapeCsvCell).join(","));
  return lines.join("\n");
}
