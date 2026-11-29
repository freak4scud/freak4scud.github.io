import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/** Dev only: serve the Netlify functions under /api without the Netlify CLI. */
function localApi(): Plugin {
  return {
    name: 'local-api',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith('/api/')) return next();
        const route = req.url.split('?')[0].replace('/api/', '');
        const mod = await server.ssrLoadModule(`/netlify/functions/${route}.ts`).catch(() => null);
        if (!mod) return next();
        const r: Response = await mod.default(new Request(`http://localhost${req.url}`));
        res.statusCode = r.status;
        r.headers.forEach((v, k) => res.setHeader(k, v));
        res.end(Buffer.from(await r.arrayBuffer()));
      });
    },
  };
}

export default defineConfig({ plugins: [react(), localApi()] });
