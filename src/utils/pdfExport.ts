import { jsPDF } from 'jspdf';
import { MonthData } from '../types/crime';
import { MESES_LABEL } from '../data/initialDb';

interface ExportResumenPdfParams {
  monthData: MonthData;
  currentYear: number;
  currentMonth: string;
  selectedProvince: string;
  previousMonthData?: {
    label: string;
    grand: {
      robo: number;
      secuestro: number;
      asesinato: number;
      extorsion: number;
      secuestroExt?: number;
      total: number;
    };
  } | null;
  donutCanvas: HTMLCanvasElement | null;
  trendCanvas: HTMLCanvasElement | null;
}

function canvasToWhiteBgPng(canvas: HTMLCanvasElement | null): string | null {
  if (!canvas || canvas.width === 0 || canvas.height === 0) return null;
  const exportCanvas = document.createElement('canvas');
  exportCanvas.width = canvas.width;
  exportCanvas.height = canvas.height;
  const ctx = exportCanvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, exportCanvas.width, exportCanvas.height);
  ctx.drawImage(canvas, 0, 0);
  return exportCanvas.toDataURL('image/png', 1.0);
}

function formatVariation(curr: number, prev?: number, prevLabel?: string): string {
  if (prev === undefined || !prevLabel) return 'Línea base';
  const diff = curr - prev;
  const pct = prev > 0 ? (diff / prev) * 100 : 0;
  if (diff === 0) return `0.0% vs ${prevLabel}`;
  const sign = diff > 0 ? '+' : '-';
  return `${sign}${Math.abs(pct).toFixed(1)}% (${diff > 0 ? '+' : ''}${diff.toLocaleString('es-EC')}) vs ${prevLabel}`;
}

