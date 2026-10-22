import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

/** iOS Safari hace zoom al enfocar un campo con menos de 16 px de fuente: todos tienen que declarar 16 px o más. */
const BIG_ENOUGH = /(?:^|[\s"'`{])text-(?:base|lg|xl|2xl|3xl|4xl|\[(?:1[6-9]|[2-9]\d)px\])(?=[\s"'`}]|$)/

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sourceFiles(path)
    return /\.tsx$/.test(name) && !/\.test\.tsx$/.test(name) ? [path] : []
  })
}

/** Texto de cada etiqueta `<input …>`, `<select …>` o `<textarea …>` (respeta las llaves de JSX). */
function fieldTags(source: string): string[] {
  const tags: string[] = []
  for (const match of source.matchAll(/<(input|select|textarea)\b/g)) {
    let depth = 0
    let end = match.index! + match[0].length
    for (; end < source.length; end++) {
      const ch = source[end]
      if (ch === '{') depth++
      else if (ch === '}') depth--
      else if (ch === '>' && depth === 0) break
    }
    tags.push(source.slice(match.index!, end + 1))
  }
  return tags
}

test('todo campo de la app tiene al menos 16 px de fuente', () => {
  const offenders: string[] = []
  let checked = 0
  for (const file of sourceFiles('src')) {
    const source = readFileSync(file, 'utf8')
    const inputClassDeclaration = /const inputClass\s*=\s*(['"`])(.*?)\1/.exec(source)?.[2] ?? ''
    for (const tag of fieldTags(source)) {
      if (/type="(file|hidden)"/.test(tag)) continue
      checked++
      const usesShared = /className=\{`?\$?\{?inputClass/.test(tag)
      const classes = usesShared ? inputClassDeclaration : tag
      if (!BIG_ENOUGH.test(classes)) offenders.push(`${file}: ${tag.replace(/\s+/g, ' ').slice(0, 90)}`)
    }
  }
  expect(checked).toBeGreaterThan(8)
  expect(offenders).toEqual([])
})

test('la hoja de estilos fija 16 px en los campos como red de seguridad', () => {
  const css = readFileSync('src/index.css', 'utf8')
  expect(css).toMatch(/input,\s*select,\s*textarea\s*\{[^}]*font-size:\s*16px/)
})
