import { defineConfig } from 'vite';

// GitHub Pages serves the site under /huss-huss/; Vercel serves it at the root.
export default defineConfig({
  base: process.env.GITHUB_PAGES ? '/huss-huss/' : '/',
});
