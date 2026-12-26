import { defineConfig } from 'vitest/config';

export default defineConfig({ test: { include: ['packages/ink/measure.ts'] } });
