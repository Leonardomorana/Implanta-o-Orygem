import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCsvExport,
  buildPinsJsonExport,
  buildPublicSheetCsvUrls,
  collectExtraHeaders,
  computeStats,
  detectColumnMapping,
  detectCoordinateColumns,
  detectHeaderRowIndex,
  extractGidFromUrl,
  extractPinsFromRows,
  extractSheetUrlFromSearch,
  extractSpreadsheetId,
  filterLots,
  generateNextPinId,
  getShortUnitNumber,
  getUnitDisplayId,
  isPublishedSheetUrl,
  mergeLotsWithUnits,
  normalizeStatus,
  normalizeUnitId,
  parseCsvText,
  parseDeliveryDate,
  parseImportedPinsJson,
  parseNumericCoordinate,
  parseSheetRows,
  EMPTY_FILTERS,
  formatRelativeDelivery,
} from './sheetsParser';
import { DEFAULT_LOT_PINS, type LotPin } from '../data/lots';
import { DEFAULT_BASE_CSV } from '../data/defaultBaseCsv';

const SAMPLE_PINS: LotPin[] = [
  { id: 'Q1-01', code: 'Q1 · 01', block: 'Q1', number: 1, xPct: 11, yPct: 27, size: 'md', defaultPhase: 'Fase 3' },
  { id: 'Q1-02', code: 'Q1 · 02', block: 'Q1', number: 2, xPct: 11, yPct: 31, size: 'md', defaultPhase: 'Fase 3' },
  { id: 'Q14-01', code: 'Q14 · 01', block: 'Q14', number: 1, xPct: 79, yPct: 25, size: 'md', defaultPhase: 'Fase 1' },
];

test('extractSpreadsheetId handles URLs and raw IDs', () => {
  assert.equal(
    extractSpreadsheetId(
      'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=12345'
    ),
    '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms'
  );
  assert.equal(
    extractSpreadsheetId('1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms'),
    '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms'
  );
  assert.equal(extractSpreadsheetId('https://example.com/not-a-sheet'), null);
  assert.equal(extractSpreadsheetId('   '), null);
});

test('extractGidFromUrl parses gid hash and query params', () => {
  assert.equal(extractGidFromUrl('https://docs.google.com/spreadsheets/d/abc/edit#gid=42'), 42);
  assert.equal(extractGidFromUrl('https://docs.google.com/spreadsheets/d/abc/edit?gid=99'), 99);
  assert.equal(extractGidFromUrl('https://docs.google.com/spreadsheets/d/abc/edit'), null);
});

test('normalizeUnitId reconciles formatting differences', () => {
  assert.equal(normalizeUnitId('Q1-01'), 'Q1-1');
  assert.equal(normalizeUnitId('Unidade Q01 · 01'), 'Q1-1');
  assert.equal(normalizeUnitId('q1 / 1'), 'Q1-1');
  assert.equal(normalizeUnitId('Casa 005'), '5');
  assert.equal(normalizeUnitId('Lote SO-09'), 'SO-9');
});

test('detectColumnMapping identifies Portuguese headers accurately', () => {
  const headers = [
    'Unidade',
    'Quadra',
    'Disponibilidade',
    'Modelo de Financiamento',
    'Data Prevista de Entrega (Contrato)',
    'Fase',
    'Área (m²)',
  ];
  const mapping = detectColumnMapping(headers);
  assert.deepEqual(mapping, {
    unitId: 0,
    block: 1,
    status: 2,
    financing: 3,
    deliveryDate: 4,
    phase: 5,
  });
});

test('detectColumnMapping prioritizes Situação over Venda columns', () => {
  const headers = ['Unidade', 'Valor de Venda', 'Situação', 'Financiamento', 'Entrega', 'Fase'];
  const mapping = detectColumnMapping(headers);
  assert.equal(mapping.status, 2);
});

