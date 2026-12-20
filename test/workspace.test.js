'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { analyze } = require('../src/ast-parser');
const { page, output } = require('../ui/build');

test('the offline workspace matches the current interface and parser', () => {
  const artifact = fs.readFileSync(output, 'utf8').replace(/\r\n/g, '\n');
  assert.equal(artifact, page, 'Rebuild the offline page with npm run ui');
});

test('the bundled worker uses CLI results and returns per-file errors', async () => {
  const encoded = page.match(/id="worker-source">([^<]+)<\/script>/)[1];
  const source = Buffer.from(encoded, 'base64').toString('utf8');
  let result;
  const context = vm.createContext({ TextDecoder, postMessage: message => { result = message; } });
  context.self = context;
  vm.runInContext(source, context);
  const js = 'fetch("/profile"); config.constructor.prototype.theme = 1;';
  await context.onmessage({ data: new File([js], 'app.mjs') });
  const cli = analyze(js, 'module');
  assert.deepEqual(JSON.parse(JSON.stringify(result)), {
    file: 'app.mjs', review: cli.prototype_writes, fetch_arguments: cli.endpoints
  });
  await context.onmessage({ data: new File(['const ='], 'invalid.js') });
  assert.equal(result.file, 'invalid.js');
  assert.match(result.message, /unexpected/i);
  await context.onmessage({ data: new File([Uint8Array.of(0xff)], 'encoding.cjs') });
  assert.match(result.message, /encoded|encoding/i);
});
