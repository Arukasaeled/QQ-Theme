import { useEffect } from 'react'

const scrollers = '[data-qq-chat] [data-native-chat-scroll], .qq-conversations > .scrollbar-sleek'

/** One subscription per window, including split transcripts and virtualized lists. */
export function useQQScrollbars(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return
    const root = document.documentElement
    const active = new Map<HTMLElement, number | undefined>()
    const intent = new WeakMap<HTMLElement, number>()
    let drag: HTMLElement | null = null
    let initialized = false

    function hide(el: HTMLElement) {
      window.clearTimeout(active.get(el))
      active.delete(el)
      delete el.dataset.scrolling
    }
    function reset() {
      drag = null
      for (const el of active.keys()) hide(el)
    }
    function setMaximized(maximized: boolean) {
      initialized = true
      reset()
      root.toggleAttribute('data-qq-windowed', !maximized)
    }
    const unsubscribe = window.api.ui.onMaximizeChanged(setMaximized)
    void window.api.ui.isMaximized().then((value) => {
      if (!initialized) setMaximized(value)
    })

    function input(event: Event) {
      if (!root.hasAttribute('data-qq-windowed') || !(event.target instanceof Element)) return
      if (event instanceof KeyboardEvent &&
          !['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown', ' '].includes(event.key)) return
      const el = event.target.closest<HTMLElement>(scrollers)
      if (!el) return
      if (event instanceof PointerEvent) {
        if (event.target !== el || event.button !== 0) return
        const x = event.clientX - el.getBoundingClientRect().left - el.clientLeft
        if (x >= 0 && x < el.clientWidth) return
        drag = el
        window.clearTimeout(active.get(el))
      }
      intent.set(el, performance.now() + 400)
    }
    function scheduleHide(el: HTMLElement) {
      if (el === drag || !active.has(el)) return
      window.clearTimeout(active.get(el))
      active.set(el, window.setTimeout(() => hide(el), 800))
    }
    function release() {
      const el = drag
      drag = null
      if (el) scheduleHide(el)
    }
    function scroll(event: Event) {
      const el = event.target
      if (!(el instanceof HTMLElement) || !root.hasAttribute('data-qq-windowed')) return
      // Ignore scroll restoration and incoming messages, but follow a touchpad glide to its end.
      if (!active.has(el) && el !== drag && (intent.get(el) ?? 0) < performance.now()) return
      if (!active.has(el)) {
        el.dataset.scrolling = 'true'
        active.set(el, undefined)
      }
      scheduleHide(el)
    }
    const controller = new AbortController()
    const options = { capture: true, passive: true, signal: controller.signal }
    for (const type of ['wheel', 'touchmove', 'keydown', 'pointerdown']) {
      document.addEventListener(type, input, options)
    }
    document.addEventListener('scroll', scroll, options)
    window.addEventListener('pointerup', release, options)
    window.addEventListener('pointercancel', release, options)
    window.addEventListener('blur', reset, { signal: controller.signal })
    return () => {
      initialized = true
      unsubscribe()
      controller.abort()
      reset()
      root.removeAttribute('data-qq-windowed')
    }
  }, [enabled])
}
