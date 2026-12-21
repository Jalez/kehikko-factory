import { useCase } from './use-cases.ts'
import { describe, test } from 'bun:test'
import { readFileSync } from 'node:fs'

// The pinned protocol predates the shared runner. Accept only plain scenarios.
export function journey(name: string, bind: () => Record<string, () => void | Promise<void>>) {
  const source = readFileSync(new URL('../behaviour/' + name + '.feature', import.meta.url), 'utf8')
  const [tag, ...body] = source.trim().split(/\r?\n/)
  const expected = '@' + useCase(name)
  if (tag !== expected) throw Error(name + '.feature must start with ' + expected)
  const [title, ...cases] = body.join('\n').split(/^\s*Scenario: /m)
  if (!title?.startsWith('Feature: ') || !cases.length) throw Error(name)
  const defined = Object.keys(bind())
  const unused = new Set(defined)
  describe(title.trim(), () => {
    for (const scenario of cases) {
      const [label, ...lines] = scenario.trim().split(/\r?\n/)
      const steps = lines.map(line => {
        const match = /^(Given|When|Then|And) (.+)$/.exec(line.trim())
        if (!match || !defined.includes(match[2]!)) throw Error(line)
        unused.delete(match[2]!)
        return match[2]!
      })
      if (!lines.some(line => line.trim().startsWith('Then '))) throw Error(label)
      test(label!, async () => {
        const actions = bind()
        for (const step of steps) await actions[step]!()
      })
    }
    if (unused.size) throw Error('Unused steps ' + [...unused].join(', '))
  })
}
