import { useEffect } from 'react'

export function motionEnabled() {
  return document.documentElement.dataset.qqMotion === 'auto' &&
    !window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

// Semi-implicit Euler, bounded substeps even when frames are missed. Keep the
// hit region fixed and transfer velocity when the pointer changes direction.
const spring = { stiffness: 510, damping: 32, step: 1 / 120 }
export function useRailPhysics(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return
    type Body = { x: number; y: number; vx: number; vy: number; tx: number; ty: number }
    const bodies = new Map<SVGSVGElement, Body>()
    let frame = 0
    let previous = 0
    let over: SVGSVGElement | null = null
    function clear() {
      cancelAnimationFrame(frame)
      frame = 0
      for (const icon of bodies.keys()) icon.style.removeProperty('translate')
      bodies.clear()
      over = null
    }
    function draw(now: number) {
      frame = 0
      if (!motionEnabled()) return clear()
      const dt = Math.min(0.05, Math.max(0, now - previous) / 1000)
      previous = now
      let moving = false
      for (const [icon, b] of bodies) {
        for (let t = dt; t > 0; t -= spring.step) {
          const h = Math.min(t, spring.step)
          b.vx += ((b.tx - b.x) * spring.stiffness - b.vx * spring.damping) * h
          b.vy += ((b.ty - b.y) * spring.stiffness - b.vy * spring.damping) * h
          b.x += b.vx * h
          b.y += b.vy * h
        }
        if (!icon.isConnected || (Math.hypot(b.tx - b.x, b.ty - b.y) < .015 && Math.hypot(b.vx,b.vy) < .25)) {
          if (icon !== over || !icon.isConnected) {
            icon.style.removeProperty('translate')
            bodies.delete(icon)
            continue
          }
        } else moving = true
        icon.style.translate = b.x.toFixed(2) + 'px ' + b.y.toFixed(2) + 'px'
      }
      if (moving) frame = requestAnimationFrame(draw)
    }
    function move(e?: PointerEvent) {
      const button = e?.pointerType === 'mouse' && !e.buttons && e.target instanceof Element
        ? e.target.closest<HTMLButtonElement>('.qq-navigation > button:enabled') : null
      const icon = button?.querySelector('svg') ?? null
      if (!over && !icon) return
      if (!motionEnabled()) return clear()
      const last = over && bodies.get(over)
      if (last) last.tx = last.ty = 0
      over = icon
      if (button && icon && e) {
        const rect = button.getBoundingClientRect()
        const b = bodies.get(icon) ?? { x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0 }
        b.tx = (e.clientX - rect.left - rect.width / 2) * .19
        b.ty = (e.clientY - rect.top - rect.height / 2) * .19
        bodies.set(icon, b)
      }
      if (!frame) {
        previous = performance.now()
        frame = requestAnimationFrame(draw)
      }
    }
    const out = () => move()
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const observer = new MutationObserver(clear)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-qq-motion'] })
    media.addEventListener('change', clear)
    window.addEventListener('pointermove', move, { passive: true })
    window.addEventListener('blur', out)
    document.addEventListener('pointerleave', out)
    return () => {
      observer.disconnect()
      media.removeEventListener('change', clear)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('blur', out)
      document.removeEventListener('pointerleave', out)
      clear()
    }
  }, [enabled])
}

export function settleDrag(label: HTMLElement | null, source: HTMLElement, accepted: boolean) {
  if (!label || !source.isConnected || !motionEnabled()) return
  const from = label.getBoundingClientRect()
  const to = source.getBoundingClientRect()
  const ghost = label.cloneNode(true) as HTMLElement
  ghost.setAttribute('aria-hidden', 'true')
  Object.assign(ghost.style, { position: 'fixed', pointerEvents: 'none', zIndex: '9999' })
  document.body.append(ghost)
  const x = accepted ? 0 : to.left + 20 - from.left
  const y = accepted ? -6 : to.top + (to.height - from.height) / 2 - from.top
  const animation = ghost.animate([
    { transform: 'translate(0,0)', opacity: 1 },
    { transform: 'translate(' + x + 'px,' + y + 'px) scale(.88)', opacity: 0 }
  ], { duration: accepted ? 130 : 240, easing: 'cubic-bezier(.18,.75,.2,1)' })
  animation.onfinish = animation.oncancel = () => ghost.remove()
}
