# Hermits Black JS Brake Suite

By **Ashwin Vadakkeel** | [Portfolio](https://ashwin-vadakkeel-portfolio.vercel.app/) | [GitHub @hermit148](https://github.com/hermit148)

Hermits Black JS Brake Suite **v1.1.0** reviews local JavaScript files and scripts recorded in browser network captures. It shows prototype property writes and statically known fetch arguments with their file, line, and column. These are observations for manual review. The analyzer reads source code without executing it.

## Setup

### Browser app (easiest)

1. Open [hermits-review.html](./hermits-review.html) on GitHub and click **Download raw file**. If you already downloaded the project ZIP, extract it and use the HTML file inside.
2. Double-click the saved HTML file to open it in your browser. You should see **JavaScript review** and a **Source files** area. Everything needed is inside the page, so you can use it offline without installing Node.js or starting a server.
3. For a first review, save the following line in a plain-text file named `hello.js`. Drop it into **Source files** and select **Run review**.

```js
fetch("/hello");
```

Open **Fetch arguments**. You should see `/hello` on line 1. The suite reads the file without sending that request.

### Command-line setup (optional)

1. Install Node.js 20 or newer with npm. Reopen your terminal after installing. [Node.js downloads](https://nodejs.org/en/download)
2. On the repository page, choose **Code → Download ZIP** and extract it. Open PowerShell or a terminal in the extracted folder that contains `package.json` and `src/`.
3. Run the commands below to check Node, install the locked dependency, and verify the suite version. In Windows PowerShell, you can use `npm.cmd ci` for the install step.

```sh
node --version
npm ci
node src/cli.js --version
```

The last command should print `Hermits Black JS Brake Suite v1.1.0`. To try your first CLI review, put `hello.js` from the example above beside `package.json` and run `node src/cli.js hello.js`.

## Review files and browser captures

1. Drop `.js`, `.mjs`, or `.cjs` files into **Source files**, or choose **Import browser capture (.har)** for a sanitized HAR with response bodies.
2. Select **Run review**. The status panel shows the current file and counts for queued, reviewed, and failed files. You can stop and resume the review.
3. Inspect **Prototype writes**, **Fetch arguments**, or **Errors**. Choose **Export JSON** to save the report before closing the page.

For captures, the import summary identifies duplicate and unavailable script bodies. Only scripts recorded with readable content can enter the queue. The importer ignores request headers and cookies.

## How to capture JavaScript in Chrome

A HAR is a file containing the network requests your browser recorded.

1. In Chrome, open the page you want to review. If it requires a login, sign in normally first.
2. Right-click the page, choose **Inspect**, then open **Network**. Check **Preserve log** and click **Clear network log** to start fresh.
3. Reload the page. Requests should appear in the list. With DevTools open, use the features you want to review so their scripts load too.
4. To save the capture, choose **All**, clear any text filter, and click **Export HAR (sanitized)** in the Network toolbar. Save the `.har` file locally.
5. In Hermits Black, choose **Import browser capture (.har)** and select the saved file. Expand the import summary to see which scripts had readable content, then choose **Run review**.

For one file, select the **JS** filter in Network. Right-click a script request, choose **Copy > Copy response**, and paste the text into a plain-text editor. Save it as `example.js` and drop it into **Source files**.

If the summary shows **Missing body**, the capture recorded the request without its source code. Try checking **Disable cache** in Network, reloading the page, and exporting again.

A sanitized HAR can still contain private URLs or response text. Keep it locally for review. [Chrome Network panel reference](https://developer.chrome.com/docs/devtools/network/reference#save-as-har).

## Use the CLI

After setup, pass one or more file paths. To write a JSON report, substitute your own files in this example.

```sh
node src/cli.js --json app.js vendor.js > review.json
```

Exit code `0` means every file was processed, `1` means at least one file failed, and `2` indicates invalid command usage. HAR import is available through the browser interface.

## Interpret results

- A prototype write identifies an explicit mutation through `__proto__` or `constructor.prototype`. Inspect the receiver and the origin of the assigned value to determine its significance.
- A fetch argument identifies a call spelled `fetch`, `window.fetch`, or `globalThis.fetch` whose argument can be resolved statically. Runtime-generated destinations and paths the code actually executes require separate investigation.
- Invalid JavaScript and unreadable files appear as errors. Other files can still complete. The parser supports JavaScript modules and CommonJS.

## Development

The shared analyzer and CLI live in [src/](./src/). The browser interface, worker, HAR importer, and page builder live in [ui/](./ui/). Regression tests live in [test/](./test/).

```sh
npm ci
npm run ui
npm test
```

Commit the rebuilt HTML alongside changes to its sources. A regression test checks that the shipped page matches the builder output.

## Credits

The local analyzer grew out of the JSEye patch workspace. JavaScript parsing uses Acorn, whose license notice is included in the offline HTML.
