import JSZip from 'jszip';

function xmlEscape(str: string): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function xmlUnescape(str: string): string {
  return str
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function colIndexToLetters(index: number): string {
  let n = index + 1;
  let letters = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

function colLettersToIndex(letters: string): number {
  let col = 0;
  const upper = letters.toUpperCase();
  for (let i = 0; i < upper.length; i++) {
    col = col * 26 + (upper.charCodeAt(i) - 64);
  }
  return col - 1;
}

export function parseCsvMatrix(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field.trim());
        field = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(field.trim());
        rows.push(row);
        row = [];
        field = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        row.push(field.trim());
        rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    rows.push(row);
  }
  return rows;
}

/**
 * Generates a valid OOXML Excel (.xlsx) workbook using JSZip.
 * Compatible with Microsoft Excel, Google Sheets, LibreOffice, and Flipkart Seller Hub.
 */
export async function buildXlsxBytes(
  headers: string[],
  rows: Array<Record<string, string>>,
  sheetName = 'Flipkart Listing',
): Promise<Uint8Array> {
  const safeSheetName = xmlEscape(sheetName.replace(/[\\/*?:[\]]/g, '').slice(0, 31) || 'Sheet1');
  const zip = new JSZip();

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`,
  );

  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`,
  );

  zip.file(
    'xl/workbook.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="${safeSheetName}" sheetId="1" r:id="rId1"/>
  </sheets>
</workbook>`,
  );

  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`,
  );

  zip.file(
    'xl/styles.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><name val="Calibri"/></font>
  </fonts>
  <fills count="2">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
  </fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="2">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
  </cellXfs>
</styleSheet>`,
  );

  const buildRowXml = (rowIdx: number, cells: string[], isHeader = false) => {
    const styleAttr = isHeader ? ' s="1"' : '';
    const cellsXml = cells
      .map((val, cIdx) => {
        const ref = `${colIndexToLetters(cIdx)}${rowIdx}`;
        return `<c r="${ref}" t="inlineStr"${styleAttr}><is><t xml:space="preserve">${xmlEscape(val)}</t></is></c>`;
      })
      .join('');
    return `<row r="${rowIdx}">${cellsXml}</row>`;
  };

  const colsXml = headers
    .map((h, i) => {
      const w = Math.max(16, Math.min(44, h.length + 6));
      return `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`;
    })
    .join('');

  const allRowsXml: string[] = [buildRowXml(1, headers, true)];
  rows.forEach((rowObj, idx) => {
    const vals = headers.map((h) => String(rowObj[h] ?? ''));
    allRowsXml.push(buildRowXml(idx + 2, vals, false));
  });

  zip.file(
    'xl/worksheets/sheet1.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <cols>${colsXml}</cols>
  <sheetData>${allRowsXml.join('')}</sheetData>
</worksheet>`,
  );

  return await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

/**
 * Parses either an OOXML Excel (.xlsx) workbook or a UTF-8 CSV buffer
 * into { sheetName, matrix }.
 */
export async function parseSpreadsheetMatrix(buffer: ArrayBuffer): Promise<{
  sheetName: string;
  matrix: string[][];
}> {
  const bytes = new Uint8Array(buffer);
  // ZIP / XLSX magic header: PK\x03\x04
  const isZip = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;

  if (!isZip) {
    const text = new TextDecoder('utf-8').decode(bytes);
    return { sheetName: 'CSV Import', matrix: parseCsvMatrix(text) };
  }

  const zip = await JSZip.loadAsync(bytes);

  // Extract first sheet name from workbook.xml
  let sheetName = 'Sheet1';
  const wbFile = zip.file('xl/workbook.xml');
  if (wbFile) {
    const wbXml = await wbFile.async('string');
    const nameMatch = wbXml.match(/<sheet[^>]+name="([^"]+)"/i);
    if (nameMatch?.[1]) sheetName = xmlUnescape(nameMatch[1]);
  }

  // Load sharedStrings.xml if present
  const sharedStrings: string[] = [];
  const ssFile = zip.file('xl/sharedStrings.xml');
  if (ssFile) {
    const ssXml = await ssFile.async('string');
    const siRegex = /<si[^>]*>([\s\S]*?)<\/si>/gi;
    let m: RegExpExecArray | null;
    while ((m = siRegex.exec(ssXml)) !== null) {
      const inner = m[1];
      const tParts: string[] = [];
      const tRegex = /<t[^>]*>([\s\S]*?)<\/t>/gi;
      let tm: RegExpExecArray | null;
      while ((tm = tRegex.exec(inner)) !== null) {
        tParts.push(xmlUnescape(tm[1]));
      }
      sharedStrings.push(tParts.join(''));
    }
  }

  // Find first worksheet XML
  const sheetPath =
    Object.keys(zip.files)
      .filter((p) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(p))
      .sort()[0] || 'xl/worksheets/sheet1.xml';

  const sheetFile = zip.file(sheetPath);
  if (!sheetFile) return { sheetName, matrix: [] };

  const sheetXml = await sheetFile.async('string');
  const matrix: string[][] = [];
  const rowRegex = /<row[^>]*>([\s\S]*?)<\/row>/gi;
  let rowMatch: RegExpExecArray | null;

  while ((rowMatch = rowRegex.exec(sheetXml)) !== null) {
    const rowContent = rowMatch[1];
    const rowCells: string[] = [];
    const cellRegex = /<c\b([^>]*)>([\s\S]*?)<\/c>/gi;
    let cellMatch: RegExpExecArray | null;
    let fallbackCol = 0;

    while ((cellMatch = cellRegex.exec(rowContent)) !== null) {
      const attrs = cellMatch[1];
      const inner = cellMatch[2];
      const refMatch = attrs.match(/\br="([A-Z]+)\d+"/i);
      const colIdx = refMatch ? colLettersToIndex(refMatch[1]) : fallbackCol;
      fallbackCol = colIdx + 1;

      const typeMatch = attrs.match(/\bt="([^"]+)"/i);
      const cellType = typeMatch?.[1] || '';

      let value = '';
      if (cellType === 's') {
        const vMatch = inner.match(/<v[^>]*>([^<]*)<\/v>/i);
        const sIdx = vMatch ? Number(vMatch[1]) : -1;
        value = sharedStrings[sIdx] ?? '';
      } else if (cellType === 'inlineStr') {
        const tParts: string[] = [];
        const tRegex = /<t[^>]*>([\s\S]*?)<\/t>/gi;
        let tm: RegExpExecArray | null;
        while ((tm = tRegex.exec(inner)) !== null) {
          tParts.push(xmlUnescape(tm[1]));
        }
        value = tParts.join('');
      } else {
        const vMatch = inner.match(/<v[^>]*>([\s\S]*?)<\/v>/i);
        value = vMatch ? xmlUnescape(vMatch[1]) : '';
      }

      while (rowCells.length <= colIdx) rowCells.push('');
      rowCells[colIdx] = value.trim();
    }

    if (rowCells.some((c) => c.length > 0)) {
      matrix.push(rowCells);
    }
  }

  return { sheetName, matrix };
}
