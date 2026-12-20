'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { importHar } = require('../ui/har');

test('capture imports decoded scripts and accounts for duplicate and unavailable bodies', async () => {
  const entry = content => ({
    request: { url: 'https://example.invalid/app.mjs?key=private', cookies: [{ value: 'private' }] },
    response: { content }
  });
  const body = 'fetch("/local");';
  const entries = [
    entry({ text: body }),
    entry({ text: Buffer.from(body).toString('base64'), encoding: 'base64' }),
    entry({}), entry({ text: '%', encoding: 'base64' }),
    { response: { content: { mimeType: 'application/javascript', text: '' } } },
    { response: { content: { mimeType: 'image/png' } } }
  ];
  const result = importHar(JSON.stringify({ log: { entries } }));
  assert.deepEqual(result.records.map(record => record.status),
    ['Imported', 'Duplicate of #1 app.mjs', 'Missing body', 'Unreadable body', 'Imported']);
  assert.deepEqual(await Promise.all(result.scripts.map(file => file.text())), [body, '']);
  assert.doesNotMatch(JSON.stringify(result.records), /private/);
});

test('invalid captures report an error without echoing capture contents', () => {
  assert.throws(() => importHar('private string'), { message: 'The capture is not valid JSON.' });
  assert.throws(() => importHar('{}'), /entries array/);
});
