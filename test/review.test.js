'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { analyze } = require('../src/ast-parser');
const { productName, version } = require('../package.json');
const cli = path.resolve(__dirname, '../src/cli.js');

test('ordinary copies, comments, strings, and prototype reads produce no finding', () => {
  const source = [
    'Object.assign({}, config); const copy = {...data}; _.merge({}, options);',
    '$.extend(true, {}, options); angular.merge({}, options);',
    'const message = "obj.__proto__.theme = 1"; // obj.__proto__.theme = 1',
    'const proto = obj["__proto__"]; obj.constructor.prototype === proto;',
    'const label = /constructor.prototype/;'
  ].join('\n');
  assert.deepEqual(analyze(source).prototype_writes, []);
});

test('each explicit write has one review item and its own location', () => {
  const result = analyze('const obj = {};\nobj["__proto__"].theme = 1; obj.constructor.prototype.theme++;');
  assert.deepEqual(result.prototype_writes.map(f => [f.line, f.column, f.severity]),
    [[2, 1, 'info'], [2, 29, 'info']]);
});

test('fetch inventory excludes selectors, imports and unknown string fragments', () => {
  const source = [
    'document.querySelector(".menu"); import("./menu.js");',
    'const base = "/api"; fetch(base + "/menu");',
    'fetch(base + unknown); fetch(`/api/${unknown}`);',
    'function nested(base) { fetch(base + "/other"); }',
    'window.fetch?.("/menu"); client[fetch]("/unused");'
  ].join('\n');
  const result = analyze(source);
  assert.deepEqual(result.endpoints.map(x => [x.original, x.line]), [['/api/menu', 2], ['/menu', 5]]);
  assert.deepEqual(result.dynamic_imports, ['./menu.js']);
});

test('commonjs and ES modules parse, and malformed input reports an error', () => {
  assert.equal(analyze('return fetch("./config.json")', 'commonjs').endpoints.length, 1);
  assert.equal(analyze('export const enabled = true;', 'module').variables[0].value, true);
  assert.throws(() => analyze('const = ;'), SyntaxError);
});

test('CLI keeps valid files, accounts for errors, and ignores repeated file arguments', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hermits-review-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const good = path.join(dir, 'valid file.mjs');
  const bad = path.join(dir, 'broken.cjs');
  fs.writeFileSync(good, 'throw Error("analysis executed source"); fetch("/hello");');
  fs.writeFileSync(bad, 'const =');
  const run = spawnSync(process.execPath, [cli, '--json', good, bad, good, path.join(dir, 'absent.js')], { encoding: 'utf8' });
  assert.equal(run.status, 1);
  const report = JSON.parse(run.stdout);
  assert.equal(report.tool, 'Hermits Black JS Brake Suite');
  assert.equal(report.version, version);
  assert.equal(report.files.length, 1);
  assert.equal(report.files[0].fetch_arguments[0].original, '/hello');
  assert.equal(report.errors.length, 2);
});

test('help, invalid options and a successful local review use distinct exit statuses', () => {
  const run = args => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
  assert.match(run(['--help']).stdout, /Hermits Black JS Brake Suite/);
  assert.equal(run(['--version']).stdout.trim(), productName + ' v' + version);
  assert.equal(run([]).status, 2);
  assert.equal(run(['--invalid']).status, 2);
  const clean = run(['--json', __filename]);
  assert.equal(clean.status, 0);
  assert.deepEqual(JSON.parse(clean.stdout).errors, []);
});
