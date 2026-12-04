import * as XLSX from 'xlsx';
import {
  TacticalCategory,
  TacticalIncident,
  TacticalSheetSummary,
} from '../types/crime';
import { PROV_NAMES } from '../data/initialDb';

export interface GeospatialParseResult {
  incidents: TacticalIncident[];
  sheetSummaries: TacticalSheetSummary[];
  isFramesetOnly: boolean;
  detectedTabNames: string[];
  warnings: string[];
}

function normalizeText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function detectCategoryFromSheetName(sheetName: string): TacticalCategory {
  const norm = normalizeText(sheetName);
  if (norm.includes('desaparec')) return 'desaparecidos';
  if (norm.includes('aprend') || norm.includes('aprehend') || norm.includes('detenid')) {
    return 'aprehendidos';
  }
  if (norm.includes('arma') || norm.includes('ilicit') || norm.includes('decomis')) {
    return 'armas';
  }
  return 'homicidio';
}

function parseCoordinateNumber(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/\s+/g, '').replace(',', '.');
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function isValidEcuadorLatLng(lat: number, lng: number): boolean {
  return lat >= -5.6 && lat <= 2.2 && lng >= -92.5 && lng <= -74.5;
}

function extractCombinedCoordinates(raw: unknown): { lat: number; lng: number } | null {
  if (typeof raw !== 'string') return null;
  const matches = raw.replace(/,/g, '.').match(/-?\d+(?:\.\d+)?/g);
  if (!matches || matches.length < 2) return null;
  const a = Number(matches[0]);
  const b = Number(matches[1]);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  if (isValidEcuadorLatLng(a, b)) return { lat: a, lng: b };
  if (isValidEcuadorLatLng(b, a)) return { lat: b, lng: a };
  return null;
}

function matchProvinceName(raw: string): string {
  const norm = normalizeText(raw);
  if (!norm) return 'Sin Especificar';
  for (const prov of PROV_NAMES) {
    const provNorm = normalizeText(prov);
    if (norm.includes(provNorm) || provNorm.includes(norm)) return prov;
  }
  if (norm.includes('santo domingo')) return 'Sto. Domingo';
  if (norm.includes('morona')) return 'Morona S.';
  if (norm.includes('zamora')) return 'Zamora C.';
  return raw.trim().slice(0, 80);
}

function getSeverityForCategory(category: TacticalCategory, detail: string): TacticalIncident['severity'] {
  const norm = normalizeText(detail);
  if (category === 'homicidio') return 'crítico';
  if (category === 'armas' && (norm.includes('fusil') || norm.includes('5.56') || norm.includes('7.62') || norm.includes('explos'))) {
    return 'crítico';
  }
  if (category === 'desaparecidos') return 'alto';
  if (category === 'aprehendidos') return 'medio';
  return 'alto';
}

function formatExcelDateValue(raw: unknown): string {
  if (raw === undefined || raw === null) return '';
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 20000 && raw < 70000) {
    try {
      const parsed = XLSX.SSF.parse_date_code(raw);
      if (parsed && parsed.y && parsed.m && parsed.d) {
        const y = String(parsed.y).padStart(4, '0');
        const m = String(parsed.m).padStart(2, '0');
        const d = String(parsed.d).padStart(2, '0');
        return `${d}/${m}/${y}`;
      }
    } catch {
      // fall back to string
    }
  }
  return String(raw).trim().slice(0, 40);
}

function formatExcelTimeValue(raw: unknown): string {
  if (raw === undefined || raw === null) return '';
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 && raw < 1) {
    const totalMinutes = Math.round(raw * 24 * 60);
    const hrs = Math.floor(totalMinutes / 60) % 24;
    const mins = totalMinutes % 60;
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
  }
  return String(raw).trim().slice(0, 32);
}

function findHeaderRowIndex(rows: any[][]): number {
  const limit = Math.min(rows.length, 15);
  for (let i = 0; i < limit; i++) {
    const row = rows[i];
    if (!Array.isArray(row)) continue;
    const joined = row.map((c) => normalizeText(c)).join(' ');
    if (
      joined.includes('lat') ||
      joined.includes('lon') ||
      joined.includes('coordenad') ||
      joined.includes('provinc') ||
      joined.includes('canton')
    ) {
      return i;
    }
  }
  return 0;
}

