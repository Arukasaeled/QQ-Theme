export type Space = {
  id: string
  name: string
  path: string
  environment: 'Windows' | 'WSL'
  pinned: boolean
  used: number
  git?: { repo: string; branch: string }
}
export type Link = { from: string | null; current: string | null }
export type Catalog = { version: 1; spaces: Space[]; links: Record<string, Link> }

export function environment(path: string): Space['environment'] | undefined {
  if (/[\x00-\x1f]/.test(path)) return
  if (/^\\\\(?:wsl\$|wsl\.localhost)\\[^\\]+(?:\\|$)/i.test(path) || /^\/(?!\/)/.test(path)) return 'WSL'
  if (/^[a-z]:[\\/]/i.test(path)) return 'Windows'
  return undefined
}

export function sessionKey(host: string, workspace: string, id: string) {
  return JSON.stringify([host, workspace, id])
}

export function parseCatalog(value: string | null): Catalog {
  if (value === null) return { version: 1, spaces: [], links: {} }
  const data = JSON.parse(value) as Catalog
  if (data?.version !== 1 || !Array.isArray(data.spaces) || !data.links || Array.isArray(data.links) ||
    typeof data.links !== 'object' || data.spaces.some(s => !s || !s.id || typeof s.id !== 'string' ||
      typeof s.name !== 'string' || typeof s.path !== 'string' || !s.environment ||
      environment(s.path) !== s.environment || (s.git && (typeof s.git.repo !== 'string' || typeof s.git.branch !== 'string'))) ||
    Object.values(data.links).some(l => !l || !(l.from === null || typeof l.from === 'string') ||
      !(l.current === null || typeof l.current === 'string'))) throw Error('工作区数据格式不受支持，已保留原数据')
  return data
}

export function linkSpace(data: Catalog, key: string, id: string | null, creation = false) {
  const target = data.spaces.find(s => s.id === id)
  if (id && !target) throw Error('工作区已删除，请重新选择')
  if (target) target.used = Date.now()
  const previous = data.links[key]
  if (previous && creation) return
  const from = previous ? previous.from : creation ? id : null
  if (id || from) data.links[key] = { from, current: id }
  else delete data.links[key]
}

export function removeSpace(data: Catalog, id: string) {
  data.spaces = data.spaces.filter(s => s.id !== id)
  for (const [key, link] of Object.entries(data.links)) {
    if (link.current === id) linkSpace(data, key, null)
  }
}

export function orderedSpaces(data: Catalog) {
  return [...data.spaces].sort((a,b) => Number(b.pinned) - Number(a.pinned) || b.used - a.used || a.name.localeCompare(b.name))
}
