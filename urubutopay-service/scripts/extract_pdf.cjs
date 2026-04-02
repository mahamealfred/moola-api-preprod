const fs = require('fs');
const path = require('path');
const pdfModule = require('pdf-parse');
console.error('pdfModule keys:', Object.keys(pdfModule));
console.error('pdfModule type:', typeof pdfModule);
console.error('pdfModule.default type:', pdfModule && pdfModule.default ? typeof pdfModule.default : 'none');
const pdf = pdfModule && pdfModule.default ? pdfModule.default : pdfModule;

const arg = process.argv[2];
const defaultPath = path.join(__dirname, '..', 'UrubutoPay Integration Guides - Latest (1).pdf');
const filePath = arg ? path.resolve(arg) : defaultPath;

if (!fs.existsSync(filePath)) {
  console.error('PDF not found:', filePath);
  process.exit(2);
}

const dataBuffer = fs.readFileSync(filePath);

pdf(dataBuffer).then(function(data) {
  process.stdout.write(data.text);
}).catch(err => {
  console.error('Error parsing PDF:', err);
  process.exit(1);
});
