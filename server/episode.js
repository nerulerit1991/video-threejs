// Episode prompt → shot list, written by Claude.
//
// Same connection as ai-workspace/jira-figma-ui-checker: the Claude Agent SDK
// on this PC, signed in with your Claude Code login (or ANTHROPIC_API_KEY in
// .env). One text-only turn: no tools, no MCP servers, no project settings.
// Only the episode description, the backdrop name and the allowed choices are
// sent. The answer is checked field by field before it reaches the studio.
import { query } from '@anthropic-ai/claude-agent-sdk'
import { steadyGrades } from '../src/steadyGrade.js'
import { noDeadAir } from '../src/deadAir.js'
import { SFX_GROUPS, SFX_NAMES, sfxBudget } from '../src/audio/sfxLibrary.js'
import { DIRECTOR_SYSTEM, directorPrompt, readDirection } from './narrationDirector.js'

// Env vars set when this server is started from inside another Claude Code
// session (e.g. the desktop app) make the SDK expect host-provided auth and
// skip your own login, so they are left out.
const HOST_SESSION_VAR = /^(CLAUDECODE|CLAUDE_CODE_|CLAUDE_AGENT_SDK_|CLAUDE_PID|CLAUDE_EFFORT|CLAUDE_PREVIEW_)/
const cleanEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !HOST_SESSION_VAR.test(k)))

const MAX_PROMPT = 4000
const MAX_SHOTS = 20
const MAX_CAST = 4
// About how fast the narrator speaks (words per second) at the storytelling pace.
const WORDS_PER_SEC = { tl: 2.7, en: 2.7 } // measured on the edge voices (about 2.6 to 3)
const LINE_DELAY = 0.25 // the line starts this long into its shot (narration.js)

