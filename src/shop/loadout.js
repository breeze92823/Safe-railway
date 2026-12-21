import { BOILER, ENGINE, LASSO, SHOP, WEAPONS, levelStat } from '../config.js'
import { currentRoute, tenderShovels } from '../routes.js'
import { ITEMS, levelOf, owns } from '../save/progress.js'
import { GEAR } from './gear.js'

// Puts what the player owns and wears into the game (Phase 10), at once and only when it changes:
//   - Upgrades set the live tunables the systems already read each use (LASSO.range, BOILER.warning,
//     ENGINE.brakeLag, BOILER.start.coal, WEAPONS.rifle.reloadTime ...), always from the base values saved here at start, so
//     applying twice (or after a refund by the server) can never stack. Part D: an item's level picks its numbers
//     (LEVELS.stats, level 1 = the Phase 10 upgrade).
//   - Equipped items call into their system: the gun in hand, the engine paint, the coat sleeves
//     on the gun hand, the whistle sound. Gear (spyglass, plates) goes into GEAR (shop/gear.js).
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

export function createLoadout({ gun, train, sfx, plates: platesView = null }) {
  let key = ''
  let last = null
  return {
    // A new route changes the tender (it is sized in legs of that route).
    setRoute() {
      if (last) this.apply(last, true)
    },
    apply(p, force = false) {
      last = p
      const k = `${currentRoute().id}|${p.owned.join(',')}|${Object.keys(p.train).join(',')}|${Object.values(p.equipped).join(',')}|${JSON.stringify(p.levels ?? {})}`
      if (k === key && !force) return false
      key = k
      // Weapons.
      const lasso = levelOf(p, 'lasso2')
      LASSO.range = lasso ? levelStat('lasso2', 'range', lasso) : BASE.range
      LASSO.railRange = lasso ? levelStat('lasso2', 'railRange', lasso) : BASE.railRange
      LASSO.drag.closing = lasso ? levelStat('lasso2', 'closing', lasso) : BASE.closing
      LASSO.tug.rider.pull = lasso ? levelStat('lasso2', 'pull', lasso) : BASE.pull
      const rifle = Math.max(1, levelOf(p, 'rifle'))
      WEAPONS.rifle.reloadTime = levelStat('rifle', 'reloadTime', rifle)
      WEAPONS.rifle.range = levelStat('rifle', 'range', rifle)
      const shotgun = Math.max(1, levelOf(p, 'shotgun'))
      WEAPONS.shotgun.pellets = levelStat('shotgun', 'pellets', shotgun)
      WEAPONS.shotgun.range = levelStat('shotgun', 'range', shotgun)
      gun.setOwned({ rifle: owns(p, 'rifle'), shotgun: owns(p, 'shotgun') })
      gun.setWeapon(p.equipped.gun)
      GEAR.spyglass = owns(p, 'spyglass')
      // Train.
      const boiler = levelOf(p, 'boiler')
      const brake = levelOf(p, 'brake')
      BOILER.warning = boiler ? levelStat('boiler', 'warning', boiler) : BASE.warning
      ENGINE.brakeLag = brake ? levelStat('brake', 'brakeLag', brake) : BASE.brakeLag
      BOILER.start.coal = tenderShovels(currentRoute(), owns(p, 'tender'))
      const plates = levelOf(p, 'plates')
      GEAR.plates = plates ? levelStat('plates', 'block', plates) : 0
      platesView?.set(plates > 0)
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
