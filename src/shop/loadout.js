import { BOILER, ENGINE, LASSO, SHOP, UPGRADES } from '../config.js'
import { currentRoute, tenderShovels } from '../routes.js'
import { ITEMS, owns } from '../save/progress.js'

// Puts what the player owns and wears into the game (Phase 10), at once and only when it changes:
//   - Upgrades set the live tunables the systems already read each use (LASSO.range, BOILER.warning,
//     ENGINE.brakeLag, BOILER.start.coal), always from the base values saved here at start, so
//     applying twice (or after a refund by the server) can never stack.
//   - Equipped items call into their system: the gun in hand, the engine paint, the coat sleeves
//     on the gun hand, the whistle sound.
// Nothing here runs per frame.

const BASE = {
  range: LASSO.range,
  railRange: LASSO.railRange,
  closing: LASSO.drag.closing,
  pull: LASSO.tug.rider.pull,
  warning: BOILER.warning,
  brakeLag: ENGINE.brakeLag,
  coal: BOILER.start.coal,
}
export const baseValues = BASE

export function createLoadout({ gun, train, sfx }) {
  let key = ''
  let last = null
  return {
    // A new route changes the tender (it is sized in legs of that route).
    setRoute() {
      if (last) this.apply(last, true)
    },
    apply(p, force = false) {
      last = p
      const k = `${currentRoute().id}|${p.owned.join(',')}|${Object.keys(p.train).join(',')}|${Object.values(p.equipped).join(',')}`
      if (k === key && !force) return false
      key = k
      // Weapons.
      const lasso2 = owns(p, 'lasso2')
      const L = UPGRADES.lasso2
      LASSO.range = lasso2 ? L.range : BASE.range
      LASSO.railRange = lasso2 ? L.railRange : BASE.railRange
      LASSO.drag.closing = lasso2 ? L.closing : BASE.closing
      LASSO.tug.rider.pull = lasso2 ? L.pull : BASE.pull
      gun.setOwned({ rifle: owns(p, 'rifle') })
      gun.setWeapon(p.equipped.gun)
      // Train.
      BOILER.warning = owns(p, 'boiler') ? UPGRADES.boiler.warning : BASE.warning
      ENGINE.brakeLag = owns(p, 'brake') ? UPGRADES.brake.brakeLag : BASE.brakeLag
      BOILER.start.coal = tenderShovels(currentRoute(), owns(p, 'tender'))
      // Cosmetics.
      const paint = ITEMS.get(p.equipped.paint) ?? ITEMS.get(SHOP.defaults.paint)
      train.setPaint(paint.color)
      const coat = ITEMS.get(p.equipped.coat) ?? ITEMS.get(SHOP.defaults.coat)
      gun.aim.setSleeve(coat.color)
      sfx.setWhistle(p.equipped.whistle)
      return true
    },
  }
}