test('detectColumnMapping recognizes Nº header and short unit number helpers', () => {
  const mapping = detectColumnMapping(['Nº', 'Situação', 'Fase']);
  assert.equal(mapping.unitId, 0);

  const [lotUnlinked] = mergeLotsWithUnits([SAMPLE_PINS[0]], []).merged;
  assert.equal(getShortUnitNumber(lotUnlinked), '01');
  assert.equal(getUnitDisplayId(lotUnlinked), 'Q1-01');

  const rows = [
    ['Unidade', 'Situação'],
    ['Q1-01', 'Vendida'],
  ];
  const units = parseSheetRows(rows, detectColumnMapping(rows[0]), 0);
  const [lotLinked] = mergeLotsWithUnits([SAMPLE_PINS[0]], units).merged;
  assert.equal(getShortUnitNumber(lotLinked), '01');
  assert.equal(getUnitDisplayId(lotLinked), 'Q1-01');

  const customUnits = parseSheetRows(
    [
      ['Unidade', 'Situação'],
      ['Casa 14', 'Disponível'],
    ],
    { unitId: 0, status: 1, financing: -1, deliveryDate: -1, phase: -1, block: -1 },
    0
  );
  const [lotCustom] = mergeLotsWithUnits([SAMPLE_PINS[0]], customUnits, {
    'Q1-01': { sheetId: 'Casa 14' },
  }).merged;
  assert.equal(getShortUnitNumber(lotCustom), '14');
  assert.equal(getUnitDisplayId(lotCustom), 'Casa 14');
});

test('normalizeStatus classifies Portuguese availability labels', () => {
  assert.equal(normalizeStatus('Disponível'), 'disponivel');
  assert.equal(normalizeStatus('Disp.'), 'disponivel');
  assert.equal(normalizeStatus('LIVRE'), 'disponivel');
  assert.equal(normalizeStatus('Vendida'), 'vendida');
  assert.equal(normalizeStatus('Vend.'), 'vendida');
  assert.equal(normalizeStatus('Contrato Assinado'), 'vendida');
  assert.equal(normalizeStatus('Em análise / Reservada'), 'reservada');
  assert.equal(normalizeStatus('Bloqueada (Permuta)'), 'bloqueada');
  assert.equal(normalizeStatus('Bloq.'), 'bloqueada');
  assert.equal(normalizeStatus('Indisponível'), 'bloqueada');
  assert.equal(normalizeStatus('Não disponível'), 'bloqueada');
  assert.equal(normalizeStatus(''), 'sem_vinculo');
});

test('parseDeliveryDate handles BR, ISO, month/year, and serial dates', () => {
  assert.deepEqual(parseDeliveryDate('30/11/2027'), {
    iso: '2027-11-30',
    display: '30/11/2027',
    year: '2027',
  });
  assert.deepEqual(parseDeliveryDate('2028-03-15'), {
    iso: '2028-03-15',
    display: '15/03/2028',
    year: '2028',
  });
  assert.deepEqual(parseDeliveryDate('Dez/2027'), {
    iso: '2027-12-01',
    display: '12/2027',
    year: '2027',
  });
  assert.deepEqual(parseDeliveryDate('06/2029'), {
    iso: '2029-06-01',
    display: '06/2029',
    year: '2029',
  });
  const serial = parseDeliveryDate('46023'); // 2026-01-01
  assert.equal(serial.year, '2026');
  assert.equal(serial.iso, '2026-01-01');
  assert.equal(parseDeliveryDate('').display, '—');
});

test('formatRelativeDelivery computes clear Portuguese countdown labels', () => {
  const now = new Date('2026-12-22T00:00:00Z');
  assert.equal(formatRelativeDelivery('2026-12-01', now).tone, 'past');
  assert.equal(formatRelativeDelivery('2027-01-21', now).tone, 'soon');
  assert.equal(formatRelativeDelivery('2027-01-21', now).label, 'Em 30 dias');
  assert.equal(formatRelativeDelivery('2027-12-22', now).tone, 'future');
  assert.equal(formatRelativeDelivery(null, now).tone, 'unknown');
});

