import { escapeHtml, safeSpreadsheetText } from './tripData';
import { uppercaseText } from './uppercase';

const validAmount = value => {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && !value.trim()) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

// A pair may reference its parent vehicle total. Show that recorded value on
// every pair as requested, without allocating it or changing the stored amount.
export const reportAmountValue = row =>
  row.amountIsShared
    ? validAmount(row.tripAmount) ?? validAmount(row.amount)
    : validAmount(row.amount);

export const reportAmount = row => {
  const amount = reportAmountValue(row);
  return amount === null ? '' : uppercaseText(amount);
};
export const reportRows = rows =>
  rows.flatMap(row =>
    (row.locations || [{ from: row.from, to: row.to }]).map(location => ({
      ...row,
      from: location.from || '',
      to: location.to || '',
      locations: [location],
    })),
  );
export const excelRows = rows =>
  reportRows(rows).map((row, index) => ({
    SL: index + 1,
    DATE: uppercaseText(row.date),
    VEHICLE: safeSpreadsheetText(uppercaseText(row.vehicleNo)),
    DRIVER: safeSpreadsheetText(uppercaseText(row.driverName)),
    FROM: safeSpreadsheetText(uppercaseText(row.from)),
    TO: safeSpreadsheetText(uppercaseText(row.to)),
    AMOUNT: reportAmountValue(row) ?? '',
  }));

// Measure in one pass without spreading all entries into Math.max. Large
// exports can exceed JavaScript's argument limit even when the workbook fits.
export const excelLayout = data => {
  const keys = Object.keys(data[0] || {});
  const columns = keys.map(key => ({ wch: Math.max(12, key.length + 2) }));
  const rows = [{ hpt: 24 }];
  for (const row of data) {
    let height = 24;
    keys.forEach((key, index) => {
      const lines = String(row[key] ?? '').split('\n');
      height = Math.max(height, lines.length * 15);
      for (const line of lines) {
        columns[index].wch = Math.max(columns[index].wch, line.length + 2);
      }
    });
    rows.push({ hpt: height });
  }
  return { columns, rows };
};

export const reportHtml = (rows, title, fonts) => {
  const records = reportRows(rows);
  // Static TrueType faces let Android print Unicode-mapped text. Some system
  // variable fonts are printed as individually positioned Type 3 glyphs.
  const fontFamily = fonts ? 'TripReport,Arial,sans-serif' : 'Arial,sans-serif';
  const fontFaces = fonts
    ? [
        ['regular', 400],
        ['bold', 700],
      ]
        .map(
          ([key, weight]) =>
            `@font-face{font-family:TripReport;font-weight:${weight};src:url(data:font/ttf;base64,${fonts[key]}) format('truetype')}`,
        )
        .join('\n')
    : '';
  return `<!doctype html><html><head><meta charset="utf-8"><style>
${fontFaces}
@page { size:A4; margin:32pt 20pt 20pt; @top-left { content: "PAGE " counter(page) " / " counter(pages); font:9pt ${fontFamily}; color:#666; } } *{box-sizing:border-box} body{font-family:${fontFamily};color:#111;margin:0;font-size:11pt}
h1{font-size:16pt;margin:0} .top{display:flex;justify-content:space-between;align-items:center;margin:0 0 12pt}
.card{border:.6pt solid #666;border-radius:2pt;margin-bottom:10pt;break-inside:avoid;page-break-inside:avoid}
.header{background:#ddd;padding:8pt 12pt;border-bottom:.3pt solid #666}.date{font-size:16pt;font-weight:bold}
.sl{display:inline-block;border:.3pt solid #666;background:white;padding:4pt;font-size:10pt;margin-right:10pt}
.amount{font-size:12pt;margin-top:4pt}.cell{padding:6pt 8pt}.cell+.cell{border-top:.5pt solid #888}.label{color:#666;font-weight:bold;font-size:9pt;margin-bottom:2pt}
.value{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.35}.note{font-size:9pt;color:#666} .card.long{break-inside:auto;page-break-inside:auto}
</style></head><body><div class="top"><h1>${escapeHtml(
    uppercaseText(title),
  )}</h1><span>TOTAL ROWS: ${records.length}</span></div>
${records
  .map(
    (row, index) =>
      `<section class="card ${
        (row.from + row.to).length > 1800 ? 'long' : ''
      }"><div class="header"><div class="date"><span class="sl">SL ${
        index + 1
      }</span>${escapeHtml(uppercaseText(row.date))}</div>${
        reportAmountValue(row) === null
          ? ''
          : `<div class="amount">AMOUNT: ₹ ${escapeHtml(
              reportAmount(row),
            )}</div>`
      }</div>${[
        ['DRIVER', row.driverName],
        ['VEHICLE', row.vehicleNo],
        ['FROM', row.from],
        ['TO', row.to],
      ]
        .map(
          ([label, value]) =>
            `<div class="cell"><div class="label">${label}</div><div class="value">${escapeHtml(
              uppercaseText(value),
            )}</div></div>`,
        )
        .join('')}</section>`,
  )
  .join('')}</body></html>`;
};
