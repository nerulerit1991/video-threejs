// The studio's sound-effects library: the names the script writer may use,
// grouped, with what each is for and what to search for. The user downloads
// the files into sound/sfx/ (saved as the name: "long-wind.mp3", or under the
// site's own name); the panel shows which are there. The night barrio's
// insects, frogs, owl, tuko and breeze, and all footsteps, are made by the
// studio and are not listed here.
//   also: other words a downloaded file for it may be named with (all the words
//         of one of them must be in the file's name), e.g. "wind blowing"
//   not:  words that mean a file is something else ("rain" is not "rain storm")
// Pure: used by the app (matching, the checklist, the mix) and by the server
// (the episode prompt, and the sound budget below).

export const SFX_GROUPS = [
  {
    group: 'Weather and outdoors (play under the shot)',
    items: [
      { name: 'long wind', use: 'empty streets, lonely or eerie moments', search: 'wind howling', also: ['wind blowing', 'wind howling', 'harsh wind', 'strong wind'] },
      { name: 'light breeze', use: 'calm outdoor scenes', search: 'light breeze', also: ['gentle wind', 'breeze'] },
      { name: 'rain', use: 'sad or gloomy scenes', search: 'rain ambience', also: ['gentle rain', 'calming rain', 'light rain'], not: ['storm', 'thunder'] },
      { name: 'rain storm', use: 'a storm, a scary night', search: 'rain storm', also: ['rain thunder', 'oncomingstorm', 'thunderstorm'] },
      { name: 'morning birds', use: 'mornings, the school campus', search: 'birds chirping morning', also: ['birds'] },
      { name: 'forest ambience', use: 'trees, a park, a quiet garden by day', search: 'forest ambience', also: ['woods ambience'] },
      { name: 'night crickets', use: 'night in the city or at school', search: 'crickets night', also: ['crickets'] },
      { name: 'sea waves', use: 'the seaside strip', search: 'ocean waves', also: ['waves', 'ocean'] },
    ],
  },
  {
    group: 'Town and school (play under the shot)',
    items: [
      { name: 'city traffic', use: 'busy streets by day', search: 'city traffic ambience', also: ['traffic', 'city streets'] },
      { name: 'crowd chatter', use: 'a market, a plaza, a busy street', search: 'crowd chatter', also: ['crowd'] },
      { name: 'school playground', use: 'school corridor or campus at break time', search: 'school playground children', also: ['playground', 'kids play school'] },
      { name: 'busy classroom', use: 'a class going on', search: 'classroom', also: ['classroom'] },
      { name: 'electric hum', use: 'an empty building, flickering lights', search: 'fluorescent light hum', also: ['industrial hum', 'circuits hum'] },
      { name: 'ceiling fan hum', use: 'a quiet room, a hot afternoon indoors', search: 'ceiling fan', also: ['ceiling fan'] },
    ],
  },
  {
    group: 'Tension and mystery',
    items: [
      { name: 'suspense drone', use: 'under a mystery or a build-up (plays under the shot)', search: 'suspense drone', also: ['drone', 'suspense tension', 'suspense tense'] },
      { name: 'heartbeat', use: 'fear, hiding (plays under the shot)', search: 'heartbeat' },
      { name: 'clock ticking', use: 'waiting, time running out (plays under the shot)', search: 'clock ticking' },
      { name: 'rising tension', use: 'the seconds before a reveal (plays once, builds up)', search: 'suspense riser', also: ['riser', 'rising tension'] },
      { name: 'mystery intro', use: 'the start of a mystery scene', search: 'dark mystery intro', also: ['mystery intro'] },
      { name: 'horror stinger', use: 'a jump scare, a sudden reveal', search: 'horror stinger', also: ['stinger', 'horror impact'] },
      { name: 'creature reveal', use: 'something scary is seen at last', search: 'creature reveal' },
      { name: 'dramatic hit', use: 'a reveal, a big moment, a cut to black', search: 'cinematic hit', also: ['cinematic impact', 'opening hit', 'impact boom'] },
      { name: 'ghost whisper', use: 'something unseen speaks', search: 'ghost whisper', also: ['whisper'] },
      { name: 'creepy laugh', use: 'a child laughing where nobody is', search: 'creepy child laugh', also: ['creepy laughter'] },
      { name: 'distant scream', use: 'something happened far away', search: 'distant scream', also: ['scream'] },
      { name: 'footsteps approaching', use: 'someone else is coming', search: 'footsteps approaching', also: ['steps approaching'] },
      { name: 'bush rustle', use: 'something moves in the plants', search: 'bush rustle', also: ['leaves rustling', 'leaves', 'branch movement'], not: ['helicopter'] },
      { name: 'twig snap', use: 'someone stepped nearby', search: 'twig snap' },
      { name: 'surprise gasp', use: 'a character is startled', search: 'gasp', also: ['gasping', 'gasp'] },
    ],
  },
  {
    group: 'Doors, things and the street',
    items: [
      { name: 'door creak', use: 'a door slowly opens', search: 'door creak', also: ['creaky door', 'opening door', 'door open creak'] },
      { name: 'door slam', use: 'a door shuts hard', search: 'door slam' },
      { name: 'door knock', use: 'someone knocks', search: 'door knock', not: ['fast', 'intense'] },
      { name: 'loud knocking', use: 'someone pounds on the door, urgent or scary', search: 'knocking on door', also: ['fast knocking', 'intense knocking'] },
      { name: 'gate creak', use: 'a metal gate opens', search: 'metal gate creak', also: ['gate opening', 'heavy creak'] },
      { name: 'gate close', use: 'a gate shuts', search: 'gate close', also: ['gate closes'] },
      { name: 'glass breaking', use: 'a window or a glass breaks', search: 'glass break', also: ['breaking glass', 'broken glass'] },
      { name: 'metal clang', use: 'a can or a pipe falls', search: 'metal clang' },
      { name: 'sword slash', use: 'a blade, a fight, a sharp hit', search: 'sword slash', also: ['sword'] },
      { name: 'body fall', use: 'someone falls to the ground', search: 'body fall thud', also: ['body thud'] },
      { name: 'school bell', use: 'class starts or ends', search: 'school bell' },
      { name: 'church bell', use: 'a town at a special hour', search: 'church bell' },
      { name: 'wind chimes', use: 'a calm or an eerie porch (plays under the shot)', search: 'wind chimes', also: ['chimes'] },
      { name: 'phone ring', use: 'a call', search: 'phone ringing', also: ['phone ringing', 'phone ring', 'telephone ring'], not: ['vibration'] },
      { name: 'phone buzz', use: 'a message arrives', search: 'phone buzz vibrate', also: ['phone vibration'] },
      { name: 'distant dog bark', use: 'a quiet night, someone passed by', search: 'dog barking distant', also: ['dog bark distant', 'dog barking'] },
      { name: 'rooster crow', use: 'morning in a Filipino town', search: 'rooster crowing', also: ['rooster'] },
      { name: 'passing motorcycle', use: 'a tricycle or a motorbike goes by', search: 'motorcycle pass by', also: ['motorcycle'] },
      { name: 'passing car', use: 'a car drives by', search: 'car driving by', also: ['car driving'] },
      { name: 'car horn', use: 'a busy street, a near miss', search: 'car horn' },
      { name: 'bicycle bell', use: 'a bike goes by', search: 'bicycle bell' },
      { name: 'passing train', use: 'a train goes by, a railway crossing', search: 'train passing', also: ['train'] },
      { name: 'helicopter', use: 'a helicopter flies over: a search, an emergency', search: 'helicopter flyby' },
      { name: 'thunder', use: 'a storm, a shock', search: 'thunder', not: ['rain', 'storm'] },
    ],
  },
  {
    group: 'Movement and comedy',
    items: [
      { name: 'whoosh', use: 'a fast move, a quick turn', search: 'whoosh' },
      { name: 'shoe skid', use: 'he slides to a stop', search: 'shoe squeak skid', also: ['sneaker squeak', 'shoe squeak'] },
      { name: 'cartoon boing', use: 'a jump, a funny bounce', search: 'cartoon boing', also: ['boing'] },
      { name: 'record scratch', use: 'a funny stop, "wait, what?"', search: 'record scratch' },
      { name: 'magic sparkle', use: 'something magical, a happy surprise', search: 'magic sparkle', also: ['magic spell', 'shine', 'sparkle'] },
      { name: 'bubble pop', use: 'a small funny moment', search: 'pop' },
    ],
  },
]