test('parseSheetRows + mergeLotsWithUnits + filterLots + computeStats end-to-end', () => {
  const rows = [
    ['Unidade', 'Status', 'Modelo de Financiamento', 'Previsão de Entrega', 'Fase', 'Valor', 'X (%)', 'Y (%)'],
    ['Q01 · 01', 'Disponível', 'SBPE', '30/06/2028', 'Fase 3', 'R$ 540.000', '74,365', '51,206'],
    ['Q1-02', 'Vendida', 'MCMV', '15/12/2027', 'Fase 3', 'R$ 490.000', '74,854', '48,257'],
    ['Q99-01', 'Reservada', 'Direto Construtora', '01/03/2029', 'Fase 1', 'R$ 610.000', '10,4', '80,429'],
  ];
  const mapping = detectColumnMapping(rows[0]);
  const units = parseSheetRows(rows, mapping, 0);
  assert.equal(units.length, 3);
  assert.equal(units[0].extras['Valor'], 'R$ 540.000');
  assert.equal(units[0].extras['X (%)'], undefined);
  assert.equal(units[0].extras['Y (%)'], undefined);

  const { merged, unmatchedUnits, matchedCount } = mergeLotsWithUnits(SAMPLE_PINS, units);
  assert.equal(matchedCount, 2);
  assert.equal(unmatchedUnits.length, 1);
  assert.equal(unmatchedUnits[0].unitId, 'Q99-01');

  const stats = computeStats(merged);
  assert.equal(stats.totalPins, 3);
  assert.equal(stats.disponivel, 1);
  assert.equal(stats.vendida, 1);
  assert.equal(stats.semVinculo, 1);

  const filtered = filterLots(merged, {
    ...EMPTY_FILTERS,
    statuses: ['disponivel'],
    financings: ['SBPE'],
  });
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].pin.id, 'Q1-01');

  const csv = buildCsvExport(filtered);
  assert.match(csv, /Q1-01/);
  assert.match(csv, /SBPE/);
  assert.match(csv, /30\/06\/2028/);
});

test('isPublishedSheetUrl and buildPublicSheetCsvUrls support shared and published sheets', () => {
  const pubUrl =
    'https://docs.google.com/spreadsheets/d/e/2PACX-1vQwErTy1234567890abcdef/pubhtml?gid=777';
  assert.equal(isPublishedSheetUrl(pubUrl), true);
  assert.equal(
    extractSpreadsheetId(pubUrl),
    'e/2PACX-1vQwErTy1234567890abcdef'
  );
  assert.deepEqual(buildPublicSheetCsvUrls(pubUrl), [
    'https://docs.google.com/spreadsheets/d/e/2PACX-1vQwErTy1234567890abcdef/pub?output=csv&gid=777',
  ]);

  const sharedUrl =
    'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=42';
  const urls = buildPublicSheetCsvUrls(sharedUrl, 'Disponibilidade');
  assert.equal(urls.length, 3);
  assert.match(urls[0], /gid=42/);
  assert.match(urls[1], /export\?format=csv&gid=42/);
  assert.match(urls[2], /sheet=Disponibilidade/);
});

test('parseCsvText handles BOM, quoted commas, escaped quotes, and multiline values', () => {
  const sample =
    '\uFEFFUnidade,Status,Observações\r\n' +
    'Q1-01,Disponível,"Sol da manhã, ""frente praça"""\r\n' +
    'Q1-02,Vendida,"Entrega\nprevista"\r\n' +
    '  ,  ,  \r\n';
  const rows = parseCsvText(sample);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0], ['Unidade', 'Status', 'Observações']);
  assert.deepEqual(rows[1], ['Q1-01', 'Disponível', 'Sol da manhã, "frente praça"']);
  assert.deepEqual(rows[2], ['Q1-02', 'Vendida', 'Entrega\nprevista']);
});

test('computeStats and filterLots omit empty financing instead of grouping as Não informado', () => {
  const rows = [
    ['Unidade', 'Situação', 'Financiamento'],
    ['Q1-01', 'Vendida', 'Financiamento Chaves'],
    ['Q1-02', 'Disponível', ''],
  ];
  const units = parseSheetRows(rows, detectColumnMapping(rows[0]), 0);
  const { merged } = mergeLotsWithUnits(SAMPLE_PINS, units);
  const stats = computeStats(merged);
  assert.deepEqual(
    stats.byFinancing.map((f) => f.model),
    ['Financiamento Chaves']
  );
  assert.equal(
    filterLots(merged, { ...EMPTY_FILTERS, financings: ['Não informado'] }).length,
    0
  );
});

