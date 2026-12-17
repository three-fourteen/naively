// The package is "type": "module", so TypeScript reads every .d.ts in it as ESM.
// `require` consumers (moduleResolution node16/nodenext) need CommonJS declarations,
// so we copy each .d.ts to a .d.cts and point relative imports at the .cjs variants.
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const root = new URL('../dist/types/', import.meta.url).pathname

async function convert(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      await convert(path)
    } else if (entry.name.endsWith('.d.ts')) {
      const source = await readFile(path, 'utf8')
      const cjs = source.replace(/(from\s+['"]\.{1,2}\/[^'"]+)\.js(['"])/g, '$1.cjs$2')
      await writeFile(path.replace(/\.d\.ts$/, '.d.cts'), cjs)
    }
  }
}

await convert(root)
