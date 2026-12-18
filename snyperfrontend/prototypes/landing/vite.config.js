import { defineConfig } from 'vite'
import { fileURLToPath } from 'node:url'
const entry = path => fileURLToPath(new URL(path, import.meta.url))
export default defineConfig({
  build: { rolldownOptions: { input: {
    index: entry('./index.html'), loom: entry('./loom/index.html'), focus: entry('./focus/index.html'),
    workspace: entry('./workspace/index.html'), depth: entry('./depth/index.html'),
  } } },
})