export function exportResumenToPdf({
  monthData,
  currentYear,
  currentMonth,
  selectedProvince,
  previousMonthData,
  donutCanvas,
  trendCanvas,
}: ExportResumenPdfParams): string {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 210mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 297mm
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;

  const monthLabel = MESES_LABEL[currentMonth] || currentMonth;
  const scopeLabel = selectedProvince === 'all' ? 'Nacional (24 Provincias)' : `Provincia: ${selectedProvince}`;
  const generatedAt = new Date().toLocaleString('es-EC', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });

  // 1. Institutional Top Header Banner
  doc.setFillColor(15, 23, 42); // Slate 900
  doc.rect(0, 0, pageWidth, 32, 'F');

  // Thin Ecuador Tricolor Accent Strip
  doc.setFillColor(255, 209, 0);
  doc.rect(0, 32, pageWidth * 0.5, 1.5, 'F');
  doc.setFillColor(0, 90, 181);
  doc.rect(pageWidth * 0.5, 32, pageWidth * 0.25, 1.5, 'F');
  doc.setFillColor(218, 18, 26);
  doc.rect(pageWidth * 0.75, 32, pageWidth * 0.25, 1.5, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('DIRECCIÓN NACIONAL DE SEGURIDAD · JMAC SECURITY', margin, 13);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(148, 163, 184);
  doc.text('INFORME EJECUTIVO DE ANALÍTICA CRIMINAL E INTELIGENCIA TERRITORIAL', margin, 20);

  doc.setFontSize(8);
  doc.setTextColor(203, 213, 225);
  doc.text(`Período: ${monthLabel} ${currentYear}   |   Ámbito: ${scopeLabel}   |   Emisión: ${generatedAt}`, margin, 27);

  // 2. KPI Summary Section
  let y = 41;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('1. RESUMEN DE TOTALES DEL PERÍODO', margin, y);
  y += 3;

  const grand = monthData.grand;
  const tot = grand.total || 1;
  const secTotal = grand.secuestro + (grand.secuestroExt || 0);
  const prevGrand = previousMonthData?.grand;
  const prevSecTotal = prevGrand ? prevGrand.secuestro + (prevGrand.secuestroExt || 0) : undefined;

  const kpis = [
    {
      label: 'TOTAL NDD',
      value: grand.total.toLocaleString('es-EC'),
      sub: formatVariation(grand.total, prevGrand?.total, previousMonthData?.label),
      color: [15, 23, 42] as [number, number, number],
      bg: [241, 245, 249] as [number, number, number],
    },
    {
      label: 'ROBOS',
      value: grand.robo.toLocaleString('es-EC'),
      sub: `${((grand.robo / tot) * 100).toFixed(1)}% · ${formatVariation(grand.robo, prevGrand?.robo, previousMonthData?.label)}`,
      color: [37, 99, 235] as [number, number, number],
      bg: [239, 246, 255] as [number, number, number],
    },
    {
      label: 'EXTORSIÓN',
      value: grand.extorsion.toLocaleString('es-EC'),
      sub: `${((grand.extorsion / tot) * 100).toFixed(1)}% · ${formatVariation(grand.extorsion, prevGrand?.extorsion, previousMonthData?.label)}`,
      color: [217, 119, 6] as [number, number, number],
      bg: [255, 251, 235] as [number, number, number],
    },
    {
      label: 'ASESINATOS',
      value: grand.asesinato.toLocaleString('es-EC'),
      sub: `${((grand.asesinato / tot) * 100).toFixed(1)}% · ${formatVariation(grand.asesinato, prevGrand?.asesinato, previousMonthData?.label)}`,
      color: [220, 38, 38] as [number, number, number],
      bg: [254, 242, 242] as [number, number, number],
    },
    {
      label: 'SECUESTROS',
      value: secTotal.toLocaleString('es-EC'),
      sub: `${((secTotal / tot) * 100).toFixed(1)}% · ${formatVariation(secTotal, prevSecTotal, previousMonthData?.label)}`,
      color: [13, 148, 136] as [number, number, number],
      bg: [240, 253, 250] as [number, number, number],
    },
  ];

  const cardGap = 2.5;
  const cardWidth = (contentWidth - cardGap * 4) / 5;
  const cardHeight = 23;

  kpis.forEach((kpi, idx) => {
    const x = margin + idx * (cardWidth + cardGap);
    doc.setFillColor(...kpi.bg);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(x, y, cardWidth, cardHeight, 2, 2, 'FD');

    doc.setFillColor(...kpi.color);
    doc.rect(x, y, cardWidth, 1.5, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(71, 85, 105);
    doc.text(kpi.label, x + 2.5, y + 6);

    doc.setFontSize(13);
    doc.setTextColor(...kpi.color);
    doc.text(kpi.value, x + 2.5, y + 13.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.7);
    doc.setTextColor(71, 85, 105);
    const wrappedSub = doc.splitTextToSize(kpi.sub, cardWidth - 4);
    doc.text(wrappedSub.slice(0, 2), x + 2.5, y + 18);
  });

  y += cardHeight + 9;

  // 3. Charts Section (Live Canvas Snapshots)
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text(`2. VISUALIZACIÓN GRÁFICA · ${monthLabel.toUpperCase()} ${currentYear}`, margin, y);
  y += 3;

  const donutImg = canvasToWhiteBgPng(donutCanvas);
  const trendImg = canvasToWhiteBgPng(trendCanvas);

  const chartBoxHeight = 68;
  const leftBoxW = contentWidth * 0.42;
  const rightBoxW = contentWidth * 0.56;
  const rightBoxX = margin + leftBoxW + contentWidth * 0.02;

  // Left chart box: Donut
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, y, leftBoxW, chartBoxHeight, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(30, 41, 59);
  doc.text('Distribución Porcentual por Tipología', margin + 3.5, y + 6);

  if (donutImg && donutCanvas) {
    const maxImgW = leftBoxW - 7;
    const maxImgH = chartBoxHeight - 12;
    const aspect = donutCanvas.width / donutCanvas.height;
    let drawW = maxImgW;
    let drawH = drawW / aspect;
    if (drawH > maxImgH) {
      drawH = maxImgH;
      drawW = drawH * aspect;
    }
    const imgX = margin + (leftBoxW - drawW) / 2;
    const imgY = y + 9 + (maxImgH - drawH) / 2;
    doc.addImage(donutImg, 'PNG', imgX, imgY, drawW, drawH);
  } else {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text('Gráfico no disponible', margin + 6, y + 32);
  }

  // Right chart box: Trend
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(rightBoxX, y, rightBoxW, chartBoxHeight, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(30, 41, 59);
  doc.text(`Tendencia Mensual ${currentYear}`, rightBoxX + 3.5, y + 6);

  if (trendImg && trendCanvas) {
    const maxImgW = rightBoxW - 7;
    const maxImgH = chartBoxHeight - 12;
    const aspect = trendCanvas.width / trendCanvas.height;
    let drawW = maxImgW;
    let drawH = drawW / aspect;
    if (drawH > maxImgH) {
      drawH = maxImgH;
      drawW = drawH * aspect;
    }
    const imgX = rightBoxX + (rightBoxW - drawW) / 2;
    const imgY = y + 9 + (maxImgH - drawH) / 2;
    doc.addImage(trendImg, 'PNG', imgX, imgY, drawW, drawH);
  } else {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text('Gráfico no disponible', rightBoxX + 6, y + 32);
  }

  y += chartBoxHeight + 9;

  // 4. Top Provinces Breakdown Table
  const sortedProvs = [...monthData.provincias].sort((a, b) => b.total - a.total);
  const tableRows = selectedProvince === 'all' ? sortedProvs.slice(0, 10) : sortedProvs;

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text(
    selectedProvince === 'all'
      ? `3. CONCENTRACIÓN GEOGRÁFICA — TOP ${tableRows.length} PROVINCIAS`
      : `3. DESGLOSE PROVINCIAL — ${selectedProvince.toUpperCase()}`,
    margin,
    y
  );
  y += 3.5;

  const colWidths = [10, 42, 24, 24, 24, 24, 20, 14]; // total = 182mm = contentWidth
  const headers = ['#', 'Provincia', 'Robos', 'Extorsión', 'Asesinatos', 'Secuestros', 'Total NDD', '% País'];

  doc.setFillColor(30, 41, 59);
  doc.rect(margin, y, contentWidth, 7.5, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);

  let cx = margin;
  headers.forEach((h, i) => {
    const alignRight = i >= 2;
    doc.text(h, alignRight ? cx + colWidths[i] - 2 : cx + 2, y + 5, {
      align: alignRight ? 'right' : 'left',
    });
    cx += colWidths[i];
  });
  y += 7.5;

  tableRows.forEach((prov, idx) => {
    const rowH = 6.8;
    if (idx % 2 === 0) {
      doc.setFillColor(248, 250, 252);
    } else {
      doc.setFillColor(255, 255, 255);
    }
    doc.setDrawColor(226, 232, 240);
    doc.rect(margin, y, contentWidth, rowH, 'FD');

    const provSec = prov.secuestro + (prov.secuestroExt || 0);
    const pct = ((prov.total / tot) * 100).toFixed(1) + '%';
    const vals = [
      String(idx + 1).padStart(2, '0'),
      prov.name,
      prov.robo.toLocaleString('es-EC'),
      prov.extorsion.toLocaleString('es-EC'),
      prov.asesinato.toLocaleString('es-EC'),
      provSec.toLocaleString('es-EC'),
      prov.total.toLocaleString('es-EC'),
      pct,
    ];

    cx = margin;
    vals.forEach((val, i) => {
      const alignRight = i >= 2;
      doc.setFont('helvetica', i === 1 || i === 6 ? 'bold' : 'normal');
      if (i === 4) doc.setTextColor(190, 18, 60);
      else if (i === 3) doc.setTextColor(180, 83, 9);
      else doc.setTextColor(15, 23, 42);

      doc.setFontSize(7.5);
      doc.text(val, alignRight ? cx + colWidths[i] - 2 : cx + 2, y + 4.7, {
        align: alignRight ? 'right' : 'left',
      });
      cx += colWidths[i];
    });
    y += rowH;
  });

  // 5. Operational Notes Box
  y += 6;
  if (y < pageHeight - 36) {
    doc.setFillColor(239, 246, 255);
    doc.setDrawColor(147, 197, 253);
    doc.roundedRect(margin, y, contentWidth, 20, 2, 2, 'FD');
    doc.setFillColor(37, 99, 235);
    doc.rect(margin, y, 2, 20, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(30, 58, 138);
    doc.text('SÍNTESIS OPERATIVA DE INTELIGENCIA', margin + 5, y + 5.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(51, 65, 85);
    const noteText =
      monthData.notes ||
      `En ${monthLabel} ${currentYear} (${scopeLabel}) se consolidaron ${grand.total.toLocaleString('es-EC')} Noticias de Delito: ${grand.robo.toLocaleString('es-EC')} robos, ${grand.extorsion.toLocaleString('es-EC')} extorsiones, ${grand.asesinato.toLocaleString('es-EC')} asesinatos y ${secTotal.toLocaleString('es-EC')} secuestros.`;
    const wrappedNote = doc.splitTextToSize(noteText, contentWidth - 10);
    doc.text(wrappedNote.slice(0, 3), margin + 5, y + 10.5);
  }

  // 6. Footer
  doc.setDrawColor(203, 213, 225);
  doc.line(margin, pageHeight - 13, pageWidth - margin, pageHeight - 13);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(100, 116, 139);
  doc.text(
    'JMAC Security · Plataforma de Analítica Criminal e Inteligencia Territorial (SIAF / FGE / OECO)',
    margin,
    pageHeight - 8
  );
  doc.text('Uso Institucional · Confidencial | Pág. 1/1', pageWidth - margin, pageHeight - 8, {
    align: 'right',
  });

  const safeSlug = monthLabel.toLowerCase().replace(/[^a-z0-9]/gi, '_');
  const fileName = `Informe_Resumen_JMAC_${safeSlug}_${currentYear}.pdf`;
  doc.save(fileName);
  return fileName;
}