function parseRowsToIncidents(
  rows: any[][],
  sheetName: string,
  filePrefix: string
): { incidents: TacticalIncident[]; summary: TacticalSheetSummary } {
  const category = detectCategoryFromSheetName(sheetName);
  if (!rows || rows.length < 2) {
    return {
      incidents: [],
      summary: { sheetName, category, totalRows: 0, mappedCount: 0, skippedCount: 0 },
    };
  }

  const headerIdx = findHeaderRowIndex(rows);
  const rawHeaders = (rows[headerIdx] || []).map((h) => normalizeText(h));

  const findCol = (keywords: string[], excludeKeywords: string[] = []): number =>
    rawHeaders.findIndex(
      (h) =>
        keywords.some((k) => h === k || h.includes(k)) &&
        !excludeKeywords.some((ex) => h.includes(ex))
    );

  const latCol = findCol(['latitud', 'latitude', 'lat', 'coord_y', 'coordenada_y', 'norte', 'geo_lat']);
  const lngCol = findCol(['longitud', 'longitude', 'lng', 'lon', 'long', 'coord_x', 'coordenada_x', 'oeste', 'geo_lng']);
  const combinedCol = findCol(['coordenadas', 'coordenada', 'ubicacion_gps', 'gps', 'punto_geo']);
  const provCol = findCol(['provincia', 'prov']);
  const cantonCol = findCol(['canton', 'ciudad', 'distrito']);
  const sectorCol = findCol(['sector', 'parroquia', 'direccion', 'barrio', 'circuito', 'lugar', 'zona']);
  const dateCol = findCol([
    'fecha_evento',
    'fecha_hecho',
    'fecha_suceso',
    'fecha_desaparicion',
    'fecha_aprehension',
    'fecha_decomiso',
    'fecha',
    'date',
    'dia',
  ]);
  const timeCol = findCol(['hora_hecho', 'hora_suceso', 'hora', 'franja', 'time']);
  const monthCol = findCol(['mes', 'month']);
  const yearCol = findCol(['ano', 'anio', 'year']);

  const motivationCol = findCol(['motivacion', 'presunta_motivacion', 'motivo', 'movil', 'causa', 'razon']);
  const weaponCol = findCol([
    'tipo_arma',
    'arma_utilizada',
    'arma_decomisada',
    'nombre_objeto',
    'objeto',
    'arma',
    'armamento',
    'calibre',
    'medio_empleado',
    'indicio',
  ]);
  const mobilizationCol = findCol([
    'medio_movilizacion',
    'movilizacion',
    'modo_movilizacion',
    'medio_transporte',
    'vehiculo',
    'transporte',
  ]);
  const titleCol = findCol(
    ['modalidad', 'modus', 'presunta_infraccion', 'subtipo', 'tipo_muerte', 'delito', 'evento', 'titulo', 'tipo'],
    ['tipo_arma', 'tipo_de_arma']
  );
  const detailCol = findCol([
    'detalle',
    'observacion',
    'descripcion',
    'resumen',
    'circunstancia',
    'estado',
    'edad',
    'sexo',
    'victima',
    'aprehendido',
  ]);

  const dataRows = rows.slice(headerIdx + 1);
  const incidents: TacticalIncident[] = [];
  let totalRows = 0;
  let skippedCount = 0;

  dataRows.forEach((row, idx) => {
    if (!Array.isArray(row) || row.every((c) => c === undefined || c === null || String(c).trim() === '')) {
      return;
    }
    totalRows++;

    let lat: number | null = null;
    let lng: number | null = null;

    if (latCol >= 0 && lngCol >= 0) {
      lat = parseCoordinateNumber(row[latCol]);
      lng = parseCoordinateNumber(row[lngCol]);
      // Fix swapped lat/lng if someone put longitude first
      if (lat !== null && lng !== null && !isValidEcuadorLatLng(lat, lng) && isValidEcuadorLatLng(lng, lat)) {
        const tmp = lat;
        lat = lng;
        lng = tmp;
      }
    }

    if ((lat === null || lng === null) && combinedCol >= 0) {
      const pair = extractCombinedCoordinates(row[combinedCol]);
      if (pair) {
        lat = pair.lat;
        lng = pair.lng;
      }
    }

    // Fallback scan any cell in row for combined coordinate pair if no explicit lat/lng headers matched
    if (lat === null || lng === null) {
      for (const cell of row) {
        if (typeof cell === 'string' && (cell.includes(',') || cell.includes(';')) && cell.includes('-')) {
          const pair = extractCombinedCoordinates(cell);
          if (pair) {
            lat = pair.lat;
            lng = pair.lng;
            break;
          }
        }
      }
    }

    if (lat === null || lng === null || !isValidEcuadorLatLng(lat, lng)) {
      skippedCount++;
      return;
    }

    const rawProv = provCol >= 0 ? String(row[provCol] ?? '').trim() : '';
    const province = matchProvinceName(rawProv);
    const canton = cantonCol >= 0 ? String(row[cantonCol] ?? '').trim().slice(0, 100) : '';
    const sector = sectorCol >= 0 ? String(row[sectorCol] ?? '').trim().slice(0, 160) : '';
    const date = dateCol >= 0 ? formatExcelDateValue(row[dateCol]) : '';
    const time = timeCol >= 0 ? formatExcelTimeValue(row[timeCol]) : '';
    const month = monthCol >= 0 ? String(row[monthCol] ?? '').trim().toUpperCase().slice(0, 32) : '';
    const rawYear = yearCol >= 0 ? Number(row[yearCol]) : 2026;
    const year = Number.isFinite(rawYear) && rawYear >= 2020 && rawYear <= 2035 ? rawYear : 2026;

    const motivation = motivationCol >= 0 ? String(row[motivationCol] ?? '').trim().slice(0, 160) : '';
    const weapon = weaponCol >= 0 ? String(row[weaponCol] ?? '').trim().slice(0, 160) : '';
    const mobilization = mobilizationCol >= 0 ? String(row[mobilizationCol] ?? '').trim().slice(0, 160) : '';
    const modusOperandi = titleCol >= 0 ? String(row[titleCol] ?? '').trim().slice(0, 160) : '';

    const defaultLabel =
      category === 'homicidio'
        ? 'Homicidio Intencional'
        : category === 'desaparecidos'
          ? 'Persona Desaparecida'
          : category === 'aprehendidos'
            ? 'Persona Aprehendida'
            : 'Arma Ilícita Decomisada';

    const detailVal = detailCol >= 0 ? String(row[detailCol] ?? '').trim() : '';
    const title = (modusOperandi || `${defaultLabel} · ${canton || province}`).slice(0, 180);
    const detail = (
      detailVal ||
      [canton, sector, motivation, weapon, mobilization].filter(Boolean).join(' · ') ||
      'Registro georreferenciado'
    ).slice(0, 500);

    const safePrefix = filePrefix.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 30);
    const id = `${safePrefix}_${category}_${idx}_${Math.abs(Math.round(lat * 10000))}_${Math.abs(Math.round(lng * 10000))}`.slice(0, 120);

    incidents.push({
      id,
      category,
      province,
      canton,
      sector,
      date,
      time: time || undefined,
      month,
      year,
      lat,
      lng,
      title,
      detail,
      motivation: motivation || undefined,
      weapon: weapon || undefined,
      mobilization: mobilization || undefined,
      modusOperandi: modusOperandi || undefined,
      severity: getSeverityForCategory(category, `${title} ${weapon} ${detail}`),
    });
  });

  return {
    incidents,
    summary: {
      sheetName,
      category,
      totalRows,
      mappedCount: incidents.length,
      skippedCount,
    },
  };
}

