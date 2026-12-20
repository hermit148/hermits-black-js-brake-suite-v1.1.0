'use strict';

const $ = id => document.getElementById(id);
const files = [];
const rows = { review: [], fetch_arguments: [], errors: [] };
const pageSize = 25;
let view = 'review';
let page = 0;
let worker = null;
let workerUrl = '';
let current = null;
let paused = false;
let fault = '';
let importing = false;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function renderOutput() {
  for (const button of document.querySelectorAll('[data-view]')) {
    button.setAttribute('aria-pressed', String(button.dataset.view === view));
    button.querySelector('span').textContent = rows[button.dataset.view].length;
  }
  const values = rows[view];
  const pages = Math.ceil(values.length / pageSize);
  page = Math.max(0, Math.min(page, pages - 1));
  const output = $('results');
  output.replaceChildren();
  if (!values.length) {
    const empty = element('div', undefined, 'empty');
    const icon = element('span', undefined, 'empty-symbol');
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = '<svg class="icon"><use href="#stack"/></svg>';
    const copy = element('div');
    const attempted = files.some(entry => entry.result);
    const reviewed = files.some(entry => entry.state === 'Reviewed');
    let title = 'No review output yet';
    let detail = files.length ? 'Run the review to see results.' : 'Select source files and run a review to see results.';
    if (attempted || current) {
      const titles = { review: 'No prototype writes reported', fetch_arguments: 'No static fetch arguments reported', errors: 'No file errors reported' };
      title = titles[view];
      detail = current ? 'Results update as each file finishes.' : 'Based on the files processed so far.';
      if (!reviewed && attempted && view !== 'errors') detail = 'No file completed successfully. Check the Errors category.';
    }
    copy.append(element('strong', title), element('p', detail));
    empty.append(icon, copy);
    output.append(empty);
  } else {
    for (const { file, item } of values.slice(page * pageSize, (page + 1) * pageSize)) {
      const entry = element('article', undefined, 'item');
      if (view === 'errors') {
        entry.append(element('strong', file), element('p', item.message));
      } else {
        entry.append(element('strong', view === 'review' ? item.title : 'Static fetch argument'),
          element('code', view === 'review' ? item.snippet : item.original),
          element('small', file + ' · Line ' + item.line + ', column ' + item.column));
        if (view === 'review') entry.append(element('p', item.description));
      }
      output.append(entry);
    }
  }
  $('pages').hidden = pages < 2;
  $('page').textContent = (page + 1) + ' / ' + pages;
  $('prev').disabled = page === 0;
  $('next').disabled = page + 1 >= pages;
}

function render() {
  const total = files.length;
  const queued = files.filter(entry => entry.state === 'Queued').length;
  const failed = rows.errors.length;
  const reviewed = total - queued - failed - Number(Boolean(current));
  const done = reviewed + failed;
  let phase = 'Idle', detail = 'Waiting for source files.', tone = 'idle';
  if (importing) {
    phase = 'Importing'; detail = 'Reading the local browser capture.'; tone = 'active';
  } else if (fault) {
    phase = 'Interrupted'; detail = fault; tone = 'error';
  } else if (current) {
    phase = 'Reviewing'; detail = current.file.name; tone = 'active';
  } else if (queued) {
    phase = paused ? 'Stopped' : 'Ready';
    detail = paused ? 'Unfinished files are queued. Resume when ready.' : 'Source files are ready for review.';
  } else if (total) {
    phase = failed ? (reviewed ? 'Partial review' : 'Review failed') : 'Complete';
    detail = failed ? 'Open Errors to inspect the affected files.' : 'All selected files were reviewed.';
    tone = failed ? 'error' : 'done';
  }
  $('phase').textContent = phase;
  $('detail').textContent = detail;
  document.querySelector('.status-panel').dataset.tone = tone;
  $('pending').textContent = queued;
  $('passed').textContent = reviewed;
  $('failed').textContent = failed;
  $('fraction').textContent = done + ' / ' + total;
  $('progress').max = total || 1;
  $('progress').value = done;
  $('progress').setAttribute('aria-valuetext', done + ' of ' + total + ' files processed');
  $('selection').textContent = total ? total + (total === 1 ? ' file selected' : ' files selected') : 'No files selected';
  $('run').hidden = Boolean(worker);
  $('run').disabled = importing || !queued;
  $('run').querySelector('span').textContent = paused || fault ? 'Resume review' : 'Run review';
  $('stop').hidden = !worker;
  $('export').disabled = !done || Boolean(worker);
  $('reset').hidden = !total && !$('capture-history').childElementCount;
  $('import-har').disabled = $('reset').disabled = $('browse').disabled = importing || Boolean(worker);
  $('queue').hidden = !total;
  $('queue').replaceChildren();
  for (const entry of files) {
    const li = element('li');
    li.append(element('span', entry.file.name), element('span', entry.state,
      'state ' + (entry.state === 'Error' ? 'error' : entry === current ? 'working' : '')));
    if (!worker && entry.state === 'Queued') {
      const remove = element('button', '×', 'remove');
      remove.setAttribute('aria-label', 'Remove ' + entry.file.name);
      remove.onclick = () => {
        files.splice(files.indexOf(entry), 1);
        if (!files.some(f => f.state === 'Queued')) { paused = false; fault = ''; }
        render();
        $('browse').focus();
      };
      li.append(remove);
    }
    $('queue').append(li);
  }
  $('announcement').textContent = phase + '. ' + detail + ' ' + done + ' of ' + total + ' files processed.';
  renderOutput();
}