// Who can be on screen: one chibi, or a small cast (each with a fixed look and voice).
const cleanName = (v) => String(v || '').replace(/[^\p{L}\p{N} .'-]/gu, '').trim().slice(0, 30)
function castList(body) {
  const list = (Array.isArray(body.cast) ? body.cast : [])
    .slice(0, 4)
    .map((c) => ({ name: cleanName(c?.name), gender: c?.gender === 'female' ? 'female' : 'male' }))
    .filter((c) => c.name)
  return list.length ? list : [{ name: cleanName(body.name) || 'Kiko', gender: 'male' }]
}
// The app's cast, plus new characters from the AI's "cast" (max MAX_CAST). The
// app's own characters keep their gender; a new one takes the AI's.
export function mergeCast(cast, raw) {
  const out = cast.map((c) => ({ ...c }))
  for (const c of Array.isArray(raw) ? raw : []) {
    const name = cleanName(c?.name)
    if (!name || out.length >= MAX_CAST) continue
    if (out.some((o) => o.name.toLowerCase() === name.toLowerCase())) continue
    out.push({ name, gender: c?.gender === 'female' ? 'female' : 'male', added: true })
  }
  return out
}
// a shot's "who" / "with" / "otherFace", kept to the cast's names
function castOf(s, opts) {
  if (opts.cast.length < 2) return {}
  const find = (n) => opts.cast.find((c) => c.name.toLowerCase() === String(n || '').trim().toLowerCase())?.name
  const who = find(s?.who) || opts.cast[0].name
  const others = [...new Set((Array.isArray(s?.with) ? s.with : []).map(find).filter((n) => n && n !== who))]
  const out = { who, with: others }
  if (others.length && opts.expressions.includes(s?.otherFace)) out.otherFace = s.otherFace
  if (others.length && (s?.apart === true || s?.apart === 'far')) out.apart = s.apart
  return out
}
function castText(opts) {
  const people = opts.cast.map((c) => `"${c.name}" (${c.gender === 'female' ? 'girl, she' : 'boy, he'})`).join(', ')
  return `THE CAST: chibi characters, each with their own fixed look and voice. Already in the cast: ${people}.
If the story has other characters who are SEEN or HEARD (they appear or speak), add them to the cast: at most ${MAX_CAST} characters in all.
List EVERY on-screen character in "cast" (the existing ones first, with the same names), each with "gender": "female" or "male"
taken from the story (she/he, girl/boy, sister/brother, mother/father, the name: e.g. Maria, Ana, Sarah are female; Juan, Ben, Paolo are male).
Characters only talked about (not seen, not heard) stay out of the cast. If the story is about one character, the cast is just them.
Every shot is ABOUT one cast member ("who": their exact name; the camera is on them, and "talk" lines are said by them in their own voice).
"with": the names of the others in the same shot (they stand beside, or walk along when "who" walks or runs). Use "with" for scenes together and conversations: cut between them with "who" switching on each line, like a real dialogue (shot / reverse shot). Leave "with" empty when "who" is alone.
"otherFace": the expression of the others in the shot (how they react), one of the expressions below.
"apart": true when they SEE each other from a distance instead of being together: one spots, watches, follows or calls out to the
other (a stranger at the end of the street, a girl he notices, someone who appears). The camera is on "who" and the other stands
some way off; they look at each other. false (default) when they are together side by side (talking close, walking together).
Characters who have not met yet, or a mysterious one, are "apart" until they really meet.
"apart": "far" when the script says FAR (he sees her from afar, a figure at the end of the street, someone watching from a
distance): about 20 m, small in the picture. true is about 6 m (across the street).
REVEALS AND CLIFFHANGERS with another character: keep the distance. He stops and stares, freezes, or slowly steps back; he may
call out. Do NOT have him run up to, walk up to or reach the mysterious character, and do not end with them side by side:
the gap between them is the suspense. End on the look across the distance and the open question (who is she? what does she want?).`
}

// What each backdrop really looks like (from the scene files), so the story is
// written for the place on screen and not for a place we cannot show.
const SETTINGS = {
  'filipino day': 'a Filipino barrio by DAY under a blue sky: coconut palms, banana plants, mango trees, bamboo, a bahay kubo (nipa hut) with a parol; behind it a river with stepping stones, a waterfall off a mossy rock cliff, boulders, ferns and tall balete trees with vines. A dirt path runs through it, and at one corner a side road branches off past a small house hung with Christmas lights and a sari-sari store (a little neighbourhood shop with a grilled window and a sign). Rural; no cars or city buildings. It is always daytime.',
  'filipino golden hour': 'a Filipino barrio in the late AFTERNOON (golden hour), a low warm sun and long shadows: coconut palms, banana plants, mango trees, bamboo, a bahay kubo (nipa hut) with a parol; behind it a river with stepping stones, a waterfall off a mossy rock cliff, boulders, ferns and tall balete trees with vines. A dirt path runs through it, and at one corner a side road branches off past a small house hung with Christmas lights and a sari-sari store (a little neighbourhood shop with a grilled window and a sign). Rural; no cars or city buildings. The lights are just coming on.',
  'filipino night': 'a Filipino barrio at NIGHT under a full moon, fireflies and stars, the hut window, the store and the Christmas lights glowing: coconut palms, banana plants, mango trees, bamboo, a bahay kubo (nipa hut) with a parol; behind it a river with stepping stones, a waterfall off a mossy rock cliff, boulders, ferns and tall balete trees with vines. A dirt path runs through it, and at one corner a side road branches off past a small house hung with Christmas lights and a sari-sari store (a little neighbourhood shop with a grilled window and a sign). Rural; no cars or city buildings. It is always night.',
  'school classroom': 'a Filipino school CLASSROOM by day, indoors: rows of armchairs, a green chalkboard, barred windows, ceiling lights. One room.',
  'school corridor': 'a school CORRIDOR by day, indoors: a tiled hallway, classroom doors with room plates, a bulletin board, jalousie windows into the rooms.',
  'school campus': 'a school CAMPUS by day, outdoors: a three-storey school building, a flagpole with the Philippine flag, mango trees, a walkway, grass.',
  street: 'a daytime CITY BLOCK: buildings along paved streets and corners, a small square. Urban; no nature beyond the odd tree.',
  'sun city strip': 'a sunny SEASIDE CITY STRIP by day: a main crossroads, shops and buildings along the strip, the sea all around it.',
  neighbourhood: 'a daytime town NEIGHBOURHOOD: houses and apartment buildings, streets and crossroads, small shops, trees in round planters, street lamps, road barriers, signs. Urban; no forest, beach, river or mountains.',
}
const PLAIN = 'a plain coloured studio background (no real place): fits simple, comic, abstract or dream-like stories. Do not describe a detailed place in the lines.'
export const settingOf = (backdrop) => SETTINGS[backdrop] || PLAIN

// A shot's sound effects: at most 2 short lowercase names ("long wind").
export function sfxOf(v) {
  const list = (Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : [])
    .map((n) => String(n ?? '').toLowerCase().replace(/[^\p{L}\p{N} '-]/gu, ' ').replace(/\s+/g, ' ').trim())
    .filter((n) => n.length >= 2 && n.length <= 30 && /\p{L}/u.test(n))
  return [...new Set(list)].slice(0, 2)
}

// Places a story might name, and the backdrops that can really show them.
const PLACE_WORDS = [
  { kind: 'a forest', words: ['forest', 'woods', 'jungle', 'gubat', 'kagubatan'], fits: ['filipino day', 'filipino golden hour', 'filipino night'] },
  { kind: 'the beach or the sea', words: ['beach', 'seashore', 'ocean', 'sea', 'dagat', 'dalampasigan', 'baybayin'], fits: ['sun city strip'] },
  { kind: 'a mountain', words: ['mountain', 'mountains', 'bundok', 'cliff', 'bangin'], fits: [] },
  { kind: 'a cave', words: ['cave', 'kweba', 'yungib'], fits: [] },
  { kind: 'a river or lake', words: ['river', 'lake', 'ilog', 'lawa'], fits: ['filipino day', 'filipino golden hour', 'filipino night'] },
  { kind: 'a farm or rice field', words: ['farm', 'rice field', 'palayan', 'bukid'], fits: ['filipino day', 'filipino golden hour', 'filipino night'] },
  { kind: 'a classroom', words: ['classroom', 'silid-aralan'], fits: ['school classroom', 'school corridor'] },
]
// The places the story shows that the backdrop cannot (plain colours fit anything).
export function wrongPlaces(shots, backdrop) {
  if (!SETTINGS[backdrop]) return []
  const text = shots
    .map((s) => [s.scene, s.plan, s.beat, s.place, s.narration?.tl, s.narration?.en, s.text?.tl, s.text?.en].filter(Boolean).join(' '))
    .join(' ')
    .toLowerCase()
  return PLACE_WORDS.filter((p) => !p.fits.includes(backdrop) && p.words.some((w) => new RegExp(`(^|[^\\p{L}])${w}($|[^\\p{L}])`, 'u').test(text))).map((p) => p.kind)
}

// the sound library for the prompt, the downloaded ones marked
// (when the user has downloaded sounds, only those, each with what it is for)
function sfxMenu(have = new Set()) {
  return SFX_GROUPS.map((g) => {
    const items = g.items.filter((it) => !have.size || have.has(it.name))
    return items.length ? `    ${g.group}: ${items.map((it) => `"${it.name}" (${it.use})`).join('; ')}` : ''
  })
    .filter(Boolean)
    .join('\n')
}

function systemPrompt(opts) {
  const list = (a) => a.map((v) => `"${v}"`).join(', ')
  return `You are the director of a short animated episode made in "Chibi Studio".
Turn the user's episode description into a shot list. Answer with ONE JSON object only, no markdown fences, no comments.
Inside any text value use single quotes (') for quoted speech, never double quotes.

${castText(opts)}
THE PLACE COMES FIRST. The episode is filmed on the studio's current backdrop, "${opts.backdrop}": ${settingOf(opts.backdrop)}
Before writing anything, picture this place. EVERY scene, plan, beat, line and card happens HERE and uses only what is here.
If the user's description asks for another place (e.g. a forest while the backdrop is a neighbourhood), do NOT write that
place: keep the story, its characters and its feeling, and move it into this backdrop (a chase through the forest becomes a
chase through empty streets at dusk; lost in the woods becomes lost in an unfamiliar neighbourhood; a monster in the trees
becomes something moving behind the houses). Then say so in "settingNote" (one or two sentences, English): what you changed
and why. A place may still be remembered or talked about ("he dreams of the sea"), but never shown or described as here.
"settingNote" is "" when the story already fits the backdrop.${opts.bigMap ? `
THE MAP IS BIG: "${opts.backdrop}" is a whole town. Use it: tell the story across several different places in it
(2 to 4 for an episode, more for a long story), e.g. 'main street', 'the plaza', 'alley behind the store', 'the corner shop', 'the bridge'.
Every shot has "place": a short name of where it happens. Shots in the same place use exactly the same name; a new name moves the
story to another part of the town (the app cuts there and places everyone). Move places at real story beats (going somewhere,
chasing something, later that day), often with a text card. Within a place, let walks and runs travel (several seconds),
not just stand in one spot.` : ''}

Each shot is a few seconds of what the character does. Fields (use only the listed values):
- "seconds": number, 1.5 to 12, in steps of 0.5. Long enough for the narrator line (Tagalog ~2.2 words/s, English ~2.5 words/s) plus about 1 s.
- "action": one of ${list(opts.actions)}. walk/run/slide/"run to walk" move him through the scene; the others stay on the spot.
  "run to walk": runs, then slows down to a walk over the shot (catching his breath, arriving, giving up the chase).
  "sit": sitting on a plastic chair (waiting, resting, eating, chatting at the store); the chair comes with him.
  "lie down": lying on his back on the ground (knocked out, asleep, fallen, exhausted); the camera looks down on his face.
- "eyes" (optional): ${list(opts.eyes || ['normal'])}. "open slowly" = waking up or coming to (e.g. with "lie down" for waking on
  the ground), "close slowly" = falling asleep or fainting, "closed" = eyes shut the whole shot. Leave it out for normal eyes.
- "expression": one of ${list(opts.expressions)}.
- "facing": one of ${list(opts.facings)}. "side" and "left" walk sideways across the scene (best for walking and running); "back" walks away into the backdrop; "front" faces the camera; "three" is a three-quarter view.
  Keep the facing the same from shot to shot in a scene; change it only when the character really turns (to look at
  something, to face someone, to walk off a new way). A standing character does not swing round between shots.
  "back" only for a silent moment (he walks off, or looks at something far ahead); NEVER on a shot where he talks or calls
  out (talk true): the viewer must see the face of whoever speaks. Never his back to us at the end of a street or at a wall.
- "camera": one of ${list(opts.cameras)}. Pick it by what the moment is FOR (the director's rules below), never at random.

CAMERA RULES (every shot follows one of these; say to yourself why this camera, for this beat):
  "full"  FULL SHOT, head to toe: introduction and action. Body movement, posture, how he deals with the place.
          Use when: he starts walking or running; two characters meet; someone falls, fights or escapes; introducing how a character looks.
  "close" CLOSE-UP, the face: emotion and reaction. Makes the audience feel what he feels.
          Use when: he looks frightened; he notices something suspicious; he cries, smiles or gets angry; a line that matters.
  "wide"  WIDE SHOT, the place around him: environment and atmosphere; he looks small in it.
          Use when: introducing a place (a forest, a school, a village, an abandoned building) — the FIRST shot of a scene and of
          every new place; him walking alone; a dangerous or isolated spot; several characters in one place.
  "low"   LOW ANGLE, looking up at him: power and intimidation.
          Use when: introducing a villain, a monster or a mysterious figure; a threat coming closer; a tall building; standing triumphant.
          Never for a scared or weak moment of the hero.
  "high"  HIGH ANGLE, looking down at him: vulnerability and weakness.
          Use when: he is hurt or lying on the ground ("lie down"); he is being chased; trapped or surrounded; feeling helpless or lost.
  "birds eye" BIRD'S-EYE VIEW, from far above, slightly tilted: scale and geography; he is tiny and alone.
          Use when: he is lost (in a forest, in the streets); several people moving through an area; showing a big place from above;
          revealing the distance between him and the danger. Sparingly: once or twice an episode.
  "pov"   POV, through his eyes: immersion and suspense. The audience sees what he sees.
          Use when: he discovers something frightening; looks through a window or into the dark; searches for someone; sees a
          mysterious person for the first time; runs away from something. Never for talking.
  "still" a fixed camera he walks or runs through (rarely).
  Rhythm: open each scene wide (where are we?) → full (who, doing what?) → close (how does he feel?). Follow a discovery with
  pov (what he sees) and then a close (his reaction).
  STEADY SCENES: do not over-use camera changes. Change the camera only when the moment needs a new one (a new place, a
  discovery, a reaction that matters, the threat); otherwise keep the same camera for the next shot, even 2 to 4 shots in a
  row. A calm scene may stay on one or two cameras; use more only in the curiosity and climax parts. Too many different
  cameras and facings in one scene look restless.
- "move": camera effect, one of ${list(opts.moves)}. Mostly "none"; use effects for emphasis. Always "none" when camera is "pov".
- "light": one of ${list(opts.lights)}. "normal" unless the story gets darker (power out, clouds over the moon, fear).
- "grade": one of ${list(opts.grades)}. ONE grade for the whole episode: "teal orange" (the show's normal look) on every shot. Do not
  change it from shot to shot or for a mood (use "light" and the expressions for mood). The only exception is a real flashback or
  memory: a run of at least 3 shots in a row all "sepia" or all "black & white", then back to the main grade.
- Shots change with a HARD CUT (like a real film edit); there are no transition shots. Never add a shot just to get from one
  shot to the next. "blend": true glides the camera in from the last shot instead: use it very rarely, only for one slow
  continuous move in a calm moment. Leave it out (false) everywhere else.
- "talk": true when the character is the one speaking (their mouth moves, the line is in their own words and voice), false for third-person narration.
  DIALOGUE IS RARE. At most one "talk" shot in every 4 picture shots (a 12-shot episode has 3 spoken lines or fewer), and never
  the same character talking in two shots in a row. Spoken lines are short: 2 to 8 words ('Sino ka?', 'Tulong!', 'Hello? May tao ba?').
  Show feelings with the face, the action, the camera and silence instead of saying them; the narrator carries the story.
  NO DEAD AIR: the narrator speaks in most picture shots. A silent shot is a short beat (1.5 to 3 seconds) for a reaction or a
  scare, at most 2 silent picture shots in a row; never a long empty wait where nothing is said and nothing happens.
  A conversation between characters is a few short exchanges, not a scene of talking.
  Do NOT add "${opts.cast[0].name} said" / "sabi ni ${opts.cast[0].name}" yourself: the app adds who said it after the line.
- "narration": { "tl": Tagalog line, "en": English line }. One short line per shot (at most ~14 words), natural spoken language, the same meaning in both, not word-for-word. Tagalog the way Filipinos really speak (Taglish is fine when natural). "" for a silent shot.
  THE NARRATOR IS A STORYTELLER telling this story to listeners, not someone reading captions: vivid, in the moment, with
  hooks and turns ("Pero hindi niya alam…", "At doon niya nakita…", "Sandali lang—"), questions to the listener, short
  sentences when it gets tense. Keep the story moving: no filler, no repeating what the picture already shows.
  Pauses only where the drama needs one: "…" for a held breath before a reveal, "—" for a sudden break. No other pause marks.
- "tone": how the line is said, one of "story", "warm", "calm", "happy", "excited", "sad", "scary", "mysterious", "tense",
  "urgent", "whisper", "angry". Give every line its emotion: calm "story" at the start, "mysterious" when something is off,
  "tense" as it builds, "urgent" while running, "whisper" when hiding, a character's line with what they feel ("urgent" for
  'Tulong!', "scary" for a trembling 'Sino ka?').
- "sfx" (optional): 0 to 2 sound effects for the shot, named EXACTLY as in the sound library below${opts.sfxHave?.size ? ', and only ones it lists' : ''}.
  PLAN THE SOUND WHEN YOU PLAN THE SCENE: ask what the viewer should HEAR in this place at this moment, and write the story
  so the sounds have a reason (a door creaks, so he turns; the wind is the only sound in the empty street; a phone rings
  in the silence). Two kinds:
  - a LASTING sound (a bed: wind, rain, traffic, crowd, a drone, a heartbeat, crickets) sets the mood of a scene. Name it on
    every shot of the scene it plays under. At most ONE per scene, and only when the scene feels empty without it.
  - a HIT (a door creak, a twig snap, a stinger, a whoosh, a boing) plays once, on the shot where it happens. Save hits for
    the moments that matter: a sound a character reacts to, a reveal, a scare, a joke landing, the cliffhanger. At most
    about one hit for every four shots, never in two shots in a row, never two in one shot.
  DON'T OVERUSE THEM: silence is a sound too. A quiet beat before a scare makes the scare. Most shots have no hit; some scenes
  have no lasting sound at all. Never a sound that does not belong in THE PLACE above (no sea on a city street), never one
  that fights the line being said, and footsteps and the night barrio's insects are made by the studio: never name them.
  Vary them across the episode (not the same hit three times).
  THE SOUND LIBRARY${opts.sfxHave?.size ? " (the user's downloaded sounds: use ONLY these)" : ''}:
${sfxMenu(opts.sfxHave)}

TEXT CARDS: a shot can be just words on a black screen. A card has no picture and no narration; the other fields are ignored.
Give every card a "kind", the reason it is there. Use a card for exactly these four reasons, every time one comes up:
  - "cliffhanger": REQUIRED, the very LAST shot of every episode: the open question the episode ends on, then "Itutuloy…".
      {"card": true, "kind": "cliffhanger", "seconds": 4, "text": {"tl": "Sino ang babaeng iyon?\\nItutuloy…", "en": "Who is that girl?\\nTo be continued…"}}
  - "curiosity": right after something strange (a sound, a shadow, a figure), the question the audience is now asking.
      {"card": true, "kind": "curiosity", "seconds": 3, "text": {"tl": "Ano ang narinig niya?", "en": "What did he hear?"}}
  - "plan": when the scene needs a list (his plan, steps, things to find, a checklist): one item per line with "\\n".
      {"card": true, "kind": "plan", "seconds": 6, "text": {"tl": "Ang plano:\\n1. Hanapin ang susi\\n2. Buksan ang gate\\n3. Tumakas bago mag-umaga", "en": "The plan:\\n1. Find the key\\n2. Open the gate\\n3. Escape before dawn"}}
  - "time": to show the time or a time jump ("Hatinggabi. 12:03 AM", "Kinabukasan…", "Makalipas ang isang oras…"). It may be the first shot.
      {"card": true, "kind": "time", "seconds": 2.5, "text": {"tl": "Hatinggabi. 12:03 AM", "en": "Midnight. 12:03 AM"}}
  Never two cards in a row (the cliffhanger card follows a picture). Only a "time" card may be the first shot.

DIRECTING: you are a good film director. Tell the story GRADUALLY, beat by beat, never in a summary.
- Break every moment the user describes into its small steps, ONE change per shot. "He wakes up lost, looks around, gets scared,
  runs as it gets dark" is not 3 shots, it is a slow climb, e.g.:
  1 wide, idle: the place, quiet (establish where we are)
  2 high, lie down, eyes open slowly: he wakes up on the ground (weak, small)
  3 close, surprised: he realises he doesn't know where he is
  4 pov: what he sees, empty and strange
  5 full, idle, three: he gets up and looks around, hesitant
  6 full, talk: 'Hello? May tao ba?' (calm, curious)
  7 wide, walk, side: he walks alone through the place
  8 close, fear, light dim: it is getting dark; he notices something
  9 pov, light dim: a shadow at the end of the street
  10 low: the shadow, a figure, closer (the threat looks big)
  11 full, run, light dark, shaky: he runs
  12 birds eye or high, run: how alone he is, the figure behind him
  13 close, fear: the cliffhanger beat → then the cliffhanger card
- ESCALATE step by step, never jump: expression neutral → surprised → fear → crying; action idle → walk → run;
  light normal → dim → dark → pitch dark; camera calm (wide/full) → tighter (close) and shakier as tension rises; low only for the threat, high when he is weak.
  Change only one or two of these per shot so the audience feels it build.
- Give the audience time: let quiet shots breathe (a silent look-around, a wide of the empty place) before the next beat.
  Not every shot needs a line; silence builds tension.
- Repeat a beat with a growing feeling when the story says "keeps on" (he calls out once calmly, later again in fear).
- Every shot is a cut: let the change of camera, face and action tell the jump. Silence and the shot's length set the pace.
- Shape: setup (who, where, how he feels) → curiosity (something is off) → rising tension → climax → CLIFFHANGER.

SCENES, STORY BEATS AND SHOTS: direct like a film director, in three levels.
  1. Split the story into SCENES (one place, one stretch of time; e.g. "Kiko discovers the woman").
  2. Split every scene into STORY BEATS: one small story event each, in order. A beat is what happens, not a camera.
     Example, scene "Kiko discovers the woman":
       Beat 1: Kiko stops running.
       Beat 2: He notices a silhouette.
       Beat 3: He slowly approaches.
       Beat 4: The woman turns around.
       Beat 5: Cut to black.  (a card, or the cliffhanger card)
  3. Film every beat with ONE OR MORE SHOTS, each chosen by the CAMERA RULES. One beat is not always one shot:
       Beat 1 "Kiko stops running": full, "run to walk" (his body slowing down) → close, fear, breathing hard.
       Beat 2 "He notices a silhouette": close, surprised (he sees something) → pov (the silhouette at the end of the street).
       Beat 3 "He slowly approaches": wide, walk (how far it is, how alone he is) → pov, walk (the figure getting closer).
       Beat 4 "The woman turns around": low on her (who is she?) → close on him, surprised.
       Beat 5 "Cut to black": the cliffhanger card.
     A small beat is one shot (most beats). Only a big moment (a discovery, a scare) gets two or three: the action, what he
     sees, his reaction. Do not split a beat into extra angles just for variety.
  Every picture shot says its "scene" (the scene's short name, the same text for all its shots) and its "beat" (the beat's
  short description, the same text for every shot of that beat).

PLAN EVERY SCENE BEFORE YOU FILM IT. The FIRST shot of each scene carries "plan": a few sentences a film crew could set up from:
  where it happens and what is around (an open street, a dead end, a door, a sign), where each character is and HOW FAR APART
  (together / across the street / far away at the end of the street), which way they face, what the viewer must see first and
  what is hidden until later, and what the viewer should FEEL and WONDER (why? who is she? what is that? where is he?).
  Then film the scene exactly as planned: if the plan says she is far away, her shots are "apart": "far"; if he talks, he
  faces someone or the open street, never a wall.
WATCH IT AS THE VIEWER. Before you answer, play the episode in your head as someone seeing it for the first time: do you
  understand what happens, do you feel it, does each scene make you curious about the next? A mystery must make the viewer ask
  why, who, what, where, and hold the answer back. Change any shot that would confuse, bore or give the answer away too early.

STORY PARTS: every picture shot also has a "part", where its beat sits in the shape of the episode, in this order (a part never
goes back to an earlier one). The part decides the pacing of its shots:
  "setup"       who, where, how he feels. CALM: long shots (3-6 s), wide then full, "move": "none",
                normal light, quiet; lines are calm. The first shot is a wide of the place.
  "curiosity"   something is off (a sound, a shadow, a light, a stranger). The noticing is a close-up (surprised),
                then pov (what he sees), then his reaction. Shots 2.5-4 s. The light may start to dim. A "curiosity" card fits here.
  "rising"      tension grows beat by beat: idle → walk → run, light dim → dark, faces surprised → fear. Shots get shorter
                (2-4 s), cameras tighter (close, pov), "shaky" creeps in; low angle on the threat, high angle when he is chased
                or weak. A "plan" or "time" card can fit here.
  "climax"      the peak: the fastest part. Short shots (1.5-3 s), "shaky", run, fear; the darkest light;
                pov running, close fear, high or birds eye to show how close the danger is. Few or no lines.
  "cliffhanger" the sudden stop: one or two held shots (3-5 s) of the reveal cut short, a close-up of his face or a pov of what
                he sees, silence or one short line, then the "cliffhanger" card.
  Roughly: setup 25%, curiosity 15%, rising 35%, climax 15%, cliffhanger 10% of the shots.
- Build curiosity: plant something strange early (a sound, a shadow, a light) and pay it off only partly.
- End on a CLIFFHANGER: the last picture leaves the audience with a question (a reveal cut short, a sound, a shadow, an unanswered
  'Sino ka?'), then the "cliffhanger" card asks it outright. Do not resolve the mystery.
- His lines and the narrator's lines should sound like the feeling of that moment (short and broken when scared).
Use ${opts.minShots}-${opts.maxShots} shots unless the user asks for a different length.

Reply exactly in this shape:
{"title": "short episode title", "settingNote": "", "cast": [{"name": "${opts.cast[0].name}", "gender": "${opts.cast[0].gender}"}], "shots": [{"seconds": 3, "action": "idle", "expression": "neutral", "facing": "front", "camera": "wide", "move": "none", "light": "normal", "grade": "teal orange", "talk": false, "scene": "Kiko wakes up", "plan": "A quiet street at dawn, open both ways. Kiko lies alone in the middle of it. The viewer should wonder: where is he, and how did he get here?", "beat": "He opens his eyes in a strange place", "part": "setup", "who": "${opts.cast[0].name}", "with": [], "apart": false, ${opts.bigMap ? '"place": "main street", ' : ''}"narration": {"tl": "...", "en": "..."}, "tone": "story", "sfx": ["long wind"]}, {"card": true, "kind": "cliffhanger", "seconds": 4, "text": {"tl": "...\\nItutuloy…", "en": "...\\nTo be continued…"}}]}`
}

function parseJson(text) {
  const s = String(text || '')
  const start = s.indexOf('{')
  const end = s.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('The AI did not answer with a shot list. Try again.')
  return JSON.parse(s.slice(start, end + 1))
}

export const CARD_KINDS = ['cliffhanger', 'curiosity', 'plan', 'time']
// card text keeps its lines (a plan is a list), each line cleaned; at most 7 lines
const cardLines = (v) =>
  String(v ?? '')
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .slice(0, 7)
    .join('\n')
    .slice(0, 320)
const words = (t) => (String(t).trim() ? String(t).trim().split(/\s+/).length : 0)

// Dialogue is rare: at most one spoken ("talk") line per TALK_EVERY picture shots
// (and at least 2 in an episode). Over that, lines go in this order: the same
// character talking again in the very next shot, then lines too close to the one
// kept before them, then the earliest ones; the last line (usually the climax)
// stays. A dropped line leaves a silent shot, shortened to a beat.
const TALK_EVERY = 4
export function fewerLines(shots) {
  const pics = shots.filter((s) => !s.card)
  const cap = Math.max(2, Math.ceil(pics.length / TALK_EVERY))
  const talks = () => shots.map((s, i) => [s, i]).filter(([s]) => !s.card && s.talk)
  const drop = (s) => {
    s.talk = false
    s.narration = { tl: '', en: '' }
    s.seconds = Math.max(1.5, Math.min(s.seconds, 2)) // its line is gone: a short look, not dead air
  }
  let dropped = 0
  // the same character again in the next picture shot
  let prev = null
  for (const s of shots) {
    if (s.card) continue
    if (s.talk && prev?.talk && prev.who === s.who && talks().length > cap) {
      drop(s)
      dropped++
    }
    prev = s
  }
  // too close to the last line kept (fewer than 3 shots apart), then the earliest
  let list = talks()
  for (let k = 1; k < list.length - 1 && list.length > cap; k++) {
    if (list[k][1] - list[k - 1][1] < 3) {
      drop(list[k][0])
      dropped++
      list = talks()
      k--
    }
  }
  while ((list = talks()).length > cap) {
    drop(list[0][0])
    dropped++
  }
  return dropped
}

// Story parts, in order (the shape of the episode). Every picture shot has one (missing: guessed from where
// it falls in the episode); a part never goes back to an earlier one. Each part
// sets the pacing and the clear-cut directing of its shots; a shot is never made
// shorter than its line needs.
export const PARTS = ['setup', 'curiosity', 'rising', 'climax', 'cliffhanger']
const TONES = ['story', 'warm', 'calm', 'happy', 'excited', 'sad', 'scary', 'mysterious', 'tense', 'urgent', 'whisper', 'angry']
// No dead air: a shot with a line holds only a beat after it (longer when he is
// moving through the place, or for the held last shot). A silent shot is a short
// beat of tension, never a long empty wait, and never three in a row at length.
const HOLD = { still: 0.6, moving: 1.2, cliffhanger: 2 }
const SILENT_MAX = { setup: 3.5, curiosity: 3, rising: 2.5, climax: 2.5, cliffhanger: 3.5 }
const PART_AT = [0.25, 0.4, 0.75, 0.9] // where each part ends, as a share of the picture shots
const PART_SECONDS = { setup: [3, 7], curiosity: [2.5, 5], rising: [2, 5], climax: [1.5, 3], cliffhanger: [3, 6] }
const LIGHT_ORDER = ['normal', 'dim', 'dark', 'pitch dark']
export function directParts(shots, opts = {}) {
  const pics = shots.filter((s) => !s.card)
  let at = 0
  pics.forEach((s, k) => {
    const slot = PART_AT.findIndex((e) => (k + 0.5) / pics.length <= e)
    const guess = PARTS[slot < 0 ? PARTS.length - 1 : slot]
    const want = PARTS.includes(s.part) ? s.part : guess
    at = Math.max(at, PARTS.indexOf(want))
    s.part = PARTS[at]
    // pacing: the part's range, but never shorter than the line
    const need = Math.max(...Object.entries(WORDS_PER_SEC).map(([lang, wps]) => words(s.narration?.[lang]) / wps)) + LINE_DELAY + 0.6
    const [lo, hi] = PART_SECONDS[s.part]
    const hasLine = words(s.narration?.tl) + words(s.narration?.en) > 0
    const hold = s.part === 'cliffhanger' ? HOLD.cliffhanger : ['walk', 'run', 'run to walk', 'slide'].includes(s.action) ? HOLD.moving : HOLD.still
    s.seconds = hasLine
      ? Math.ceil(Math.max(need, Math.min(hi, s.seconds, need + hold)) * 2) / 2
      : Math.ceil(Math.max(Math.min(lo, 2), Math.min(SILENT_MAX[s.part], s.seconds)) * 2) / 2
    if (s.part === 'setup') {
      // calm: no shaking, the light as it is
      if (s.move === 'shaky') s.move = 'none'
    }
    if (s.part === 'climax') {
      s.blend = false // the fastest part: never a glide
      if (s.camera !== 'pov' && s.move === 'none' && (opts.moves || ['shaky']).includes('shaky')) s.move = 'shaky'
    }
  })
  // the light never brightens again once the tension starts (until a new setup)
  let dark = 0
  for (const s of pics) {
    const i = LIGHT_ORDER.indexOf(s.light)
    if (i < 0) continue
    if (s.part === 'setup') dark = i
    else if (i < dark) s.light = LIGHT_ORDER[dark]
    else dark = i
  }
  // the cards follow the part they sit in
  let prev = 'setup'
  for (const s of shots) {
    if (!s.card) prev = s.part
    else if (s.kind === 'cliffhanger') s.part = 'cliffhanger'
    else s.part = prev
  }
}

// a scene or beat name: one short line
const label = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 80)
// Every shot belongs to a scene and a beat: a shot the AI left without one is
// part of the one before (it is another angle on the same moment). Cards stay
// outside beats (a cut to black is a beat of its own).
export function shareStory(shots) {
  let scene = ''
  let beat = ''
  for (const s of shots) {
    if (s.card) continue
    if (s.scene && s.scene !== scene) beat = '' // a new scene starts its own beats
    scene = s.scene || scene
    beat = s.beat || beat
    if (scene) s.scene = scene
    if (beat) s.beat = beat
  }
}

// The director's camera rules, where a shot plainly breaks them (the prompt
// explains them all; these are the ones that are clear-cut):
//  - a new scene opens wide: the first picture, and the first at a new place
//  - lying on the ground is seen from above (high), never low or through his eyes
//  - low angle is power: never on a scared, sad or crying hero (high instead)
//  - POV is for looking, never for talking (close instead)
//  - no camera more than 5 shots in a row (a scene may hold one camera; only a
//    long run is broken up)
const WEAK = new Set(['fear', 'sad', 'crying'])
const OTHER_CAMERA = { close: 'full', full: 'close', wide: 'full', high: 'full', low: 'full', 'birds eye': 'wide' }
export function directCameras(shots, cameras = []) {
  const ok = (c) => !cameras.length || cameras.includes(c)
  const set = (s, c) => ok(c) && (s.camera = c)
  let fixes = 0
  let prevPlace = null
  let first = true
  let run = 0
  let runCam = null
  for (const s of shots) {
    if (s.card) continue
    const place = String(s.place || '').toLowerCase()
    const newScene = first || (place && prevPlace && place !== prevPlace)
    first = false
    if (place) prevPlace = place
    const before = s.camera
    if (newScene && (s.camera === 'close' || s.camera === 'pov') && !s.talk) set(s, 'wide')
    if (s.action === 'lie down' && (s.camera === 'low' || s.camera === 'pov')) set(s, 'high')
    if (s.camera === 'low' && WEAK.has(s.expression)) set(s, 'high')
    if (s.camera === 'pov' && s.talk) set(s, 'close')
    if (s.camera === runCam) run++
    else (runCam = s.camera), (run = 1)
    if (run > 5 && OTHER_CAMERA[s.camera]) {
      set(s, OTHER_CAMERA[s.camera])
      runCam = s.camera
      run = 1
    }
    if (s.camera === 'pov') s.move = 'none'
    if (s.camera !== before) fixes++
  }
  return fixes
}

// Keep only allowed values; anything odd falls back to a safe default.
export function cleanShots(raw, opts) {
  const pick = (v, allowed, fallback) => (allowed.includes(v) ? v : fallback)
  const line = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 240)
  let last = null // a card keeps the scene's settings underneath, so the story carries on after it
  const shots = (Array.isArray(raw) ? raw : []).slice(0, MAX_SHOTS).map((s) => {
    if (s?.card === true) {
      const kind = CARD_KINDS.includes(s?.kind) ? s.kind : 'curiosity'
      const text = { tl: cardLines(s?.text?.tl), en: cardLines(s?.text?.en) }
      let seconds = Number(s?.seconds)
      if (!Number.isFinite(seconds)) seconds = 3
      const need = Math.max(...Object.values(text).map((t) => words(t) / 3)) + 1.2 // time to read it
      seconds = Math.ceil(Math.min(kind === 'plan' ? 10 : 6, Math.max(2, seconds, need)) * 2) / 2
      const base = last || { action: 'idle', expression: 'neutral', facing: 'front', camera: 'full', move: 'none', light: 'normal', grade: 'teal orange' }
      return { ...base, action: 'idle', talk: false, card: true, kind, seconds, text, narration: { tl: '', en: '' } }
    }
    const camera = pick(s?.camera, opts.cameras, 'full')
    const narration = { tl: line(s?.narration?.tl), en: line(s?.narration?.en) }
    // long enough for the longer of the two lines
    const need = Math.max(...Object.entries(WORDS_PER_SEC).map(([lang, wps]) => words(narration[lang]) / wps)) + LINE_DELAY + 0.6
    let seconds = Number(s?.seconds)
    if (!Number.isFinite(seconds)) seconds = 3
    seconds = Math.min(12, Math.max(1.5, seconds, need))
    seconds = Math.ceil(seconds * 2) / 2
    return (last = {
      action: pick(s?.action, opts.actions, 'idle'),
      ...(s?.eyes && s.eyes !== 'normal' && (opts.eyes || []).includes(s.eyes) ? { eyes: s.eyes } : {}),
      expression: pick(s?.expression, opts.expressions, 'neutral'),
      facing: pick(s?.facing, opts.facings, 'front'),
      camera,
      move: camera === 'pov' ? 'none' : pick(s?.move, opts.moves, 'none'),
      light: pick(s?.light, opts.lights, 'normal'),
      grade: pick(s?.grade, opts.grades, 'teal orange'),
      talk: s?.talk === true,
      ...(s?.blend === true ? { blend: true } : {}),
      ...(PARTS.includes(s?.part) ? { part: s.part } : {}),
      ...(TONES.includes(s?.tone) ? { tone: s.tone } : {}),
      // the story: which scene, and which beat (one story event) of it this shot films
      ...(label(s?.scene) ? { scene: label(s.scene) } : {}),
      ...(label(s?.beat) ? { beat: label(s.beat) } : {}),
      ...(line(s?.plan) ? { plan: line(s.plan) } : {}),
      ...(sfxOf(s?.sfx).length ? { sfx: sfxOf(s.sfx) } : {}),
      ...(opts.bigMap && line(s?.place) ? { place: line(s.place).slice(0, 40) } : {}),
      ...castOf(s, opts),
      seconds,
      narration,
    })
  })
  // no empty cards; only a time card first; never two in a row (keep the later one:
  // the cliffhanger at the end must stay)
  for (let i = shots.length - 1; i >= 0; i--) {
    const c = shots[i]
    if (!c?.card) continue
    if ((!c.text.tl && !c.text.en) || (i === 0 && c.kind !== 'time')) shots.splice(i, 1)
    else if (shots[i - 1]?.card) shots.splice(i - 1, 1)
  }
  if (!shots.some((s) => !s.card)) throw new Error('The AI returned no shots. Try describing the episode in more detail.')
  fewerLines(shots)
  directParts(shots, opts)
  // no long silences: the narrator keeps the story moving
  noDeadAir(shots).shots.forEach((s, i) => (shots[i] = s))
  shareStory(shots)
  directCameras(shots, opts.cameras)
  // every episode ends on its cliffhanger card
  const end = shots[shots.length - 1]
  if (!end.card) shots.push({ ...end, action: 'idle', talk: false, card: true, kind: 'cliffhanger', seconds: 3, text: { tl: 'Itutuloy…', en: 'To be continued…' }, narration: { tl: '', en: '' } })
  else end.kind = 'cliffhanger'
  return shots
}

async function readBody(req) {
  const chunks = []
  let size = 0
  for await (const c of req) {
    size += c.length
    if (size > 64 * 1024) throw Object.assign(new Error('Request too large.'), { status: 413 })
    chunks.push(c)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
}

const strings = (a) => (Array.isArray(a) ? a.filter((v) => typeof v === 'string' && v.length < 40).slice(0, 30) : [])

const REVIEW_SYSTEM = `You are the film director of a short animated chibi episode. The shots are already set up on a real
3D map; you get the SCRIPT of every shot (scene, the scene's plan, beat, story part, who, action, camera, the line) and what
is REALLY ON SCREEN in it ("onScreen", measured: where each character is in the picture and how big, how many metres apart,
who looks at whom, walls).

1. PLAN: read each scene's plan and the script. Know what every scene must show and make the viewer feel.
2. CHECK EVERY SCENE against the script, shot by shot, and ask:
   - Does the scene match the script, the flow, the story?
     e.g. the script says Kiko sees a woman FROM AFAR, but on screen she is 2.5 m away, right in front of him: it does not
     match. Fix it: "apart": "far" (about 20 m, small in the picture), a camera that shows the distance (wide, or pov).
     e.g. the line says he looks at her, but she is not in the picture and nobody looks at anybody: fix who is in the shot,
     the camera, the facing.
   - Does the scene happen in THE PLACE you are given (the backdrop)? A line or plan that talks about a place the backdrop
     does not have (trees of a forest on a city street) breaks the picture: say so in "feel" (you cannot rewrite lines).
   - Does the scene tell the story?
     e.g. Kiko talks but faces a wall: it makes no sense. Make him turn away first ("wall": "turn away first") or face the
     open street ("wall": "face open"), unless the wall IS the story (trapped, a dead end, hiding, a door, reading a sign).
     e.g. a reveal shown before the build-up, a scare filmed so small nobody sees it, a reaction with no face visible.
3. WATCH IT AS THE VIEWER, for the first time. Understand the story, feel the emotion, embrace it. If the story has suspense or
   mystery, you feel curious and ask: why? who? what? where? Make sure each scene makes you feel what it should (the setup calm,
   the curiosity a question, the rising tension tighter, the climax hard, the cliffhanger an open question). If a shot kills
   the feeling (shows too much too early, too calm in a scare, a talking head where a silent stare works better), fix it.

Fix only what is wrong; a good shot stays as it is. Fix with these shot fields only:
  "apart": false (together, side by side) | true (about 6 m, across the street) | "far" (about 20 m, far away)
  "camera": "full" | "close" | "wide" | "low" | "high" | "birds eye" | "still" | "pov"
  "facing": "front" | "three" | "side" | "back" | "left"   (relative to the camera)
  "action": "idle" | "walk" | "run" | "run to walk" | "wave" | "jump" | "slide" | "sit" | "lie down" | "back flip" | "front flip"
  "expression" and "otherFace": "neutral" | "happy" | "surprised" | "sad" | "crying" | "fear" | "grumpy"
  "tone" (how the line is said): "story" | "warm" | "calm" | "happy" | "excited" | "sad" | "scary" | "mysterious" | "tense" | "urgent" | "whisper" | "angry"
  "talk": true | false (false: the narrator says the line instead of the character)
  "with": [names of the others in the shot]
  "seconds": 1.5 to 12
  "wall": "keep" | "other way" (walks/runs) | "stop short" (walks/runs) | "face open" (standing) | "turn away first" (standing, talking)
For every finding about a wall you also get, give one wall decision.

Reply with JSON only:
{"scenes": [{"scene": "<name>", "matches": true|false, "tellsStory": true|false, "feel": "<as the viewer: what you feel and wonder, one or two sentences>"}],
 "fixes": [{"shot": <number>, "set": {<fields>}, "why": "<a few words, tied to the script>"}],
 "decisions": [{"shot": <number>, "choice": "keep" | "other way" | "stop short" | "face open" | "turn away first", "why": "<a few words>"}]}`

const FIX_FIELDS = new Set(['apart', 'camera', 'facing', 'action', 'expression', 'otherFace', 'tone', 'talk', 'with', 'seconds', 'wall'])
const REVIEW_CHOICES = new Set(['keep', 'other way', 'stop short', 'face open', 'turn away first'])

export function createEpisodeRoutes(root, sendJson) {
  // One text-only Claude turn with this system prompt; returns its answer text and cost.
  async function askClaude(system, text) {
    const q = query({
      prompt: text,
      options: {
        cwd: root,
        env: cleanEnv(),
        systemPrompt: system,
        model: process.env.CLAUDE_MODEL || undefined,
        maxTurns: 1,
        tools: [],
        strictMcpConfig: true,
        mcpServers: {},
        settingSources: [],
      },
    })
    try {
      for await (const msg of q) {
        if (msg.type !== 'result') continue
        if (msg.subtype !== 'success') throw new Error(`Claude could not finish (${msg.subtype}).`)
        return { text: msg.result, cost: msg.total_cost_usd || 0 }
      }
      throw new Error('Claude ended without an answer.')
    } finally {
      q.close?.()
    }
  }

  // The director's review of the walls the shot planner found (see planShots.js).
  async function review(req, res) {
    let body
    try {
      body = await readBody(req)
    } catch (error) {
      sendJson(res, error.status || 400, { error: 'bad_request', message: error.message })
      return true
    }
    const findings = (Array.isArray(body.findings) ? body.findings : []).slice(0, 40).map((f) => ({ shot: Number(f.shot) || 0, found: String(f.kind || '').slice(0, 120) })).filter((f) => f.shot > 0)
    const story = (Array.isArray(body.story) ? body.story : []).slice(0, 80).map((s) =>
      Object.fromEntries(Object.entries(s || {}).filter(([, v]) => ['string', 'number', 'boolean'].includes(typeof v)).map(([k, v]) => [k, typeof v === 'string' ? v.slice(0, 500) : v])),
    )
    if (!story.length) {
      sendJson(res, 200, { decisions: [], fixes: [], scenes: [] })
      return true
    }
    try {
      const backdrop = String(body.backdrop || '').slice(0, 40)
      const answer = await askClaude(REVIEW_SYSTEM, `The place (the backdrop it is filmed on): "${backdrop}": ${settingOf(backdrop)}\n\nThe episode, shot by shot:\n${JSON.stringify(story)}\n\nFindings about walls:\n${findings.length ? JSON.stringify(findings) : 'none'}`)
      const data = parseJson(answer.text)
      const decisions = (Array.isArray(data.decisions) ? data.decisions : [])
        .map((d) => ({ shot: Number(d?.shot) || 0, choice: String(d?.choice || ''), why: String(d?.why || '').slice(0, 160) }))
        .filter((d) => findings.some((f) => f.shot === d.shot) && REVIEW_CHOICES.has(d.choice))
      const shotNumbers = new Set(story.map((s) => s.shot))
      const fixes = (Array.isArray(data.fixes) ? data.fixes : [])
        .slice(0, 80)
        .map((f) => ({
          shot: Number(f?.shot) || 0,
          set: Object.fromEntries(
            Object.entries(f?.set && typeof f.set === 'object' ? f.set : {}).filter(
              ([k, v]) => FIX_FIELDS.has(k) && (['string', 'number', 'boolean'].includes(typeof v) || (k === 'with' && Array.isArray(v) && v.every((n) => typeof n === 'string'))),
            ),
          ),
          why: String(f?.why || '').slice(0, 160),
        }))
        .filter((f) => shotNumbers.has(f.shot) && Object.keys(f.set).length)
      const scenes = (Array.isArray(data.scenes) ? data.scenes : []).slice(0, 30).map((sc) => ({
        scene: String(sc?.scene || '').slice(0, 80),
        matches: sc?.matches !== false,
        tellsStory: sc?.tellsStory !== false,
        feel: String(sc?.feel || '').slice(0, 300),
      }))
      sendJson(res, 200, { decisions, fixes, scenes, costUsd: answer.cost || null })
    } catch (error) {
      sendJson(res, 502, { error: 'ai_error', message: `The director could not review the walls (${error.message}).` })
    }
    return true
  }

  // The narration director: Claude directs the narrator's English lines for Chatterbox.
  async function direct(req, res) {
    let body
    try {
      body = await readBody(req)
    } catch (error) {
      sendJson(res, error.status || 400, { error: 'bad_request', message: error.message })
      return true
    }
    const text = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n)
    const lines = (Array.isArray(body.lines) ? body.lines : [])
      .slice(0, 80)
      .map((l) => ({ shot: Number(l?.shot) || 0, line: text(l?.line, 400), part: text(l?.part, 20), scene: text(l?.scene, 80), beat: text(l?.beat, 120), tone: text(l?.tone, 20) }))
      .filter((l) => l.shot > 0 && l.line)
    if (!lines.length) {
      sendJson(res, 400, { error: 'no_lines', message: 'There are no English narrator lines to direct.' })
      return true
    }
    try {
      const answer = await askClaude(DIRECTOR_SYSTEM, directorPrompt(lines))
      const directed = readDirection(parseJson(answer.text), lines.map((l) => l.shot))
      sendJson(res, 200, { lines: directed, costUsd: answer.cost || null })
    } catch (error) {
      sendJson(res, 502, { error: 'ai_error', message: `The narration director could not finish (${error.message}).` })
    }
    return true
  }

  return async function handle(req, res, pathname) {
    if (req.method === 'POST' && pathname === '/api/review') return review(req, res)
    if (req.method === 'POST' && pathname === '/api/narrate/direct') return direct(req, res)
    if (req.method !== 'POST' || pathname !== '/api/episode') return false
    let body
    try {
      body = await readBody(req)
    } catch (error) {
      sendJson(res, error.status || 400, { error: 'bad_request', message: error.message })
      return true
    }
    const prompt = String(body.prompt || '').trim()
    if (!prompt) {
      sendJson(res, 400, { error: 'bad_request', message: 'Describe the episode first.' })
      return true
    }
    if (prompt.length > MAX_PROMPT) {
      sendJson(res, 400, { error: 'bad_request', message: `Keep the description under ${MAX_PROMPT} characters.` })
      return true
    }
    const o = body.options || {}
    const opts = {
      actions: strings(o.actions),
      eyes: strings(o.eyes),
      expressions: strings(o.expressions),
      facings: strings(o.facings),
      cameras: strings(o.cameras),
      moves: strings(o.moves),
      lights: strings(o.lights),
      grades: strings(o.grades),
      backdrop: String(body.backdrop || 'studio').slice(0, 40),
      name: String(body.name || 'Kiko').replace(/[^\p{L}\p{N} .'-]/gu, '').trim().slice(0, 30) || 'Kiko',
      cast: castList(body),
      bigMap: body.bigMap === true,
      // the library sounds the user has downloaded (a Set: may be empty)
      sfxHave: new Set((Array.isArray(body.sfxHave) ? body.sfxHave : []).filter((n) => SFX_NAMES.includes(n))),
      minShots: 8,
      maxShots: 14,
    }
    if (Object.values(opts).some((v) => Array.isArray(v) && !v.length)) {
      sendJson(res, 400, { error: 'bad_request', message: 'Missing shot options.' })
      return true
    }

    // One text-only Claude turn; returns its answer text and cost.
    async function ask(text) {
      const q = query({
        prompt: text,
        options: {
          cwd: root,
          env: cleanEnv(),
          systemPrompt: systemPrompt(opts),
          model: process.env.CLAUDE_MODEL || undefined,
          maxTurns: 1,
          // text only: no built-in tools, no MCP servers, none of your Claude settings files
          tools: [],
          strictMcpConfig: true,
          mcpServers: {},
          settingSources: [],
        },
      })
      try {
        for await (const msg of q) {
          if (msg.type !== 'result') continue
          if (msg.subtype !== 'success') throw new Error(`Claude could not finish (${msg.subtype}). ${(msg.errors || []).join('; ')}`)
          return { text: msg.result, cost: msg.total_cost_usd || 0 }
        }
        throw new Error('Claude ended without an answer.')
      } finally {
        q.close?.()
      }
    }

    try {
      const request = `Episode description:\n${prompt}`
      let answer = await ask(request)
      let cost = answer.cost
      let data
      try {
        data = parseJson(answer.text)
      } catch (error) {
        // usually a stray double quote inside a line: ask once more, with the error
        answer = await ask(
          `${request}\n\nYour last answer was not valid JSON (${error.message}). Write the whole answer again as valid JSON only. ` +
            'Inside the lines use single quotes, never double quotes.\n\nYour last answer:\n' + String(answer.text).slice(0, 12000),
        )
        cost += answer.cost
        data = parseJson(answer.text)
      }
      // the cast as the AI wrote it: the app's characters, plus anyone the story adds
      let cast = mergeCast(opts.cast, data.cast)
      // sound effects: the library's (the user's own when they have some), and not too many
      const budget = (list) => sfxBudget(list, opts.sfxHave).shots
      let shots = budget(steadyGrades(cleanShots(data.shots, { ...opts, cast })).shots)
      // the story must happen on the backdrop: a script that still shows a place
      // the backdrop cannot (a forest on a city street) is sent back once
      let wrong = wrongPlaces(shots, opts.backdrop)
      if (wrong.length) {
        const again = await ask(
          `${request}\n\nYour last answer shows ${wrong.join(' and ')}, but the backdrop is "${opts.backdrop}": ${settingOf(opts.backdrop)} ` +
            'Rewrite the whole episode so every scene happens in this backdrop (keep the story and its feeling, change the place), ' +
            'explain the change in "settingNote", and answer with valid JSON only.\n\nYour last answer:\n' + String(answer.text).slice(0, 12000),
        )
        cost += again.cost
        try {
          const fixed = parseJson(again.text)
          const fixedCast = mergeCast(opts.cast, fixed.cast)
          const fixedShots = budget(steadyGrades(cleanShots(fixed.shots, { ...opts, cast: fixedCast })).shots)
          data = fixed
          cast = fixedCast
          shots = fixedShots
          wrong = wrongPlaces(shots, opts.backdrop)
        } catch {
          // keep the first answer; the note below says what does not fit
        }
      }
      let settingNote = String(data.settingNote || '').replace(/\s+/g, ' ').trim().slice(0, 400)
      if (wrong.length) settingNote = `${settingNote ? settingNote + ' ' : ''}The story still mentions ${wrong.join(' and ')}, which the "${opts.backdrop}" backdrop cannot show.`.trim()
      sendJson(res, 200, { title: String(data.title || '').slice(0, 80), settingNote, cast, shots, costUsd: cost || null })
      return true
    } catch (error) {
      const notSignedIn = /auth|login|log in|api key|credential|401/i.test(error.message)
      sendJson(res, notSignedIn ? 401 : 502, {
        error: notSignedIn ? 'not_signed_in' : 'ai_error',
        message: notSignedIn
          ? 'Claude is not signed in on this PC. Run "claude" in a terminal and use /login (or put ANTHROPIC_API_KEY in .env), then restart the studio.'
          : `The episode could not be read (${error.message}). Try again.`,
      })
      return true
    }
  }
}
