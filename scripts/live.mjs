#!/usr/bin/env node
// ---------------------------------------------------------------------------
// live: serve the site with product docs read in place, so an edit to a
// product's Markdown shows in the browser without a restart.
//
// fetch-docs.mjs copies docs into external/, which a build needs but which goes
// stale as you type. Here Docusaurus reads the product's own docs/ folder. A
// product with no local checkout is fetched from GitHub, as in fetch-docs.
//
//   node scripts/live.mjs [--source <product-id>=<docs folder>]... [--name <name>]
//                         [--port <port>] [--host <host>]
//
//   --source  read this product's docs from this folder rather than from the
//             checkout beside this repo (a git worktree, for example)
//   --name    keeps working files in .live/<name>. Sites that run at the same
//             time need different names. Default: "default"
//   --port    default 3000
//   --host    default localhost; 0.0.0.0 serves other machines too
// ---------------------------------------------------------------------------

import {execSync} from 'node:child_process';
import {existsSync, mkdirSync, rmSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {fetchRemote, loadManifest, log, repoRoot, resolveSource} from './sources.mjs';

const {values: options} = parseArgs({
  options: {
    source: {type: 'string', multiple: true, default: []},
    name: {type: 'string', default: 'default'},
    port: {type: 'string', default: '3000'},
    host: {type: 'string', default: 'localhost'},
  },
});

if (!/^[A-Za-z0-9_-]+$/.test(options.name)) {
  throw new Error(`--name takes letters, digits, '-' and '_', not '${options.name}'`);
}

const products = loadManifest();
const given = new Map();
for (const entry of options.source) {
  const split = entry.indexOf('=');
  const id = entry.slice(0, split);
  if (split < 1 || !products.some((p) => p.id === id)) {
    throw new Error(`--source must be <product-id>=<folder>, with an id from docs.manifest.json, not '${entry}'`);
  }
  const folder = resolve(entry.slice(split + 1));
  if (!existsSync(folder)) throw new Error(`--source ${id}: no folder at ${folder}`);
  given.set(id, folder);
}

process.chdir(repoRoot);

// npm writes this file last, so it is missing after an interrupted install too.
if (!existsSync(join(repoRoot, 'node_modules', '.package-lock.json'))) {
  log('first run: installing packages with npm ci');
  execSync('npm ci --no-audit --no-fund', {cwd: repoRoot, stdio: 'inherit'});
}

const workDir = join('.live', options.name);
rmSync(workDir, {recursive: true, force: true});

const sources = {};
for (const product of products) {
  const source = given.has(product.id)
    ? {mode: 'local', local: given.get(product.id)}
    : resolveSource(product);
  if (source.mode === 'local') {
    sources[product.id] = source.local;
    log(`${product.id}: live from ${source.local}`);
  } else {
    const dest = join(repoRoot, workDir, 'external', product.id, 'docs');
    mkdirSync(dirname(dest), {recursive: true});
    fetchRemote(product, dest);
    sources[product.id] = dest;
  }
}

process.env.DOCS_LIVE_SOURCES = JSON.stringify(sources);
process.env.DOCUSAURUS_GENERATED_FILES_DIR_NAME = join(workDir, 'docusaurus');
// The bundler's disk cache is shared by every site run from this checkout and
// does not notice that the generated files moved.
process.env.DOCUSAURUS_NO_PERSISTENT_CACHE = 'true';

// In this process, not a child, so stopping this stops the server.
const cli = join(repoRoot, 'node_modules', '@docusaurus', 'core', 'bin', 'docusaurus.mjs');
process.argv = [process.argv[0], cli, 'start', '--no-open', '--host', options.host, '--port', options.port];
await import(pathToFileURL(cli).href);
