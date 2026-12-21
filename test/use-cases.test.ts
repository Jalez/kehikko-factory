import { expect, test } from 'bun:test'
import { readFileSync, readdirSync } from 'node:fs'
import { useCases } from './use-cases.ts'

test('each documented use case has a feature and a journey binding', () => {
  const names = [...useCases.keys()].sort()
  const files = readdirSync(new URL('../behaviour/', import.meta.url)).filter(file => file.endsWith('.feature'))
  expect(files.sort()).toEqual(names.map(name => name + '.feature').sort())

  // Each test file registers its own fixtures. Catch a missing registration even if the file disappears.
  const bindings = readdirSync(import.meta.dir).filter(file => /\.test\.tsx?$/.test(file)).flatMap(file => {
    const source = readFileSync(import.meta.dir + '/' + file, 'utf8')
    return [...source.matchAll(/^\s*journey\(['"]([\w-]+)['"]/gm)].map(match => match[1])
  })
  expect(bindings.sort()).toEqual(names)
})
