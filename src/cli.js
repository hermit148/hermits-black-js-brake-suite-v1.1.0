#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { analyze } = require('./ast-parser');

const { productName: name, name: command, version, author, authorGitHub } = require('../package.json');
const credit = { name: author.name, portfolio: author.url, github: authorGitHub };
const help = `${name} v${version}
Usage: ${command} [--json] [--] FILE ...
       ${command} --version

Review local JavaScript files for prototype property writes and list static fetch arguments.
By ${author.name}
${author.url}
${authorGitHub}

Locations use one-based lines and columns. Exit code 1 indicates an incomplete review.
`;

function main(args) {
  const files = [];
  let json = false;
  let positional = false;
  for (const arg of args) {
    if (!positional && arg === '--') positional = true;
    else if (!positional && arg === '--json') json = true;
    else if (!positional && ['--version', '-v'].includes(arg)) {
      console.log(`${name} v${version}`);
      return 0;
    } else if (!positional && ['--help', '-h'].includes(arg)) {
      process.stdout.write(help);
      return 0;
    } else if (!positional && arg.startsWith('-')) {
      console.error(`Unknown option: ${arg}\n${help}`);
      return 2;
    } else files.push(arg);
  }
  if (!files.length) {
    process.stderr.write(help);
    return 2;
  }

  const report = { tool: name, version, author: credit, files: [], errors: [] };
  const seen = new Set();
  for (const file of files) {
    try {
      const absolute = fs.realpathSync(file);
      if (seen.has(absolute)) continue;
      seen.add(absolute);
      const ext = path.extname(file).toLowerCase();
      const mode = ext === '.mjs' ? 'module' : ext === '.cjs' ? 'commonjs' : undefined;
      const source = new TextDecoder('utf-8', { fatal: true }).decode(fs.readFileSync(absolute));
      const result = analyze(source, mode);
      report.files.push({ file, review: result.prototype_writes, fetch_arguments: result.endpoints });
    } catch (error) {
      report.errors.push({ file, message: error.message });
    }
  }

  if (json) console.log(JSON.stringify(report, null, 2));
  else {
    console.log(`${name} v${version}`);
    console.log(`By ${author.name}`);
    for (const item of report.files) {
      console.log(`\n${item.file} — ${item.review.length} writes to review, ${item.fetch_arguments.length} static fetch arguments`);
      for (const hit of item.review) console.log(`  ${hit.line}:${hit.column}  ${hit.title}  ${hit.snippet}`);
      for (const arg of item.fetch_arguments) console.log(`  ${arg.line}:${arg.column}  fetch  ${arg.original}`);
    }
    for (const err of report.errors) console.error(`${err.file}: ${err.message}`);
  }
  return report.errors.length ? 1 : 0;
}

process.exitCode = main(process.argv.slice(2));
