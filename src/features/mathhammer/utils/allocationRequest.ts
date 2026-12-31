import type { CombatModifiers } from '../types'
import type { AllocationInput } from './allocation'

/** An `AllocationInput` that can be sent to a worker: the modifiers as a table, not a function. */
export interface AllocationRequest extends Omit<AllocationInput, 'modsFor'> {
  /** `mods[weapon][group]` */
  mods: CombatModifiers[][]
}
