import { readFileSync } from 'node:fs'

const docs = readFileSync(new URL('../docs/use-cases.md', import.meta.url), 'utf8')
const headings = /^## (UC-FACTORY-\d+) \[.+\]\(\.\.\/behaviour\/([\w-]+)\.feature\)$/gm
export const useCases = new Map<string, string>()
for (const [, id, name] of docs.matchAll(headings)) {
  if (useCases.has(name!)) throw Error('Duplicate feature ' + name)
  useCases.set(name!, id!)
}
const ids = new Set(useCases.values())
if (ids.size !== useCases.size) throw Error('Duplicate use case ID')
for (const id of docs.match(/\bUC-[A-Z0-9-]+/g) ?? []) {
  if (!ids.has(id)) throw Error('Unbound use case ' + id)
}

export function useCase(name: string) {
  const id = useCases.get(name)
  if (!id) throw Error('Undocumented feature ' + name)
  return id
}
