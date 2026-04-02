const fs = require('fs');
const path = require('path');
// `pdfjs-dist` ships as ESM; import it dynamically below inside the async IIFE.

const arg = process.argv[2];
const defaultPath = path.join(__dirname, '..', 'UrubutoPay Integration Guides - Latest (1).pdf');
const filePath = arg ? path.resolve(arg) : defaultPath;

if (!fs.existsSync(filePath)) {
  console.error('PDF not found:', filePath);
  process.exit(2);
}

(async () => {
  try {
    const pdfjsModule = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const pdfjsLib = pdfjsModule && pdfjsModule.default ? pdfjsModule.default : pdfjsModule;
    const data = new Uint8Array(fs.readFileSync(filePath));
    const loadingTask = pdfjsLib.getDocument({ data });
    const pdf = await loadingTask.promise;
    let fullText = '';
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      const strings = content.items.map(item => item.str);
      fullText += strings.join(' ') + '\n\n';
    }
    process.stdout.write(fullText);
  } catch (err) {
    console.error('Error extracting PDF:', err);
    process.exit(1);
  }
})();
