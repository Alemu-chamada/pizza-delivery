import { defineConfig, createLogger, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import fs from 'node:fs'
import path from 'node:path'
import net from 'node:net'

function getBackendPort(): number {
  if (process.env.VITE_BACKEND_PORT) {
    return parseInt(process.env.VITE_BACKEND_PORT, 10) || 5001
  }
  const serverEnvPath = path.resolve(import.meta.dirname, '../server/.env')
  if (fs.existsSync(serverEnvPath)) {
    const lines = fs.readFileSync(serverEnvPath, 'utf8').split('\n')
    for (const line of lines) {
      const trimmed = line.trim()
      if (trimmed.startsWith('PORT=')) {
        const parsed = parseInt(trimmed.slice('PORT='.length).trim(), 10)
        if (!Number.isNaN(parsed) && parsed > 0) return parsed
      }
    }
  }
  return 5001
}

const BACKEND_PORT = getBackendPort()
const BACKEND_URL = `http://localhost:${BACKEND_PORT}`

const customLogger = createLogger()
const originalError = customLogger.error.bind(customLogger)
let lastProxyWarnTime = 0

customLogger.error = (msg, options) => {
  if (typeof msg === 'string' && (msg.includes('http proxy error') || msg.includes('AggregateError [ECONNREFUSED]'))) {
    const now = Date.now()
    if (now - lastProxyWarnTime > 3000) {
      lastProxyWarnTime = now
      const summary = msg.split('\n')[0].replace(/\x1b\[[0-9;]*m/g, '').trim()
      console.warn(
        `\x1b[33m[Vite Proxy Notice]\x1b[0m Backend at ${BACKEND_URL} is offline (${summary}). Run \x1b[1mnpm run dev\x1b[0m from project root.`
      )
    }
    return
  }
  originalError(msg, options)
}

function backendReadinessBannerPlugin(): Plugin {
  return {
    name: 'backend-readiness-banner',
    configureServer(server) {
      const socket = new net.Socket()
      socket.setTimeout(800)
      socket.on('connect', () => {
        socket.destroy()
      })
      const notifyOffline = () => {
        setTimeout(() => {
          server.config.logger.warn(
            `\n\x1b[33m[NOTICE]\x1b[0m Backend server is not running on ${BACKEND_URL}.\n` +
            `         If you intended to run the full application (frontend + backend):\n` +
            `         ➜ Run \x1b[1mnpm run dev\x1b[0m from the project root directory.\n` +
            `         Or start backend independently: \x1b[1mcd server && npm run dev\x1b[0m\n`
          )
        }, 300)
      }
      socket.on('timeout', () => {
        socket.destroy()
        notifyOffline()
      })
      socket.on('error', () => {
        notifyOffline()
      })
      socket.connect(BACKEND_PORT, '127.0.0.1')
    },
  }
}

// Vite config — https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const emitSourcemaps = mode === 'development'

  return {
    customLogger,
    base: '/',
    build: {
      sourcemap: emitSourcemaps ? 'inline' : false,
      minify: !emitSourcemaps,
    },
    plugins: [
      react(),
      backendReadinessBannerPlugin(),
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, './src'),
      },
    },
    server: {
      host: process.env.DEV_SERVER_HOST || '0.0.0.0',
      port: parseInt(process.env.PORT || '5173'),
      proxy: {
        '/api': {
          target: BACKEND_URL,
          changeOrigin: true,
          configure: (proxy) => {
            proxy.on('error', (_err, _req, res) => {
              if (res && 'writeHead' in res && !res.headersSent) {
                res.writeHead(503, {
                  'Content-Type': 'application/json',
                  'Retry-After': '5',
                })
                res.end(
                  JSON.stringify({
                    success: false,
                    message: `Backend server is unreachable at ${BACKEND_URL}. Please start the backend.`,
                    error: 'BACKEND_UNAVAILABLE',
                    target: BACKEND_URL,
                  })
                )
              }
            })
          },
        },
      },
    },
    preview: {
      host: process.env.DEV_SERVER_HOST || '0.0.0.0',
      port: parseInt(process.env.PORT || '5173'),
    },
  }
})
