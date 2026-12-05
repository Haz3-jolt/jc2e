// The table's layers, bottom to top. Each layer is a component that reads the session itself and positions pieces in board points.
import type { ComponentType } from 'preact'
import { ArmiesLayer } from './ArmiesLayer.js'
import { CourtLayer } from './CourtLayer.js'
import { GhostLayer } from './GhostLayer.js'
import { MapLayer } from './MapLayer.js'
import { OfficesLayer } from './OfficesLayer.js'
import { PrizesLayer } from './PrizesLayer.js'
import { SpectateLayer } from './SpectateLayer.js'
import { TracksLayer } from './TracksLayer.js'
import { DragLayer } from '../drag/DragLayer.js'

export const LAYERS: { id: string; C: ComponentType }[] = [
  { id: 'map', C: MapLayer },
  { id: 'armies', C: ArmiesLayer },
  { id: 'court', C: CourtLayer },
  { id: 'prizes', C: PrizesLayer },
  { id: 'offices', C: OfficesLayer },
  { id: 'tracks', C: TracksLayer },
  { id: 'ghost', C: GhostLayer },
  { id: 'spectate', C: SpectateLayer },
  { id: 'drag', C: DragLayer },
]
