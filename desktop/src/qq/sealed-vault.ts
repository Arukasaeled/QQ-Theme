import type { Vault } from './sealed'

// Structured-clone CryptoKeys directly. Never serialize private JWKs or key bytes.
// The account key guards UI mix-ups. Same-origin code still belongs to the trust boundary.
export async function vaultFor(actor:string, save?:Vault):Promise<Vault> {
  if (!/^[a-f0-9]{18}$/.test(actor) || (save && save.actor!==actor)) throw Error('sealed_actor')
  return new Promise((resolve,reject)=>{
    const open = indexedDB.open('orca-qq-letters-v1',1)
    const fail = () => reject(Error('sealed_store'))
    open.onupgradeneeded = ()=>open.result.createObjectStore('vaults')
    open.onerror = fail
    open.onblocked = fail
    open.onsuccess = ()=>{
      const db = open.result
      try {
        const tx = db.transaction('vaults',save?'readwrite':'readonly')
        const store = tx.objectStore('vaults')
        const request = store.get(actor)
        let next:Vault
        let reason = 'sealed_store'
        tx.oncomplete = ()=>resolve(next)
        tx.onabort = ()=>reject(Error(reason))
        request.onsuccess = ()=>{
          const stored:Vault = request.result ?? { actor,revision:0,contacts:[],retired:[] }
          if (stored.actor!==actor || !Number.isSafeInteger(stored.revision)) { tx.abort(); return }
          if (save && stored.revision!==save.revision) {
            reason = 'sealed_stale'
            tx.abort()
            return
          }
          next = save ? { ...save,revision:save.revision+1 } : stored
          if (save) store.put(next,actor)
        }
      } catch { fail() }
      finally { db.close() }
    }
  })
}
