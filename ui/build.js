'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { productName, name, version, author, authorGitHub } = require('../package.json');

const read = file => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const worker = [
  read(require.resolve('acorn')),
  read(path.join(__dirname, '../src/ast-parser.js')).replace(/^#![^\n]*\n/, ''),
  read(path.join(__dirname, 'har.js')),
  read(path.join(__dirname, 'worker.js'))
].join('\n;\n');
const assets = {
  AUTHOR: author.name,
  PORTFOLIO: author.url,
  GITHUB: authorGitHub,
  PRODUCT_NAME: productName,
  PACKAGE_NAME: name,
  VERSION: version,
  STYLES: read(path.join(__dirname, 'style.css')),
  WORKER: Buffer.from(worker).toString('base64'),
  SCRIPT: read(path.join(__dirname, 'app.js')),
  LICENSE: read(path.join(path.dirname(require.resolve('acorn')), '../LICENSE'))
};
const output = path.join(__dirname, '../hermits-review.html');
const page = read(path.join(__dirname, 'page.html')).replace(/\{\{([A-Z_]+)\}\}/g, (_, key) => {
  if (!Object.hasOwn(assets, key)) throw new Error('Unknown template field ' + key);
  return assets[key];
});
module.exports = { page, output };
if (require.main === module) {
  fs.writeFileSync(output, page);
  console.log('Open the review workspace in your browser:\n' + pathToFileURL(output).href);
}
