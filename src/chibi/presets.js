// The character look. Only colors and accessories (hat, glasses) change in the UI.
import { MESH_HAIR_CUTS, MESH_HAIR_LABELS } from '../sdf/haircuts.js'

// Head accessories.
export const FACE_SHAPES = ['default', 'square', 'oval', 'diamond']
export const FACE_SHAPE_LABELS = { default: 'Default (round)', square: 'Square', oval: 'Oval', diamond: 'Diamond' }

export const HAT_STYLES = ['none', 'ninja', 'cap']
export const HAT_LABELS = { none: 'None', ninja: 'Ninja', cap: 'Cap' }
// Tops (see src/chibi/character.js).
export const TOP_STYLES = ['sweater', 'hoodie', 'sando', 'dress']
export const TOP_LABELS = { sweater: 'Sweater', hoodie: 'Hoodie', sando: 'Sando', dress: 'Dress' }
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
// Hair options per gender: each list shows only that gender's cuts.
// Near-identical bobs (bob-10, neat, soft, long, straight: the same rounded
// bob as short-bob seen from the front and back) are folded into "Bob";
// a saved character that still uses one keeps it.
export const HAIR_BY_GENDER = {
  male: ['messy', 'swept', 'spiky', 'buzz', 'anime-boy', 'short-fringe', 'parted-fringe', 'short-crop', 'layered-short', 'wavy-short', 'boyish-short', 'thin-cap'],
  female: ['anime-girl', 'long-straight', 'long-tails', 'twin-tails', 'updo-pins', 'short-bob', 'bob-long-back', 'bob-12', 'rounded-bob', 'classic-bob', 'pixie'],
}
export const hairCutsFor = (gender, current) => {
  const list = HAIR_BY_GENDER[gender === 'female' ? 'female' : 'male']
  return current && !list.includes(current) && HAIR_CUTS.includes(current) ? [...list, current] : list
}
HAIR_CUT_LABELS['short-bob'] = 'Bob'
HAIR_CUT_LABELS['bob-12'] = 'Side-part bob'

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
    top: '#3e5a7e', topStyle: 'sweater', bottom: '#2a2e38', bottomStyle: 'pants', shoes: '#e9e9e9', glasses: false, faceShape: 'default', beard: false, mustache: false,
  },
}

export const DEFAULT_PRESET = 'Chibi'

// A new girl starts from this look (the boy from PRESETS.Chibi).
export const FEMALE_LOOK = {
  ...PRESETS.Chibi,
  hat: 'none', hair: '#3a2418', hairCut: 'anime-girl', eyes: '#6b4a3a', top: '#d46a8c', topStyle: 'dress', bottom: '#33384a', shoes: '#f2e6e8',
}
export const lookFor = (gender) => ({ ...(gender === 'female' ? FEMALE_LOOK : PRESETS.Chibi), gender })
