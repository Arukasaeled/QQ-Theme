import { useState } from 'react'
import { Check, FolderOpen, FolderPlus, GitBranch, Link2Off, Pencil, Pin, Trash2 } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { getIndexedAllWorktrees } from '@/store/slices/worktrees/listing/worktree-catalog-index'
import { LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host/execution-host'
import { changeSpaces, type SpaceRequest, useSpaces } from './workspaces'
import { environment, linkSpace, orderedSpaces, removeSpace, type Space } from './workspace-model'

type Draft = Pick<Space, 'path' | 'name' | 'git'> & { id?: string }

export function QQSpaces({ profile, request, close }: { profile: string; request: SpaceRequest; close: () => void }) {
  const { data, error } = useSpaces(profile)
  const [draft, setDraft] = useState<Draft>()
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [deleting, setDeleting] = useState('')
  const worktrees = useAppStoreKey('worktreesByRepo', getIndexedAllWorktrees)
  const key = request.key
  const link = key ? data.links[key] : undefined
  const spaces = orderedSpaces(data)
  const name = (id: string | null | undefined) => !id ? '无' : spaces.find(s => s.id === id)?.name ?? '已删除'
  function edit(next?: Draft) {
    setDraft(next)
    setDeleting('')
    setFailure('')
  }
  async function pick() {
    setBusy(true)
    setFailure('')
    try {
      const chosen = await window.api.qq!.pickFolder()
      if (chosen) setDraft(current => current && {
        ...current, path: chosen.path, git: chosen.git,
        name: current.name || chosen.path.split(/[\\/]/).filter(Boolean).pop() || ''
      })
    } catch { setFailure('无法打开目录选择器。也可以填写绝对路径。') }
    finally { setBusy(false) }
  }
  async function save() {
    if (busy || !draft) return
    const path = draft.path.trim()
    const env = environment(path)
    if (!env || !draft.name.trim()) return setFailure('请填写名称与 Windows 或 WSL 绝对路径。')
    const id = draft.id ?? crypto.randomUUID()
    setBusy(true)
    const ok = await changeSpaces(profile, data => {
      const old = data.spaces.find(s => s.id === id)
      if (draft.id && !old) throw Error('该工作区已删除')
      const space = { id, name: draft.name.trim(), path, environment: env, git: draft.git,
        pinned: old?.pinned ?? false, used: Date.now() }
      if (old) Object.assign(old, space)
      else data.spaces.push(space)
    })
    setBusy(false)
    if (ok) edit()
  }
  async function associate(id: string | null) {
    if (key && await changeSpaces(profile, data => linkSpace(data, key, id))) close()
  }
  return <Dialog open onOpenChange={open => { if (!open) close() }}>
    <DialogContent className="qq-panel qq-spaces">
      <DialogHeader>
        <DialogTitle>{draft ? draft.id ? '编辑工作区' : '新建工作区' : key ? '会话工作区' : '我的工作区'}</DialogTitle>
        <DialogDescription>仅用于整理会话。关联不会切换执行目录、添加上下文或授予目录权限。</DialogDescription>
      </DialogHeader>
      {error ? <p role="alert">无法读取工作区。原数据已保留，暂时不可编辑。</p> :
        draft ? <form className="qq-stack" onSubmit={e => { e.preventDefault(); void save() }}
          onKeyDown={e => { if (e.key === 'Enter' && (e.nativeEvent.isComposing || e.repeat)) e.preventDefault() }}>
          <label>名称<input autoFocus maxLength={48} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} /></label>
          <label>目录 · {environment(draft.path.trim()) ?? 'Windows / WSL'}
            <input placeholder="D:\\Work 或 /home/me" maxLength={1024} value={draft.path}
              onChange={e => setDraft({ ...draft, path: e.target.value, git: undefined })} /></label>
          <div className="qq-line"><button type="button" disabled={busy} aria-busy={busy} onClick={pick}><FolderOpen />选择本地目录</button>
            <small>路径保留在本机</small></div>
          {failure && <p role="alert">{failure}</p>}
          <div className="qq-line justify-end"><button type="button" disabled={busy} onClick={() => edit()}>取消</button>
            <button className="primary" disabled={busy}>保存工作区</button></div>
        </form> : <>
          {key && <section className="qq-meta">
            <strong>{request.title}</strong>
            <p>创建时关联 · {name(link?.from)}　当前 · {name(link?.current)}</p>
            <p>宿主工作目录 · {request.path || '未报告'}</p>
            <p>附加上下文 · 由原生会话管理</p>
          </section>}
          <div className="qq-scroll">
            {!spaces.length && <p className="qq-empty">还没有工作区。可按目录归类，也可以保留独立会话。</p>}
            {spaces.map(space => {
              const wt = worktrees.find(w => w.hostId === LOCAL_EXECUTION_HOST_ID && w.path === space.path)
              const branch = wt?.branch || space.git?.branch
              const selected = link?.current === space.id
              return <div key={space.id} className="qq-space" data-selected={selected}>
                <div className="qq-line">
                  <button className="qq-name" title={key ? '关联此工作区' : '编辑'} onClick={() => key ? associate(space.id) : edit(space)}>
                    {selected && <Check />}<strong>{space.name}</strong><small>{space.environment}</small></button>
                  <button aria-label={space.pinned ? '取消固定' : '固定工作区'} aria-pressed={space.pinned}
                    onClick={() => changeSpaces(profile, data => {
                      const target = data.spaces.find(s => s.id === space.id)
                      if (target) target.pinned = !target.pinned
                    })}><Pin /></button>
                  <button aria-label="编辑工作区" onClick={() => edit(space)}><Pencil /></button>
                  <button aria-label="删除工作区" onClick={() => setDeleting(space.id)}><Trash2 /></button>
                </div>
                <p>{space.path}</p>
                {branch && <p className="qq-line"><GitBranch />{wt ? '宿主仓库' : space.git?.repo} · {branch}{!wt && '（选择时）'}</p>}
                {deleting === space.id && <div className="qq-line"><small>只解除关联，保留会话和目录。</small>
                  <button onClick={() => setDeleting('')}>取消</button><button className="danger"
                    onClick={() => changeSpaces(profile, data => removeSpace(data, space.id))}>确认删除</button></div>}
              </div>
            })}
          </div>
          <div className="qq-line justify-between">
            <button className="primary" onClick={() => edit({ path: '', name: '' })}><FolderPlus />新建工作区</button>
            {link?.current && <button onClick={() => associate(null)}><Link2Off />解除关联</button>}
          </div>
        </>}
    </DialogContent>
  </Dialog>
}
