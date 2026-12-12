// Mesh2Play — developed by Serot.Dev — MIT License
// Shared by every package build (`tsup --config ../../tsup.config.mjs`, run in the package's folder):
// a legal comment with the release at the top of each bundle, which minifiers keep.
import { readFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync('./package.json', 'utf8'));

export default {
  banner: { js: `/*! Mesh2Play v${version} — developed by Serot.Dev — MIT License */` },
};