function add(selected) {
  if (worker || importing) return;
  const rejected = [];
  for (const file of selected) {
    if (!/\.(?:js|mjs|cjs)$/i.test(file.name)) rejected.push(file.name);
    else files.push({ file, state: 'Queued', result: null });
  }
  $('notice').hidden = !rejected.length;
  $('notice').textContent = rejected.length ? 'Unsupported file type: ' + rejected.join(', ') : '';
  render();
}

function closeWorker() {
  worker?.terminate();
  worker = null;
  if (current) current.state = 'Queued';
  current = null;
  if (workerUrl) URL.revokeObjectURL(workerUrl);
  workerUrl = '';
}

function processNext() {
  current = files.find(entry => entry.state === 'Queued');
  if (current) {
    current.state = 'Reviewing';
    worker.postMessage(current.file);
  } else closeWorker();
  render();
}

function interrupted(message) {
  closeWorker();
  fault = message || 'The analysis worker stopped unexpectedly.';
  render();
}

function makeWorkerUrl() {
  const binary = atob($('worker-source').textContent.trim());
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  return URL.createObjectURL(new Blob([bytes], { type: 'text/javascript' }));
}

$('run').onclick = () => {
  paused = false;
  fault = '';
  try {
    workerUrl = makeWorkerUrl();
    const active = new Worker(workerUrl);
    worker = active;
    active.onmessage = ({ data }) => {
      if (active !== worker) return;
      current.result = data;
      if (Object.hasOwn(data, 'message')) {
        current.state = 'Error';
        rows.errors.push({ file: data.file, item: data });
      } else {
        current.state = 'Reviewed';
        for (const category of ['review', 'fetch_arguments']) {
          for (const item of data[category]) rows[category].push({ file: data.file, item });
        }
      }
      current = null;
      processNext();
    };
    active.onerror = event => { if (active === worker) interrupted(event.message); };
    active.onmessageerror = () => { if (active === worker) interrupted('Could not read the worker response.'); };
    processNext();
  } catch (error) { interrupted(error.message); }
};

$('stop').onclick = () => { closeWorker(); paused = true; render(); $('run').focus(); };
$('reset').onclick = () => {
  $('capture-history').replaceChildren();
  files.length = 0;
  for (const category of Object.values(rows)) category.length = 0;
  paused = false; fault = ''; page = 0; view = 'review';
  $('notice').hidden = true;
  render();
  $('browse').focus();
};
$('browse').onclick = () => $('picker').click();
$('import-har').onclick = () => $('capture-picker').click();
$('capture-picker').onchange = event => {
  const capture = event.target.files[0];
  event.target.value = '';
  if (!capture || worker || importing) return;
  importing = true;
  $('notice').hidden = true;
  render();
  let reader;
  let url;
  function finish(message) {
    reader?.terminate();
    if (url) URL.revokeObjectURL(url);
    importing = false;
    if (message) {
      $('notice').textContent = message;
      $('notice').hidden = false;
    }
    render();
  }
  try {
    url = makeWorkerUrl();
    reader = new Worker(url);
    reader.onerror = () => finish('The capture reader stopped. Try importing the file again.');
    reader.onmessageerror = reader.onerror;
    reader.onmessage = ({ data }) => {
      if (data.message) return finish(data.message);
      for (const file of data.scripts) files.push({ file, state: 'Queued', result: null });
      const details = element('details');
      const duplicates = data.records.filter(r => r.status.startsWith('Duplicate')).length;
      const skipped = data.records.length - data.scripts.length - duplicates;
      const summary = capture.name + ' · ' + data.scripts.length + ' imported · ' + duplicates + ' duplicate · ' + skipped + ' unavailable';
      details.append(element('summary', summary));
      for (const record of data.records) details.append(element('p', record.label + ' — ' + record.status));
      $('capture-history').append(details);
      finish();
      $('announcement').textContent = summary;
    };
    reader.postMessage({ capture });
  } catch { finish('Could not start the capture reader.'); }
};
$('picker').onchange = event => { add(event.target.files); event.target.value = ''; };
document.addEventListener('dragover', event => event.preventDefault());
document.addEventListener('drop', event => event.preventDefault());
$('browse').ondragover = event => {
  event.preventDefault();
  if (!worker) $('browse').classList.add('drag');
};
$('browse').ondragleave = () => $('browse').classList.remove('drag');
$('browse').ondrop = event => {
  event.preventDefault();
  $('browse').classList.remove('drag');
  add(event.dataTransfer.files);
};
for (const button of document.querySelectorAll('[data-view]')) {
  button.onclick = () => { view = button.dataset.view; page = 0; renderOutput(); };
}
$('prev').onclick = () => { page--; renderOutput(); };
$('next').onclick = () => { page++; renderOutput(); };
$('export').onclick = () => {
  const report = {
    tool: document.querySelector('meta[name="application-name"]').content,
    author: {
      name: $('author-name').textContent,
      portfolio: $('author-portfolio').href,
      github: $('author-github').href
    },
    version: document.querySelector('meta[name="application-version"]').content,
    files: files.filter(f => f.state === 'Reviewed').map(f => f.result),
    errors: files.filter(f => f.state === 'Error').map(f => f.result),
    pending_files: files.filter(f => !f.result).map(f => f.file.name)
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
  const link = element('a');
  link.href = url;
  link.download = document.body.dataset.package + '-v' + report.version + '.json';
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
};
render();
