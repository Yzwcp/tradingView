import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 8880,
    host: '127.0.0.1',
    strictPort: true,
    allowedHosts: ['tradingf.win.shengdajia.cn', '.shengdajia.cn'],
  },
  preview: {
    port: 8880,
    host: '127.0.0.1',
    strictPort: true,
    allowedHosts: ['tradingf.win.shengdajia.cn', '.shengdajia.cn'],
  },
});
