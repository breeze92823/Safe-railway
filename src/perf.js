import { ADAPTIVE, COARSE_POINTER } from './config.js'

// Frame-rate counter overlay (fps, frame time, draw calls, triangles, preset) and
// adaptive quality: when the frame rate stays under target for ADAPTIVE.window
// seconds, onLow fires (main steps the preset down one notch, silently).
// The overlay shows when the `show_fps` setting is on (always in dev builds).
export function createPerf(renderer) {
  const el = document.createElement('div')
  el.style.cssText = [
    'position:fixed',
    'top:calc(env(safe-area-inset-top, 0px) + 8px)',
    'left:50%',
    'transform:translateX(-50%)',
    'z-index:20',
    'pointer-events:none',
    'font:600 clamp(10px, 2.8vmin, 13px)/1.3 Fredoka, system-ui, sans-serif',
    'color:#fff',
    'background:rgba(20,12,6,0.55)',
    'padding:3px 10px',
    'border-radius:8px',
    'text-align:center',
    // Stays clear of the touch buttons in the top-right corner on narrow screens.
    'max-width:calc(100vw - 2 * (env(safe-area-inset-right, 0px) + 130px))',
    'display:none',
  ].join(';')
  document.body.appendChild(el)

  renderer.info.autoReset = false
  let frames = 0
  let time = 0
  let worst = 0
  let low = 0
  let warm = ADAPTIVE.warmup
  let visible = false
  let preset = ''
  let lowListener = null
  const target = COARSE_POINTER ? ADAPTIVE.coarseTargetFps : ADAPTIVE.targetFps
  let calls = 0
  let tris = 0

  document.addEventListener('visibilitychange', () => {
    warm = Math.max(warm, 3) // a tab switch is not slowness
  })

  return {
    setVisible(on) {
      visible = on
      el.style.display = on ? 'block' : 'none'
    },
    setPreset(name) {
      preset = name
      warm = ADAPTIVE.warmup
      low = 0
    },
    onLow(fn) {
      lowListener = fn
    },
    // Call at the start of each frame, before rendering.
    begin() {
      renderer.info.reset()
    },
    // Call after rendering with the frame's dt.
    end(dt) {
      calls = Math.max(calls, renderer.info.render.calls)
      tris = Math.max(tris, renderer.info.render.triangles)
      frames++
      time += dt
      worst = Math.max(worst, dt)
      if (time < 1) return
      const fps = frames / time
      if (visible) el.textContent = `${fps.toFixed(0)} fps · ${(worst * 1000).toFixed(0)} ms max · ${calls} draws · ${(tris / 1000).toFixed(0)}k tris · ${preset}`
      if (warm > 0) warm -= time
      else if (fps < target) {
        low += time
        if (low >= ADAPTIVE.window) {
          low = 0
          warm = ADAPTIVE.warmup
          lowListener?.()
        }
      } else low = 0
      frames = 0
      time = 0
      worst = 0
      calls = 0
      tris = 0
    },
  }
}
