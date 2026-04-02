const fs = require('fs');
const path = require('path');
const pdf = require('pdf-parse');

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
