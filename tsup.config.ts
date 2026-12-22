import { defineConfig } from 'tsup';
import { version } from './package.json';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  target: 'node20',
  clean: true,
  dts: true,
  banner: {
    js: '#!/usr/bin/env node',
  },
  shims: true,
  define: { __VERSION__: JSON.stringify(version) },
});
