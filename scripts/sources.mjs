// Where each product's docs come from. Shared by fetch-docs.mjs (copies them for a
// build) and live.mjs (serves local ones in place).

import {execFileSync} from 'node:child_process';
import {existsSync, mkdtempSync, rmSync, cpSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const repoRoot = resolve(__dirname, '..');
const siblingRoot = resolve(repoRoot, '..'); // .../voidprojectssoftware

const args = new Set(process.argv.slice(2));
const forceRemote = args.has('--remote') || process.env.DOCS_SOURCE === 'remote';
const forceLocal = args.has('--local');
const ci = process.env.CI === 'true' || process.env.CI === '1';

export function log(msg) {
  process.stdout.write(`[fetch-docs] ${msg}\n`);
}

function git(cwd, ...gitArgs) {
  return execFileSync('git', gitArgs, {cwd, stdio: ['ignore', 'pipe', 'inherit']})
    .toString()
    .trim();
}

export function loadManifest() {
  const raw = readFileSync(join(repoRoot, 'docs.manifest.json'), 'utf8');
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed.products)) {
    throw new Error('docs.manifest.json must contain a "products" array');
  }
  return parsed.products;
}

function repoName(repo) {
  return repo.split('/').pop();
}

// Decide where a product's docs come from. Local sibling wins for authoring
// unless we're in CI or remote is forced.
export function resolveSource(product) {
  if (forceRemote) return {mode: 'remote'};
  if (forceLocal) {
    const local = join(siblingRoot, repoName(product.repo), product.docsPath);
    return {mode: 'local', local};
  }
  if (ci) return {mode: 'remote'};
  const local = join(siblingRoot, repoName(product.repo), product.docsPath);
  if (existsSync(local)) return {mode: 'local', local};
  return {mode: 'remote'};
}

// Blobless + sparse clone of just the docs path at the pinned ref. Avoids
// pulling the product's full history or source tree.
export function fetchRemote(product, dest) {
  const tmp = mkdtempSync(join(tmpdir(), `protostar-docs-${product.id}-`));
  try {
    const url = `https://github.com/${product.repo}.git`;
    git(
      repoRoot,
      'clone',
      '--no-checkout',
      '--depth',
      '1',
      '--filter=blob:none',
      '--branch',
      product.ref,
      url,
      tmp,
    );
    git(tmp, 'sparse-checkout', 'set', '--no-cone', product.docsPath);
    git(tmp, 'checkout');
    const srcDocs = join(tmp, product.docsPath);
    if (!existsSync(srcDocs)) {
      throw new Error(
        `${product.repo}@${product.ref} has no '${product.docsPath}' folder yet`,
      );
    }
    cpSync(srcDocs, dest, {recursive: true});
    log(`${product.id}: sparse-checked-out ${product.repo}@${product.ref}/${product.docsPath}`);
  } finally {
    rmSync(tmp, {recursive: true, force: true});
  }
}