export const SFX_LIBRARY = SFX_GROUPS.flatMap((g) => g.items.map((it) => ({ ...it, group: g.group })))
export const SFX_NAMES = SFX_LIBRARY.map((it) => it.name)
export const libraryItem = (name) => SFX_LIBRARY.find((it) => it.name === String(name || '').toLowerCase().trim())

// sounds that last (wind, rain, a drone): played under the shot, looped, not once
export const isLasting = (name) =>
  /\b(wind|winds|breeze|rain|crowd|traffic|birds?|insects?|crickets?|river|stream|waves?|sea|ocean|storm|fire|hum|ambience|ambient|city|street|night|forest|room tone|drone|heartbeat|ticking|chatter|classroom|playground)\b/.test(
    String(name || '').toLowerCase(),
  )

/*
 * Sound effects, used, not overused. The writer is asked for this; here it is
 * made true for whatever comes back:
 *   - only library names; when the user has downloaded some, only those
 *   - one lasting sound (a bed: wind, a drone) per scene: the first one named
 *   - at most one one-off sound (a hit: a creak, a stinger) per shot, never in
 *     two shots in a row, and about one for every four shots in all
 *   - cards carry no sounds of their own
 * have: Set of library names the user has files for (may be empty).
 * Returns { shots, dropped: [{ shot, name, why }] }.
 */
export function sfxBudget(shots, have = new Set()) {
  const pictures = shots.filter((s) => !s.card).length
  const maxHits = Math.max(2, Math.ceil(pictures / 4))
  let hits = 0
  let lastHit = -2
  let picture = -1
  let scene
  let bed = null
  const dropped = []
  const out = shots.map((s, i) => {
    if (s.card) {
      if (!s.sfx) return s
      dropped.push(...s.sfx.map((name) => ({ shot: i, name, why: 'a card has no sound of its own' })))
      const { sfx, ...rest } = s
      return rest
    }
    picture++
    if (s.scene !== scene) {
      scene = s.scene
      bed = null
    }
    if (!s.sfx?.length) return s
    const keep = []
    let hitHere = false
    for (const raw of s.sfx) {
      const name = String(raw).toLowerCase().trim()
      const drop = (why) => dropped.push({ shot: i, name, why })
      if (!SFX_NAMES.includes(name)) drop('not in the library')
      else if (have.size && !have.has(name)) drop('not downloaded')
      else if (isLasting(name)) {
        if (bed && bed !== name) drop('one lasting sound per scene')
        else {
          bed = name
          keep.push(name)
        }
      } else if (hitHere) drop('one hit per shot')
      else if (picture - lastHit < 2) drop('hits in two shots in a row')
      else if (hits >= maxHits) drop('enough hits in this episode')
      else {
        hitHere = true
        hits++
        lastHit = picture
        keep.push(name)
      }
    }
    if (keep.length === s.sfx.length) return s
    const { sfx, ...rest } = s
    return keep.length ? { ...rest, sfx: keep } : rest
  })
  return { shots: out, dropped }
}