function parseHtmlSheetTables(htmlText: string, fileName: string): { rows: any[][]; sheetName: string; framesetTabs: string[]; isFrameset: boolean } {
  // Detect Microsoft Excel frameset index file
  const tabMatches = Array.from(htmlText.matchAll(/c_rgszSh\[\d+\]\s*=\s*"([^"]+)"/g)).map((m) =>
    m[1].replace(/\u00a0/g, ' ').trim()
  );
  const isFrameset = htmlText.includes('<frameset') || htmlText.includes('Excel Workbook Frameset');
  if (isFrameset && !htmlText.includes('<table')) {
    return { rows: [], sheetName: fileName, framesetTabs: tabMatches, isFrameset: true };
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(htmlText, 'text/html');
  const tables = Array.from(doc.querySelectorAll('table'));
  let bestRows: any[][] = [];

  for (const table of tables) {
    const trs = Array.from(table.querySelectorAll('tr'));
    if (trs.length > bestRows.length) {
      bestRows = trs.map((tr) =>
        Array.from(tr.querySelectorAll('th, td')).map((cell) => cell.textContent?.trim() ?? '')
      );
    }
  }

  const titleFromDoc = doc.querySelector('title')?.textContent?.trim() || fileName.replace(/\.(htm|html)$/i, '');
  return { rows: bestRows, sheetName: titleFromDoc, framesetTabs: tabMatches, isFrameset: false };
}

