'use strict';

self.onmessage = async ({ data: file }) => {
  if (file.capture) {
    try {
      self.postMessage(importHar(await file.capture.text()));
    } catch (error) {
      self.postMessage({ message: error.message });
    }
    return;
  }
  try {
    const source = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
    const extension = file.name.split('.').pop().toLowerCase();
    const mode = extension === 'mjs' ? 'module' : extension === 'cjs' ? 'commonjs' : undefined;
    const analysis = analyze(source, mode);
    self.postMessage({ file: file.name, review: analysis.prototype_writes, fetch_arguments: analysis.endpoints });
  } catch (error) {
    self.postMessage({ file: file.name, message: error.message });
  }
};
