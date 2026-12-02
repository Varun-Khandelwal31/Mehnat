import { jsPDF } from 'jspdf';

/**
 * Generates a readable multi-line PDF blob from statement text.
 * Uses browser 2D canvas rendering when available so Hindi (Devanagari) and ₹ glyphs
 * render crisply without needing external font downloads offline.
 */
export function buildStatementPdfBlob(title: string, statementText: string): Blob {
  const lines = statementText.split('\n');
  const canvas =
    typeof document !== 'undefined' ? document.createElement('canvas') : null;
  const ctx = canvas?.getContext('2d') ?? null;

  if (!canvas || !ctx) {
    const doc = new jsPDF({ unit: 'pt', format: 'a4' });
    doc.setFontSize(14);
    doc.text(title.replace(/[^\x20-\x7E]/g, ''), 40, 48);
    doc.setFontSize(10);
    const asciiLines = lines.map((l) => l.replace(/[^\x20-\x7E]/g, ' ').trim());
    doc.text(asciiLines, 40, 80, { maxWidth: 515 });
    return doc.output('blob');
  }

  const pageWidth = 1190;
  const pageHeight = 1684;
  const marginX = 72;
  const topY = 92;
  const bottomLimit = pageHeight - 90;
  const lineHeight = 34;

  canvas.width = pageWidth;
  canvas.height = pageHeight;

  const drawHeader = (pageNum: number) => {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, pageWidth, pageHeight);

    ctx.fillStyle = '#0F5C5C';
    ctx.fillRect(0, 0, pageWidth, 16);

    ctx.fillStyle = '#0F5C5C';
    ctx.font = '700 32px "Noto Sans Devanagari", system-ui, sans-serif';
    ctx.fillText(title, marginX, 66);

    ctx.fillStyle = '#556060';
    ctx.font = '500 20px system-ui, sans-serif';
    ctx.fillText(`Page ${pageNum}`, pageWidth - marginX - 90, 66);

    ctx.strokeStyle = '#DCD3C4';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(marginX, 86);
    ctx.lineTo(pageWidth - marginX, 86);
    ctx.stroke();
  };

  const wrapLine = (text: string, maxWidth: number): string[] => {
    if (!text) return [''];
    const words = text.split(' ');
    const out: string[] = [];
    let current = '';
    for (const w of words) {
      const candidate = current ? `${current} ${w}` : w;
      if (ctx.measureText(candidate).width > maxWidth && current) {
        out.push(current);
        current = w;
      } else {
        current = candidate;
      }
    }
    if (current) out.push(current);
    return out;
  };

  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  let pageNum = 1;
  drawHeader(pageNum);

  let y = topY + 34;
  ctx.font = '400 23px "Noto Sans Devanagari", system-ui, sans-serif';
  ctx.fillStyle = '#1A2424';

  for (const rawLine of lines) {
    const isHeading = rawLine.startsWith('---') || rawLine.startsWith('मेहनत') || rawLine.startsWith('Mehnat');
    ctx.font = isHeading
      ? '700 24px "Noto Sans Devanagari", system-ui, sans-serif'
      : '400 22px "Noto Sans Devanagari", system-ui, sans-serif';
    ctx.fillStyle = isHeading ? '#0F5C5C' : '#1A2424';

    const wrapped = wrapLine(rawLine, pageWidth - marginX * 2);
    for (const segment of wrapped) {
      if (y > bottomLimit) {
        const imgData = canvas.toDataURL('image/png');
        doc.addImage(imgData, 'PNG', 0, 0, 595.28, 841.89);
        doc.addPage();
        pageNum += 1;
        drawHeader(pageNum);
        y = topY + 34;
      }
      ctx.fillText(segment, marginX, y);
      y += lineHeight;
    }
  }

  const finalImg = canvas.toDataURL('image/png');
  doc.addImage(finalImg, 'PNG', 0, 0, 595.28, 841.89);
  return doc.output('blob');
}