export async function parseGeospatialFiles(files: File[]): Promise<GeospatialParseResult> {
  const allIncidents: TacticalIncident[] = [];
  const sheetSummaries: TacticalSheetSummary[] = [];
  const warnings: string[] = [];
  let isFramesetOnly = false;
  let detectedTabNames: string[] = [];

  for (const file of files) {
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.htm') || lower.endsWith('.html')) {
      const text = await file.text();
      const htmlParsed = parseHtmlSheetTables(text, file.name);
      if (htmlParsed.isFrameset) {
        isFramesetOnly = true;
        if (htmlParsed.framesetTabs.length > 0) {
          detectedTabNames = htmlParsed.framesetTabs;
        }
        warnings.push(
          `El archivo "${file.name}" es un índice de marcos HTML de Excel (${htmlParsed.framesetTabs.join(', ') || '4 hojas'}). Adjunta el archivo .xlsx original o los archivos sheet001.htm–sheet004.htm de la carpeta *_archivos/.`
        );
        continue;
      }
      const { incidents, summary } = parseRowsToIncidents(htmlParsed.rows, htmlParsed.sheetName, file.name);
      allIncidents.push(...incidents);
      sheetSummaries.push(summary);
    } else {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(new Uint8Array(buffer), { type: 'array' });
      workbook.SheetNames.forEach((sheetName) => {
        const ws = workbook.Sheets[sheetName];
        const rows = XLSX.utils.sheet_to_json(ws, { header: 1 }) as any[][];
        const { incidents, summary } = parseRowsToIncidents(rows, sheetName, file.name);
        allIncidents.push(...incidents);
        sheetSummaries.push(summary);
      });
    }
  }

  return {
    incidents: allIncidents,
    sheetSummaries,
    isFramesetOnly: isFramesetOnly && allIncidents.length === 0,
    detectedTabNames,
    warnings,
  };
}

export function downloadGeospatialTemplate(): void {
  const wb = XLSX.utils.book_new();

  const headers = [
    'Provincia',
    'Cantón',
    'Sector / Dirección',
    'Fecha',
    'Hora',
    'Mes',
    'Año',
    'Latitud',
    'Longitud',
    'Modalidad',
    'Motivación',
    'Tipo de Arma / Objeto',
    'Movilización',
    'Detalle',
  ];

  const sheets: Array<{ name: string; sample: any[] }> = [
    {
      name: 'INFORMACION HOMICIDIO MAPA DE C',
      sample: [
        'Guayas',
        'Guayaquil',
        'Suburbio Oeste / Av. Portete',
        '2026-10-14',
        '21:35',
        'OCTUBRE',
        2026,
        -2.2038,
        -79.9145,
        'Sicariato Selectivo',
        'Disputa Territorial GDO',
        'Arma de Fuego / Pistola 9mm',
        'Motocicleta',
        'Evento registrado en vía pública',
      ],
    },
    {
      name: 'PERSONAS DESAPARECIDAS',
      sample: [
        'Pichincha',
        'Quito',
        'Calderón / Panamericana Norte',
        '2026-10-12',
        '18:10',
        'OCTUBRE',
        2026,
        -0.0983,
        -78.4235,
        'Desaparición Involuntaria',
        'Por determinar / Investigación DINASED',
        'N/A',
        'A pie / Desconocido',
        'Último avistamiento reportado por familiares',
      ],
    },
    {
      name: 'APRENDIDOS',
      sample: [
        'Manabí',
        'Manta',
        'Tarqui / Zona Portuaria',
        '2026-10-16',
        '03:40',
        'OCTUBRE',
        2026,
        -0.9522,
        -80.7089,
        'Aprehensión en Flagrancia',
        'Tráfico ilícito / Extorsión',
        'Pistola Glock 9mm + Radio Comunicador',
        'Automóvil sin placas',
        'Operativo conjunto Bloque de Seguridad',
      ],
    },
    {
      name: 'ARMAS ILICITAS',
      sample: [
        'Los Ríos',
        'Babahoyo',
        'Sector El Salto',
        '2026-10-18',
        '05:15',
        'OCTUBRE',
        2026,
        -1.8019,
        -79.5346,
        'Allanamiento Táctico',
        'Acopio armado ilegal',
        'Fusil 5.56mm + 2 Alimentadoras',
        'Camioneta doble cabina',
        'Decomiso en vivienda durante operativo',
      ],
    },
  ];

  sheets.forEach((s) => {
    const ws = XLSX.utils.aoa_to_sheet([headers, s.sample]);
    XLSX.utils.book_append_sheet(wb, ws, s.name.slice(0, 31));
  });

  XLSX.writeFile(wb, 'Plantilla_Mapa_Calor_4Hojas_Ecuador_2026.xlsx');
}