test('parseCsvText auto-detects semicolon and tab delimiters', () => {
  const semiCsv = 'Unidade;Situação;Fase\r\nA1;Disponível;Fase 1\r\nA2;Vendida;Fase 2';
  assert.deepEqual(parseCsvText(semiCsv), [
    ['Unidade', 'Situação', 'Fase'],
    ['A1', 'Disponível', 'Fase 1'],
    ['A2', 'Vendida', 'Fase 2'],
  ]);

  const tsv = 'Unidade\tSituação\tFase\n10\tReservada\tEtapa 1';
  assert.deepEqual(parseCsvText(tsv), [
    ['Unidade', 'Situação', 'Fase'],
    ['10', 'Reservada', 'Etapa 1'],
  ]);
});

test('detectCoordinateColumns and extractPinsFromRows build pins from X/Y columns', () => {
  const rows = [
    ['Unidade', 'Quadra', 'Situação', 'Fase', 'X', 'Y'],
    ['101', 'Q1', 'Disponível', 'Fase 1', '25,5%', '40,2%'],
    ['102', 'Q1', 'Vendida', 'Fase 1', '32.0', '40.5'],
    ['103', 'Q1', 'Vendida', 'Fase 1', '', '50'],
  ];
  assert.deepEqual(detectCoordinateColumns(rows[0]), { x: 4, y: 5 });
  assert.equal(parseNumericCoordinate('25,5%'), 25.5);
  assert.equal(parseNumericCoordinate('150'), null);

  const mapping = detectColumnMapping(rows[0]);
  const pins = extractPinsFromRows(rows, mapping, 0);
  assert.equal(pins.length, 2);
  assert.equal(pins[0].id, '101');
  assert.equal(pins[0].xPct, 25.5);
  assert.equal(pins[0].yPct, 40.2);
  assert.equal(pins[0].block, 'Q1');
  assert.equal(pins[1].id, '102');
});

test('buildPinsJsonExport, parseImportedPinsJson, and generateNextPinId work reliably', () => {
  const json = buildPinsJsonExport(SAMPLE_PINS);
  const parsed = parseImportedPinsJson(json);
  assert.ok(parsed);
  assert.equal(parsed.length, 3);
  assert.equal(parsed[0].id, 'Q1-01');
  assert.equal(parseImportedPinsJson('invalid json'), null);
  assert.equal(parseImportedPinsJson('[{"id":"bad","xPct":120,"yPct":50}]'), null);

  const next = generateNextPinId(SAMPLE_PINS);
  assert.equal(next.id, '3');
  assert.equal(next.number, 3);
});

test('DEFAULT_LOT_PINS contains all 145 unique units with non-overlapping Orygem coordinates', () => {
  assert.equal(DEFAULT_LOT_PINS.length, 145);
  const byNum = new Map(DEFAULT_LOT_PINS.map((p) => [p.number, p]));
  for (let n = 1; n <= 145; n++) {
    const pin = byNum.get(n);
    assert.ok(pin, `Missing unit ${n}`);
    assert.ok(pin.xPct > 10 && pin.xPct < 90, `xPct out of range for ${n}`);
    assert.ok(pin.yPct > 10 && pin.yPct < 95, `yPct out of range for ${n}`);
  }

  // Verify snake ordering across columns (no inverted columns)
  assert.ok(byNum.get(1)!.yPct < byNum.get(5)!.yPct);     // 1 top -> 5 bottom
  assert.ok(byNum.get(12)!.yPct < byNum.get(6)!.yPct);    // 12 top -> 6 bottom
  assert.ok(byNum.get(13)!.yPct < byNum.get(22)!.yPct);   // 13 top -> 22 bottom
  assert.ok(byNum.get(37)!.yPct < byNum.get(23)!.yPct);   // 37 top -> 23 bottom
  assert.ok(byNum.get(38)!.yPct < byNum.get(54)!.yPct);   // 38 top -> 54 bottom
  assert.ok(byNum.get(71)!.yPct < byNum.get(55)!.yPct);   // 71 top -> 55 bottom
  assert.ok(byNum.get(72)!.yPct < byNum.get(90)!.yPct);   // 72 top -> 90 bottom
  assert.ok(byNum.get(91)!.yPct < byNum.get(96)!.yPct);   // 91 top -> 96 bottom
  assert.ok(byNum.get(105)!.yPct < byNum.get(97)!.yPct);  // 105 top -> 97 bottom
  assert.ok(byNum.get(106)!.yPct < byNum.get(114)!.yPct); // 106 top -> 114 bottom
  assert.ok(byNum.get(122)!.yPct < byNum.get(115)!.yPct); // 122 top -> 115 bottom
  assert.ok(byNum.get(123)!.yPct < byNum.get(130)!.yPct); // 123 top -> 130 bottom
  assert.ok(byNum.get(138)!.yPct < byNum.get(131)!.yPct); // 138 top -> 131 bottom
  assert.ok(byNum.get(139)!.yPct < byNum.get(145)!.yPct); // 139 top -> 145 bottom

  // Ensure no two pins overlap within 1.5% distance
  for (let i = 0; i < DEFAULT_LOT_PINS.length; i++) {
    for (let j = i + 1; j < DEFAULT_LOT_PINS.length; j++) {
      const a = DEFAULT_LOT_PINS[i];
      const b = DEFAULT_LOT_PINS[j];
      const dist = Math.hypot(a.xPct - b.xPct, a.yPct - b.yPct);
      assert.ok(dist >= 1.7, `Pins ${a.id} and ${b.id} overlap (${dist.toFixed(2)}%)`);
    }
  }
});

