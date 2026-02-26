const { PDFDocument } = require('pdf-lib');

async function buildPdf(screenshotBuffers) {
  const pdfDoc = await PDFDocument.create();

  for (const pngBuffer of screenshotBuffers) {
    const image = await pdfDoc.embedPng(pngBuffer);
    // Size each PDF page to the actual image dimensions (slide-sized, not A4)
    const { width, height } = image.scale(1);
    const page = pdfDoc.addPage([width, height]);
    page.drawImage(image, { x: 0, y: 0, width, height });
  }

  const pdfBytes = await pdfDoc.save();
  return Buffer.from(pdfBytes);
}

module.exports = { buildPdf };
