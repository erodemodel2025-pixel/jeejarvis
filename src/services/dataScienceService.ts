import type { DatasetAnalysisResult, DatasetColumnProfile } from '../types';

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function parseCsvRows(raw: string): { headers: string[]; rows: Array<Record<string, any>> } {
  const lines = raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) {
    return { headers: [], rows: [] };
  }

  const rawHeaders = parseCsvLine(lines[0]).map((h, i) => (h ? h.replace(/^"|"$/g, '').trim() : `col_${i + 1}`));
  const headers = rawHeaders.map((h, i) => h || `col_${i + 1}`);
  const rows: Array<Record<string, any>> = [];

  for (let r = 1; r < lines.length && rows.length < 2000; r += 1) {
    const cells = parseCsvLine(lines[r]);
    const row: Record<string, any> = {};
    for (let c = 0; c < headers.length; c += 1) {
      const val = (cells[c] ?? '').replace(/^"|"$/g, '').trim();
      row[headers[c]] = val === '' ? null : val;
    }
    rows.push(row);
  }
  return { headers, rows };
}

function coercePrimitive(val: any): any {
  if (val === null || val === undefined) return null;
  if (typeof val === 'number' || typeof val === 'boolean') return val;
  const s = String(val).trim();
  if (!s || /^(?:null|na|n\/a|nan|undefined|-)$/i.test(s)) return null;
  if (/^(?:true|false)$/i.test(s)) return s.toLowerCase() === 'true';
  if (/^-?\d+(?:\.\d+)?$/.test(s)) {
    const num = Number(s);
    if (Number.isFinite(num)) return num;
  }
  return s;
}

function inferColumnProfile(name: string, values: any[]): DatasetColumnProfile {
  const coerced = values.map(coercePrimitive);
  const nonNull = coerced.filter((v) => v !== null);
  const nullCount = values.length - nonNull.length;
  const uniqueSet = new Set(nonNull.map((v) => String(v)));

  if (nonNull.length === 0) {
    return {
      name,
      inferredType: 'empty',
      nonNullCount: 0,
      nullCount,
      uniqueCount: 0,
    };
  }

  const numCount = nonNull.filter((v) => typeof v === 'number').length;
  const boolCount = nonNull.filter((v) => typeof v === 'boolean').length;
  const dateCount = nonNull.filter(
    (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) && !Number.isNaN(Date.parse(v))
  ).length;

  let inferredType: DatasetColumnProfile['inferredType'] = 'string';
  if (numCount === nonNull.length) inferredType = 'number';
  else if (boolCount === nonNull.length) inferredType = 'boolean';
  else if (dateCount === nonNull.length) inferredType = 'date';
  else if (numCount > 0 && numCount < nonNull.length) inferredType = 'mixed';

  if (inferredType === 'number') {
    const nums = nonNull as number[];
    const sorted = [...nums].sort((a, b) => a - b);
    const min = sorted[0];
    const max = sorted[sorted.length - 1];
    const sum = nums.reduce((acc, n) => acc + n, 0);
    const mean = Number((sum / nums.length).toFixed(4));
    const mid = Math.floor(sorted.length / 2);
    const median = Number(
      (sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid]).toFixed(4)
    );
    const variance = nums.reduce((acc, n) => acc + Math.pow(n - mean, 2), 0) / nums.length;
    const stdDev = Number(Math.sqrt(variance).toFixed(4));

    const anomalyIndices: number[] = [];
    if (stdDev > 0) {
      coerced.forEach((v, idx) => {
        if (typeof v === 'number' && Math.abs((v - mean) / stdDev) >= 2.5) {
          anomalyIndices.push(idx);
        }
      });
    }

    return {
      name,
      inferredType,
      nonNullCount: nonNull.length,
      nullCount,
      uniqueCount: uniqueSet.size,
      min,
      max,
      mean,
      median,
      stdDev,
      anomalyIndices: anomalyIndices.slice(0, 15),
    };
  }

  const freq = new Map<string, number>();
  for (const v of nonNull) {
    const k = String(v);
    freq.set(k, (freq.get(k) || 0) + 1);
  }
  const topValues = Array.from(freq.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([value, count]) => ({ value, count }));

  return {
    name,
    inferredType,
    nonNullCount: nonNull.length,
    nullCount,
    uniqueCount: uniqueSet.size,
    topValues,
  };
}

