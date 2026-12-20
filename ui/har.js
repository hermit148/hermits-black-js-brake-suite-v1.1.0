'use strict';

function importHar(text) {
  let capture;
  try {
    capture = JSON.parse(text);
  } catch {
    throw new Error('The capture is not valid JSON.');
  }
  if (!Array.isArray(capture?.log?.entries)) throw new Error('Expected a HAR log with an entries array.');

  const scripts = [];
  const records = [];
  const seen = new Map();
  for (const [index, entry] of capture.log.entries.entries()) {
    let path = '';
    try { path = new URL(entry?.request?.url).pathname; } catch {}
    const content = entry?.response?.content;
    const mime = String(content?.mimeType ?? '').split(';')[0].trim().toLowerCase();
    const scriptType = /^(application|text)\/(x-)?(java|ecma)script$/.test(mime);
    if (!scriptType && entry?._resourceType !== 'script' && !/\.(?:mjs|cjs|js)$/i.test(path)) continue;
    const basename = path.split('/').pop() || 'script';
    const label = '#' + (index + 1) + ' ' + basename;
    let status;
    if (typeof content?.text !== 'string') status = 'Missing body';
    else if (mime === 'text/html' || mime === 'application/json') status = 'Non-script response';
    else if (content.encoding && content.encoding !== 'base64') status = 'Unsupported encoding';
    else {
      let source = content.text;
      if (content.encoding === 'base64') {
        try {
          const bytes = Uint8Array.from(atob(source), c => c.charCodeAt(0));
          source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        } catch { status = 'Unreadable body'; }
      }
      if (!status && seen.has(source)) status = 'Duplicate of ' + seen.get(source);
      if (!status) {
        seen.set(source, label);
        scripts.push(new File([source], label));
        status = 'Imported';
      }
    }
    records.push({ label, status });
  }
  return { scripts, records };
}

if (typeof module !== 'undefined') module.exports = { importHar };
