import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
export default defineConfig([...nextVitals, ...nextTs, globalIgnores(['content/**','outputs/**','work/**','.next/**','out/**','coverage/**','test-results/**','playwright-report/**','next-env.d.ts'])]);
