import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { defineConfig, type Plugin } from 'vite'

// Serve identical content-addressed parts in development and on static hosts.
// A failed request costs at most one part, even without HTTP Range support.
function handPacks(): Plugin {
  const files = new Map<string, Buffer>()
  function pack(path: string) {
    const bytes = gzipSync(readFileSync(new URL(path, import.meta.url)), { level: 9 })
    const parts = []
    const limit = 768 * 1024
    for (let offset = 0; offset < bytes.length; offset += limit) {
      const part = bytes.subarray(offset, offset + limit)
      const hash = createHash('sha256').update(part).digest('hex')
      files.set('hand/' + hash + '.bin', part)
      parts.push({ hash, size: part.length })
    }
    return parts
  }
  const wasm = './node_modules/@mediapipe/tasks-vision/wasm/'
  const manifest = {
    model: pack('./public/hand/hand_landmarker.task'),
    simd: pack(wasm + 'vision_wasm_internal.wasm'),
    scalar: pack(wasm + 'vision_wasm_nosimd_internal.wasm'),
  }
  return {
    name: 'hand-packs',
    config: () => ({ define: { __HAND_PACKS__: JSON.stringify(manifest) } }),
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const part = files.get(req.url?.slice(1).split('?')[0] ?? '')
        if (!part) return next()
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': part.length })
        res.end(part)
      })
    },
    generateBundle() {
      for (const [fileName, source] of files) this.emitFile({ type: 'asset', fileName, source })
    },
  }
}

export default defineConfig({
  base: './',
  plugins: [handPacks()],
  build: { chunkSizeWarningLimit: 850 },
})
