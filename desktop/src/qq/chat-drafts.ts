import type { CommunityApi } from './community-types'
export type Draft = { body:string; request:string; reply?:number; file?:CommunityApi['message'][0]['file']; uncertain?:boolean }
export const drafts = new Map<string, Draft>()
export function clearChatDrafts(active?: Set<string>) {
  for (const key of drafts.keys()) if (!active?.has(key)) drafts.delete(key)
}
