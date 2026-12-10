import { defineConfig } from 'vite';

/**
 * Stable vendor chunks keep every file below the 500 kB warning without raising the limit.
 * The chart library (echarts + zrender) is reachable only through the engine's dynamic import,
 * so its chunks load on demand when a chart first renders.
 */
const chunkGroups: ReadonlyArray<readonly [string, RegExp]> = [
  ['vendor-zrender', /[\\/]node_modules[\\/]zrender[\\/]/],
  ['vendor-echarts', /[\\/]node_modules[\\/]echarts[\\/]/],
  ['vendor-react', /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/],
  ['vendor-router', /[\\/]node_modules[\\/](react-router|react-router-dom|@remix-run)[\\/]/],
  ['vendor-icons', /[\\/]node_modules[\\/]lucide-react[\\/]/],
  ['vendor-ui', /[\\/]node_modules[\\/](@radix-ui|@floating-ui|cmdk|react-remove-scroll[^\\/]*|react-style-singleton|use-callback-ref|use-sidecar|aria-hidden|tslib|detect-node-es|get-nonce)[\\/]/],
  ['imperador-domain', /[\\/]packages[\\/](domain|contracts)[\\/]src[\\/]/],
];

export function chunkFor(id: string): string | undefined {
  return chunkGroups.find(([, pattern]) => pattern.test(id))?.[0];
}

export default defineConfig({
  server: {
    host: process.env.V1_WEB_HOST || '127.0.0.1',
    port: Number(process.env.V1_WEB_PORT || 8761),
    strictPort: true,
    allowedHosts: true,
    proxy: {
      '/api': {
        target: `http://127.0.0.1:${process.env.V1_API_PORT || 8762}`,
        changeOrigin: true,
        configure: (proxy) => {
          const localOrigin = `http://127.0.0.1:${process.env.V1_WEB_PORT || 8761}`;
          proxy.on('proxyReq', (proxyReq, req) => {
            if (
              req.headers.origin &&
              process.env.REPLIT_DEV_DOMAIN &&
              req.headers.origin === `https://${process.env.REPLIT_DEV_DOMAIN}`
            ) {
              proxyReq.setHeader('origin', localOrigin);
            }
          });
        },
      },
    },
  },
  build: {
    target: 'es2023',
    sourcemap: false,
    rollupOptions: { output: { manualChunks: chunkFor } },
  },
});
