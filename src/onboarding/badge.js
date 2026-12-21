// The tutorial's control badge: whatever the tutorial highlights also shows HOW to use it. One small DOM card
// (0 draw calls) with the control drawn on it and a short label:
//   keyboard  keycaps ([G], [Q]...), "HOLD" with a filling bar for a held key
//   mouse     a mouse with the left / right button lit: click, hold (fills) or hold-then-let-go (animated)
//   touch     a finger on the real on-screen button: tap, hold, or slide up / down (for the THR / BRK sliders)
// It points at the thing to use: the on-screen button (touch), the 3D control in the cab (cab.screenOf, the
// throttle / brake levers, the firebox door, the coal, the gauge), or, with nothing to point at, it docks in the
// caption column. The layout of the cab and the HUD is not touched: the card floats above them.
//
// Badge specs live in BADGES (tutorial.js picks one by name). Nothing allocates per frame: the DOM changes only
// when the badge or its position changes.

export const BADGES = {
  gauge: { kb: { text: 'Steam gauge: keep the needle in the GREEN' }, tap: { text: 'Steam gauge: keep the needle in the GREEN' }, cab: 'gauge' },
  door: { kb: { keys: ['G'], act: 'press', text: 'Firebox door' }, tap: { finger: 'tap', text: 'Tap DOOR' }, cab: 'door', dom: '.hud-btn.door' },
  shovel: { kb: { keys: ['C'], act: 'hold', text: 'Hold, let go in the GREEN' }, tap: { finger: 'hold', text: 'Hold, let go in the GREEN' }, cab: 'coal', dom: '.hud-btn.shovel' },
  brakeOff: { kb: { keys: ['Z'], act: 'hold', text: 'Brake OFF' }, tap: { finger: 'down', text: 'Slide BRK all the way down' }, cab: 'brake', dom: '.cab-panel .brake' },
  brakeOn: { kb: { keys: ['X'], act: 'hold', text: 'Brake ON' }, tap: { finger: 'up', text: 'Slide BRK up to brake' }, cab: 'brake', dom: '.cab-panel .brake' },
  throttleUp: { kb: { keys: ['E'], act: 'hold', text: 'Throttle open' }, tap: { finger: 'up', text: 'Push THR up' }, cab: 'throttle', dom: '.cab-panel .throttle' },
  throttleDown: { kb: { keys: ['Q'], act: 'hold', text: 'Throttle closed: to 0' }, tap: { finger: 'down', text: 'Pull THR down to 0' }, cab: 'throttle', dom: '.cab-panel .throttle' },
  reverse: { kb: { keys: ['Q'], act: 'hold', text: 'Past 0 = REV: back up' }, tap: { finger: 'down', text: 'Pull THR below 0 (REV)' }, cab: 'throttle', dom: '.cab-panel .throttle' },
  creep: { kb: { keys: ['E'], act: 'press', text: 'A touch of throttle: creep forward' }, tap: { finger: 'up', text: 'Nudge THR up a little' }, cab: 'throttle', dom: '.cab-panel .throttle' },
  valve: { kb: { keys: ['J'], act: 'press', text: 'Water valve' }, tap: { finger: 'tap', text: 'Tap WATER' }, cab: 'valve', dom: '.hud-btn.water' },
  board: { kb: { keys: ['F'], act: 'press', text: 'Climb down / climb in' }, tap: { finger: 'tap', text: 'Tap the button' }, dom: '.hud-btn.climb:not(.pull)' },
  read: { kb: { keys: ['E'], act: 'press', text: 'Read the Wanted posters (at the board)' }, tap: { finger: 'tap', text: 'Tap READ POSTERS (at the board)' }, dom: '.hud-btn.read' },
  table: { kb: { keys: ['W', 'A', 'S', 'D'], act: 'press', text: 'Walk to the table by the train' }, tap: { finger: 'hold', text: 'Walk with the left stick to the table' } },
  decide: { kb: { keys: ['B', 'M'], act: 'press', text: 'B board an honest one · M M arrest the scar' }, tap: { finger: 'tap', text: 'Board the honest · Arrest (twice) the scar' }, dom: '.insp-bar' },
  arrest: { kb: { keys: ['M'], act: 'press', text: 'Arrest: press twice' }, tap: { finger: 'tap', text: 'Tap Arrest twice' }, dom: '.insp-bar .bad' },
  posters: { kb: { keys: ['G'], act: 'press', text: 'Look at the poster again' }, tap: { finger: 'tap', text: 'Tap Posters' }, dom: '.insp-bar .posters' },
  lasso: { kb: { keys: ['2'], act: 'press', text: 'Take the lasso' }, tap: { finger: 'tap', text: 'Tap LASSO' }, dom: '.las-tool' },
  swing: { kb: { mouse: 'left', act: 'hold', text: 'Hold to swing the loop' }, tap: { finger: 'hold', text: 'Hold SWING' }, dom: '.las-swing' },
  throw: { kb: { mouse: 'left', act: 'release', text: 'Aim at a rider, then let go' }, tap: { finger: 'release', text: 'Aim, then let go of SWING' }, dom: '.las-swing' },
  gun: { kb: { keys: ['1'], mouse: 'both', act: 'press', text: 'Revolver: right-click aim, left-click fire, Q reload' }, tap: { finger: 'tap', text: 'GUN, then ZOOM to aim, FIRE to shoot' }, dom: '.cmb-gun' },
  hammer: { kb: { mouse: 'left', act: 'click', text: 'Click each glowing leak' }, tap: { finger: 'tap', text: 'Tap each glowing leak' } },
  cover: { kb: { text: 'Hurt: get behind the cab, health comes back' }, tap: { text: 'Hurt: get behind the cab, health comes back' } },
  tower: { kb: { keys: ['W', 'A', 'S', 'D'], act: 'press', text: 'Walk to the water tower chain' }, tap: { finger: 'hold', text: 'Walk to the water tower chain' } },
  pull: { kb: { keys: ['E'], act: 'hold', text: 'Hold to pull the spout chain' }, tap: { finger: 'hold', text: 'Hold PULL CHAIN' }, dom: '.hud-btn.climb.pull:not(.read)' },
  buyCoal: { kb: { keys: ['I'], act: 'press', text: 'Buy coal (from the cash box)' }, tap: { finger: 'tap', text: 'Tap BUY COAL' }, dom: '.run-shop .run-shop-info + .run-btn' },
  outCab: { kb: { keys: ['F'], act: 'press', text: 'Step out of the cab' }, tap: { finger: 'tap', text: 'Tap LEAVE' }, dom: '.hud-btn.leave' },
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)

