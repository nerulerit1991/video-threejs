// The character look. Only colors and accessories (hat, glasses) change in the UI.
import { MESH_HAIR_CUTS, MESH_HAIR_LABELS } from '../sdf/haircuts.js'

// Head accessories.
export const HAT_STYLES = ['none', 'ninja', 'cap']
export const HAT_LABELS = { none: 'None', ninja: 'Ninja', cap: 'Cap' }
// Tops (see src/chibi/character.js).
export const TOP_STYLES = ['sweater', 'hoodie', 'sando']
export const TOP_LABELS = { sweater: 'Sweater', hoodie: 'Hoodie', sando: 'Sando' }
// Hairstyles of the sculpted head (see src/sdf/model.js), then the hairs that
// come as 3D meshes from the reference folder (see src/sdf/haircuts.js).
export const HAIR_CUTS = ['messy', 'swept', 'spiky', 'buzz', ...MESH_HAIR_CUTS]
export const HAIR_CUT_LABELS = {
  messy: 'Messy',
  swept: 'Side-swept',
  spiky: 'Spiky',
  buzz: 'Buzz cut',
  ...MESH_HAIR_LABELS,
}
// Hair colour swatches.
export const HAIR_COLORS = {
  Black: '#1c1a1d',
  Brown: '#5a3a24',
  Yellow: '#e0c060',
  Red: '#a8332c',
  'Dark orange': '#c0571f',
  Grey: '#8d8b90',
}

// The one character: 3D chibi with the drawn anime face and messy hair.
export const PRESETS = {
  Chibi: {
    head: 'sculpted', style: 'drawn', hat: 'ninja', hatColor: '#c0392b', skin: '#f4c9ae', hair: '#1c1a1d', hairCut: 'messy', hairStyle: 'quiff', eyes: '#56504f', eyeSize: 1,
    top: '#3e5a7e', topStyle: 'sweater', bottom: '#2a2e38', bottomStyle: 'pants', shoes: '#e9e9e9', glasses: false,
  },
}

export const DEFAULT_PRESET = 'Chibi'
