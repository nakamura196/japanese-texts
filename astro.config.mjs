import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://jt.ldas.jp',
  base: '/',
  output: 'static',
  build: {
    format: 'preserve',
  },
  trailingSlash: 'ignore',
});