export function createBadge({ cab, dock, dockBefore = null }) {
  const el = document.createElement('div')
  el.className = 'tut-badge hidden'
  el.innerHTML = '<div class="tb-ctl"></div><div class="tb-txt"></div><i class="tb-arrow"></i>'
  const ctl = el.children[0]
  const txt = el.children[1]
  const arrow = el.children[2]
  document.body.appendChild(el)

  const st = { name: '', touch: null, urgent: false, mode: '', domEl: null, domSel: '', w: 0, h: 0, x: -1, y: -1, ax: -1, below: null, on: false, dockUntil: 0 }
  const pt = { x: 0, y: 0, l: 0, cy: 0, dom: false, on: false }

  function render(spec, touch) {
    const s = touch ? spec.tap : spec.kb
    let html = ''
    if (touch) {
      if (s.finger) html = `<span class="tb-finger ${s.finger}"><i></i></span>`
    } else {
      if (s.keys) html += s.keys.map((k) => `<kbd class="tb-key${s.act === 'hold' ? ' hold' : ''}">${k}</kbd>`).join('')
      if (s.act === 'hold' && s.keys) html += '<span class="tb-hold">HOLD<i></i></span>'
      if (s.mouse) html += `<span class="tb-mouse ${s.mouse} ${s.act}"><i class="l"></i><i class="r"></i></span>`
    }
    ctl.innerHTML = html
    ctl.classList.toggle('hidden', !html)
    txt.textContent = s.text
    st.domSel = touch ? spec.dom ?? '' : ''
    st.domEl = null
    st.w = st.h = 0 // measure again
  }

  function setMode(mode) {
    if (mode === st.mode) return
    st.mode = mode
    if (mode === 'dock') {
      if (el.parentNode !== dock) dock.insertBefore(el, dockBefore ?? dock.firstChild)
      el.classList.add('docked')
      el.style.transform = ''
    } else {
      if (el.parentNode !== document.body) document.body.appendChild(el)
      el.classList.remove('docked')
    }
    st.x = st.y = st.ax = -1
    st.below = null
    st.w = st.h = 0
  }

  // Where the badge should point: a visible on-screen button (touch), else the 3D control in the cab.
  function anchor(spec) {
    if (st.domSel) {
      if (!st.domEl || !st.domEl.isConnected) st.domEl = document.querySelector(st.domSel)
      const d = st.domEl
      if (d && d.offsetParent !== null) {
        const r = d.getBoundingClientRect()
        if (r.width > 0 && r.height > 0) {
          pt.x = r.left + r.width / 2
          pt.y = r.top
          pt.l = r.left
          pt.cy = r.top + r.height / 2
          pt.dom = true
          pt.on = true
          return pt
        }
      }
    }
    pt.dom = false
    if (spec.cab && cab) return cab.screenOf(spec.cab, pt)
    pt.on = false
    return pt
  }

  return {
    // name: a BADGES key, or '' to hide. urgent: a stronger pulse (the player is stuck or did it wrong).
    show(name, urgent = false) {
      const touch = document.body.classList.contains('touch-ui')
      if (name !== st.name || touch !== st.touch) {
        st.name = name
        st.touch = touch
        if (name && BADGES[name]) {
          render(BADGES[name], touch)
          el.classList.remove('hidden')
          // Pop in again for a new badge.
          el.classList.remove('pop')
          void el.offsetWidth
          el.classList.add('pop')
        } else el.classList.add('hidden')
      }
      if (urgent !== st.urgent) {
        st.urgent = urgent
        el.classList.toggle('urgent', urgent)
      }
    },
    hide() {
      this.show('')
    },
    get name() {
      return st.name
    },
    // Every frame while the tutorial runs: follow the control.
    update() {
      if (!st.name) return
      const a = anchor(BADGES[st.name])
      if (!st.w) {
        st.w = el.offsetWidth
        st.h = el.offsetHeight
      }
      // On a touch screen the controls fill the bottom of the screen: the badge never floats over them. It docks
      // in the caption column (the real button glows) and shows the finger gesture there.
      if (!a.on || st.touch) {
        setMode('dock')
        return
      }
      const W = window.innerWidth
      const H = window.innerHeight
      const now = performance.now()
      if (st.mode === 'dock' && now < st.dockUntil) return
      const r = dock.offsetParent !== null ? dock.getBoundingClientRect() : null
      const hits = (x, y) => !!r && x < r.right && x + st.w > r.left && y < r.bottom && y + st.h > r.top
      // Above the control (below it when there is no room above); for an on-screen button, else to its left;
      // never over the step box or Gus's line: then it docks under the step box (and stays a moment, no flicker).
      let side = ''
      let below = a.y - st.h - 16 < 8
      let x = Math.round(clamp(a.x - st.w / 2, 8, W - st.w - 8))
      let y = Math.round(below ? clamp(a.y + 30, 8, H - st.h - 8) : a.y - st.h - 16)
      if (hits(x, y) && a.dom) {
        side = 'left'
        below = false
        x = Math.round(a.l - st.w - 14)
        y = Math.round(clamp(a.cy - st.h / 2, 8, H - st.h - 8))
        if (x < 8 || hits(x, y)) side = 'none'
      }
      if (side === 'none' || (!side && hits(x, y))) {
        if (st.mode !== 'dock') st.dockUntil = now + 1200
        setMode('dock')
        return
      }
      setMode('float')
      const ax = side ? 0 : Math.round(clamp(a.x - x, 14, st.w - 14))
      if (x !== st.x || y !== st.y) {
        st.x = x
        st.y = y
        el.style.transform = `translate(${x}px, ${y}px)`
      }
      if (ax !== st.ax) {
        st.ax = ax
        arrow.style.left = side ? '' : `${ax}px`
      }
      const cls = side ? 'side' : below ? 'below' : ''
      if (cls !== st.below) {
        st.below = cls
        el.classList.toggle('below', cls === 'below')
        el.classList.toggle('side', cls === 'side')
      }
    },
    el,
  }
}