test('DEFAULT_BASE_CSV parses cleanly and binds all 145 Orygem units', () => {
  const rows = parseCsvText(DEFAULT_BASE_CSV);
  const mapping = detectColumnMapping(rows[0] ?? []);
  assert.ok(mapping.unitId >= 0);
  const units = parseSheetRows(rows, mapping, 0);
  assert.equal(units.length, 145);
  const { merged, matchedCount, unmatchedUnits } = mergeLotsWithUnits(DEFAULT_LOT_PINS, units);
  assert.equal(matchedCount, 145);
  assert.equal(unmatchedUnits.length, 0);
  const stats = computeStats(merged);
  assert.equal(stats.vendida, 107);
  assert.equal(stats.disponivel, 32);
  assert.equal(stats.bloqueada, 6);
  assert.equal(stats.reservada, 0);
});

test('extractSheetUrlFromSearch and collectExtraHeaders handle Vercel query sharing and dynamic columns', () => {
  const sheetUrl = 'https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz1234567890/edit#gid=0';
  assert.equal(
    extractSheetUrlFromSearch(`?planilha=${encodeURIComponent(sheetUrl)}`),
    sheetUrl
  );
  assert.equal(extractSheetUrlFromSearch('?planilha=invalid'), null);
  assert.equal(extractSheetUrlFromSearch(''), null);

  const rows = [
    ['Unidade', 'Situação', 'Fase', 'Área (m²)', 'Valor (R$)'],
    ['1', 'Disponível', 'Fase 1', '120', '850.000'],
  ];
  const mapping = detectColumnMapping(rows[0]);
  const units = parseSheetRows(rows, mapping, 0);
  const { merged } = mergeLotsWithUnits([DEFAULT_LOT_PINS[0]], units);
  assert.deepEqual(collectExtraHeaders(merged), ['Área (m²)', 'Valor (R$)']);
  const exported = buildCsvExport(merged);
  assert.ok(exported.includes('Área (m²);Valor (R$)'));
  assert.ok(exported.includes('120;850.000'));
});

test('detectHeaderRowIndex finds the actual table header below title rows', () => {
  const rows = [
    ['TABELA DE VENDAS ORYGEM', '', '', ''],
    ['Atualizada em 2026', '', '', ''],
    ['Unidade', 'Situação', 'Forma de Pagamento', 'Previsão de Entrega'],
    ['17', 'Vendida', 'Financiamento Chaves', '12/2027'],
  ];
  const idx = detectHeaderRowIndex(rows);
  assert.equal(idx, 2);
  const mapping = detectColumnMapping(rows[idx]);
  const units = parseSheetRows(rows, mapping, idx);
  assert.equal(units.length, 1);
  assert.equal(units[0].financing, 'Financiamento Chaves');
  assert.equal(units[0].deliveryDateDisplay, '12/2027');
});