function escapeCsvCell(val: any): string {
  if (val === null || val === undefined) return '';
  const s = String(val);
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export class DataScienceService {
  /**
   * Parses and profiles CSV or JSON array datasets deterministically.
   * Safe for both Node Express and Cloudflare Workers (zero Node built-ins).
   */
  static analyzeDataset(input: { content: string; format?: 'csv' | 'json' }): DatasetAnalysisResult {
    const raw = (input.content || '').trim();
    if (!raw) {
      return {
        ok: false,
        format: input.format || 'csv',
        rowCount: 0,
        columnCount: 0,
        duplicateRowCount: 0,
        columns: [],
        anomaliesSummary: [],
        cleanedPreviewRows: [],
        error: 'Dataset content is empty.',
      };
    }

    let format: 'csv' | 'json' = input.format || (raw.startsWith('[') || raw.startsWith('{') ? 'json' : 'csv');
    let headers: string[] = [];
    let rows: Array<Record<string, any>> = [];

    if (format === 'json') {
      try {
        const parsed = JSON.parse(raw);
        const arr = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.rows) ? parsed.rows : Array.isArray(parsed?.data) ? parsed.data : null;
        if (!arr) {
          return {
            ok: false,
            format: 'json',
            rowCount: 0,
            columnCount: 0,
            duplicateRowCount: 0,
            columns: [],
            anomaliesSummary: [],
            cleanedPreviewRows: [],
            error: 'JSON dataset must be an array of objects (or contain a rows/data array).',
          };
        }
        rows = arr.slice(0, 2000).filter((r: any) => r && typeof r === 'object');
        const keySet = new Set<string>();
        for (const r of rows) {
          Object.keys(r).forEach((k) => keySet.add(k));
        }
        headers = Array.from(keySet);
      } catch (err: any) {
        return {
          ok: false,
          format: 'json',
          rowCount: 0,
          columnCount: 0,
          duplicateRowCount: 0,
          columns: [],
          anomaliesSummary: [],
          cleanedPreviewRows: [],
          error: `Invalid JSON dataset: ${err?.message || 'parse error'}`,
        };
      }
    } else {
      const parsedCsv = parseCsvRows(raw);
      headers = parsedCsv.headers;
      rows = parsedCsv.rows;
    }

    if (headers.length === 0 || rows.length === 0) {
      return {
        ok: false,
        format,
        rowCount: rows.length,
        columnCount: headers.length,
        duplicateRowCount: 0,
        columns: [],
        anomaliesSummary: [],
        cleanedPreviewRows: [],
        error: 'No tabular data rows detected.',
      };
    }

    const columns: DatasetColumnProfile[] = headers.map((col) =>
      inferColumnProfile(
        col,
        rows.map((r) => r[col])
      )
    );

    const seenHashes = new Set<string>();
    const dedupedRows: Array<Record<string, any>> = [];
    let duplicateRowCount = 0;

    for (const r of rows) {
      const normalized: Record<string, any> = {};
      for (const h of headers) {
        normalized[h] = coercePrimitive(r[h]);
      }
      const key = JSON.stringify(normalized);
      if (seenHashes.has(key)) {
        duplicateRowCount += 1;
      } else {
        seenHashes.add(key);
        dedupedRows.push(normalized);
      }
    }

    const anomaliesSummary: string[] = [];
    if (duplicateRowCount > 0) {
      anomaliesSummary.push(`${duplicateRowCount} duplicate row(s) detected and removed in cleaned preview.`);
    }
    for (const c of columns) {
      if (c.nullCount > 0) {
        anomaliesSummary.push(`Column "${c.name}" has ${c.nullCount} missing/null value(s).`);
      }
      if (c.inferredType === 'mixed') {
        anomaliesSummary.push(`Column "${c.name}" has mixed numeric and string types.`);
      }
      if (c.anomalyIndices && c.anomalyIndices.length > 0) {
        anomaliesSummary.push(
          `Column "${c.name}" has ${c.anomalyIndices.length} statistical outlier(s) (|z| >= 2.5) at row(s) ${c.anomalyIndices
            .map((i) => i + 1)
            .slice(0, 5)
            .join(', ')}.`
        );
      }
    }

    const cleanedPreviewRows = dedupedRows.slice(0, 12);
    const cleanedCsvLines = [
      headers.map(escapeCsvCell).join(','),
      ...cleanedPreviewRows.map((r) => headers.map((h) => escapeCsvCell(r[h])).join(',')),
    ];

    return {
      ok: true,
      format,
      rowCount: rows.length,
      columnCount: headers.length,
      duplicateRowCount,
      columns,
      anomaliesSummary,
      cleanedPreviewRows,
      cleanedCsvPreview: cleanedCsvLines.join('\n'),
    };
  }
}
