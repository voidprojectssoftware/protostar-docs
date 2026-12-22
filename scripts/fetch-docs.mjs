#!/usr/bin/env node
// ---------------------------------------------------------------------------
// fetch-docs — lift each product repo's docs/ folder into external/<id>/docs
// so Docusaurus can render them as one unified site.
//
// Two sourcing modes:
//   local  (default when a sibling checkout exists) — copy from ../<repo-name>.
//          Lets you preview unpublished local edits. Great for authoring.
//   remote (CI, or when no sibling exists, or DOCS_SOURCE=remote) — git
//          sparse-checkout only the docs/ folder of each repo at the pinned ref.
//          Fast (blobless + sparse) and reproducible.
//
// This script reads docs.manifest.json and contains NO hosting/infra detail.
//
// Flags / env:
//   --remote            force remote sourcing for every product
//   --local             force local sourcing for every product
//   DOCS_SOURCE=remote  same as --remote (handy in CI)
//   CI=true             defaults to remote unless --local is given
// ---------------------------------------------------------------------------

import {existsSync, rmSync, cpSync, mkdirSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fetchRemote, loadManifest, log, repoRoot, resolveSource} from './sources.mjs';

const externalDir = join(repoRoot, 'external');

function copyLocal(product, srcDocs, dest) {
  if (!existsSync(srcDocs)) {
    throw new Error(
      `local docs not found at ${srcDocs} — push the docs or run with --remote`,
    );
  }
  cpSync(srcDocs, dest, {recursive: true});
  log(`${product.id}: copied from local ${srcDocs}`);
}

function main() {
  const products = loadManifest();

  // Start from a clean external/ every run so deleted docs don't linger.
  rmSync(externalDir, {recursive: true, force: true});
  mkdirSync(externalDir, {recursive: true});

  for (const product of products) {
    const dest = join(externalDir, product.id, 'docs');
    mkdirSync(dirname(dest), {recursive: true});
    const source = resolveSource(product);
    if (source.mode === 'local') {
      copyLocal(product, source.local, dest);
    } else {
      fetchRemote(product, dest);
    }
  }

  log(`done — ${products.length} product(s) lifted into external/`);
}

main();
