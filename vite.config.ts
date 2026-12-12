import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  // Single settings file: .env (see .env.example). Only VITE_* variables would reach the browser,
  // so the bot token stays on the server.
  const env = loadEnv(mode, process.cwd(), '')

  // Hosts allowed to reach the site through a Cloudflare Tunnel.
  // Quick tunnels use *.trycloudflare.com; a named tunnel on your own domain goes in SHARE_HOSTS.
  const allowedHosts = ['.trycloudflare.com', ...(env.SHARE_HOSTS ?? '').split(',').map((h) => h.trim()).filter(Boolean)]

  // /api → local server (Telegram bot + CURIOSITY), started with `npm run server`
  const proxy = { '/api': { target: `http://127.0.0.1:${env.API_PORT || 5190}`, changeOrigin: true } }

  return {
    plugins: [react()],
    server: { host: '127.0.0.1', port: 5180, allowedHosts, proxy }, // fixed host: posts live in this origin's IndexedDB
    preview: { port: 5181, allowedHosts, proxy },
  }
})
