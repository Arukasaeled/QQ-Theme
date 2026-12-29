import { existsSync, readFileSync, writeFileSync } from 'node:fs'

const palette = new URL('../src/qq/theme-palette.css', import.meta.url)
const mappings = {
  light: {
    '--qq-canvas': '--background',
    '--qq-frame': '--muted',
    '--qq-incoming': '--card',
    '--qq-on-accent': '--primary-foreground'
  },
  dark: {
    '--qq-on-accent': '--primary-foreground'
  }
}

function renderTheme(base, mapping) {
  const source = new URL(`../../themes/qq-${base}.json`, import.meta.url)
  const theme = JSON.parse(readFileSync(source, 'utf8'))
  if (theme.base !== base) throw new Error(`Expected the ${base} data theme in ${source.pathname}`)

  const selector = base === 'light' ? ':root' : ':root.dark'
  const declarations = Object.entries(mapping).map(([target, token]) => {
    const color = theme.tokens?.[token]
    // Orca validates color syntax. Keep the generator limited to one CSS declaration value.
    if (typeof color !== 'string' || !/^[\w#%,.()+ /-]+$/.test(color) || !color.trim()) {
      throw new Error(`Missing or invalid ${token} in ${source.pathname}`)
    }
    return `  ${target}: ${color}; /* ${token} */`
  })
  return `${selector} {\n${declarations.join('\n')}\n}`
}

const args = process.argv.slice(2)
if (args.length && (args.length !== 1 || args[0] !== '--check')) {
  throw new Error('Usage: node desktop/maintenance/sync-theme-palette.mjs [--check]')
}

const output = [
  '/* Generated from themes/qq-{light,dark}.json by desktop/maintenance/sync-theme-palette.mjs. */',
  ...Object.entries(mappings).map(([base, mapping]) => renderTheme(base, mapping))
].join('\n\n') + '\n'

if (args.includes('--check')) {
  if (!existsSync(palette) || readFileSync(palette, 'utf8').replaceAll('\r\n', '\n') !== output) {
    console.error('Desktop theme palette is out of date. Run node desktop/maintenance/sync-theme-palette.mjs.')
    process.exitCode = 1
  }
} else {
  writeFileSync(palette, output)
}
