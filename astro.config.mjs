import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://nakamura196.github.io',
  base: '/japanese-texts',
  output: 'static',
  build: {
    format: 'preserve',
  },
  trailingSlash: 'ignore',
});
