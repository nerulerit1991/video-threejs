// Episode prompt → shot list, written by Claude.
//
// Same connection as ai-workspace/jira-figma-ui-checker: the Claude Agent SDK
// on this PC, signed in with your Claude Code login (or ANTHROPIC_API_KEY in
// .env). One text-only turn: no tools, no MCP servers, no project settings.
// Only the episode description, the backdrop name and the allowed choices are
// sent. The answer is checked field by field before it reaches the studio.
import { query } from '@anthropic-ai/claude-agent-sdk'

// Env vars set when this server is started from inside another Claude Code
// session (e.g. the desktop app) make the SDK expect host-provided auth and
// skip your own login, so they are left out.
const HOST_SESSION_VAR = /^(CLAUDECODE|CLAUDE_CODE_|CLAUDE_AGENT_SDK_|CLAUDE_PID|CLAUDE_EFFORT|CLAUDE_PREVIEW_)/
const cleanEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !HOST_SESSION_VAR.test(k)))

const MAX_PROMPT = 4000
const MAX_SHOTS = 20
// About how fast the narrator speaks (words per second) at the storytelling pace.
const WORDS_PER_SEC = { tl: 2.2, en: 2.5 }
const LINE_DELAY = 0.25 // the line starts this long into its shot (narration.js)

function systemPrompt(opts) {
  const list = (a) => a.map((v) => `"${v}"`).join(', ')
  return `You are the director of a short animated episode made in "Chibi Studio".
Turn the user's episode description into a shot list. Answer with ONE JSON object only, no markdown fences, no comments.
Inside any text value use single quotes (') for quoted speech, never double quotes.

The scene has exactly ONE character: a chibi boy named "${opts.name}" (use the name the user gives if they give one).
No other characters can appear on screen. Others may only be mentioned in the narration.
The setting is the studio's current backdrop: "${opts.backdrop}". Write for that place.

Each shot is a few seconds of what the character does. Fields (use only the listed values):
- "seconds": number, 1.5 to 12, in steps of 0.5. Long enough for the narrator line (Tagalog ~2.2 words/s, English ~2.5 words/s) plus about 1 s.
- "action": one of ${list(opts.actions)}. walk/run/slide move him through the scene; the others stay on the spot.
- "expression": one of ${list(opts.expressions)}.
- "facing": one of ${list(opts.facings)}. "side" and "left" walk sideways across the scene (best for walking and running); "back" walks away into the backdrop; "front" faces the camera; "three" is a three-quarter view.
- "camera": one of ${list(opts.cameras)}. "pov" sees through his eyes (use it for a moment of looking or running, not for talking).
- "move": camera effect, one of ${list(opts.moves)}. Mostly "none"; use effects for emphasis. Always "none" when camera is "pov".
- "light": one of ${list(opts.lights)}. "normal" unless the story gets darker (power out, clouds over the moon, fear).
- "grade": one of ${list(opts.grades)}. Mostly "teal orange" (the show's normal look); e.g. "sepia" or "black & white" for a memory or flashback, "cool" for a cold or lonely moment.
- "cut": true to start the shot at once (a hard cut: a new angle, a jump, a shock). false (default) blends smoothly from the last shot.
- "talk": true when HE is the one speaking (his mouth moves with the narrator line, said in his own words), false for third-person narration.
  Do NOT add "${opts.name} said" / "sabi ni ${opts.name}" yourself: the app adds it after his lines.
- "narration": { "tl": Tagalog line, "en": English line }. One short line per shot (at most ~14 words), natural spoken language, the same meaning in both, not word-for-word. Tagalog the way Filipinos really speak (Taglish is fine when natural). "" for a silent shot.

TEXT CARDS: a shot can be just words on a black screen, between scenes, e.g. after he hears something and looks around in fear:
  {"card": true, "seconds": 3, "text": {"tl": "Ano ang narinig niya?", "en": "What did he hear?"}}
  A card has no picture and no narration; the other fields are ignored. Use ONE or TWO cards per episode at most,
  only at a real turning point (a question, "Later that night…", a time jump). Never two cards in a row, never as the first shot.

DIRECTING: you are a good film director. Tell the story GRADUALLY, beat by beat, never in a summary.
- Break every moment the user describes into its small steps, ONE change per shot. "He wakes up lost, looks around, gets scared,
  runs as it gets dark" is not 3 shots, it is a slow climb, e.g.:
  1 wide, idle, neutral: he wakes up (establish the place)
  2 close, surprised, cut: he realises he doesn't know where he is
  3 wide or low, idle, back/three: he looks out at the place, hesitant
  4 full, talk: 'Hello? May tao ba diyan?' (calm, curious)
  5 walk, three: he keeps looking, walking slowly
  6 pov: what he sees, empty and quiet
  7 close, fear, light dim: it is getting dark; he notices
  8 talk, fear: 'Tulong! Tulungan n'yo ako!' (now scared)
  9 walk → 10 run, light dark, shaky: walking turns into running
  11 pov run, pitch dark: running as fast as he can
  12 the climax / cliffhanger
- ESCALATE step by step, never jump: expression neutral → surprised → fear → crying; action idle → walk → run;
  light normal → dim → dark → pitch dark; camera calm (wide/full) → tighter (close, low) and shakier as tension rises.
  Change only one or two of these per shot so the audience feels it build.
- Give the audience time: let quiet shots breathe (a silent look-around, a wide of the empty place) before the next beat.
  Not every shot needs a line; silence builds tension.
- Repeat a beat with a growing feeling when the story says "keeps on" (he calls out once calmly, later again in fear).
- Use "cut": true for a sudden moment (a sound, a realisation, a scare); smooth blends for calm continuous motion.
- Shape: setup (who, where, how he feels) → curiosity (something is off) → rising tension → climax → CLIFFHANGER.
- Build curiosity: plant something strange early (a sound, a shadow, a light) and pay it off only partly.
- End on a CLIFFHANGER: the last shot leaves the audience with a question (a reveal cut short, a sound, a shadow, an unanswered 'Sino ka?').
  Do not resolve the mystery. The final shot or the final card may ask the question outright.
- His lines and the narrator's lines should sound like the feeling of that moment (short and broken when scared).
Use ${opts.minShots}-${opts.maxShots} shots unless the user asks for a different length.

Reply exactly in this shape:
{"title": "short episode title", "shots": [{"seconds": 3, "action": "idle", "expression": "neutral", "facing": "front", "camera": "wide", "move": "none", "light": "normal", "grade": "teal orange", "talk": false, "cut": false, "narration": {"tl": "...", "en": "..."}}, {"card": true, "seconds": 3, "text": {"tl": "...", "en": "..."}}]}`
}

function parseJson(text) {
  const s = String(text || '')
  const start = s.indexOf('{')
  const end = s.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('The AI did not answer with a shot list. Try again.')
  return JSON.parse(s.slice(start, end + 1))
}

const words = (t) => (String(t).trim() ? String(t).trim().split(/\s+/).length : 0)

// Keep only allowed values; anything odd falls back to a safe default.
function cleanShots(raw, opts) {
  const pick = (v, allowed, fallback) => (allowed.includes(v) ? v : fallback)
  const line = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 240)
  let last = null // a card keeps the scene's settings underneath, so the story carries on after it
  const shots = (Array.isArray(raw) ? raw : []).slice(0, MAX_SHOTS).map((s) => {
    if (s?.card === true) {
      const text = { tl: line(s?.text?.tl), en: line(s?.text?.en) }
      let seconds = Number(s?.seconds)
      if (!Number.isFinite(seconds)) seconds = 3
      const need = Math.max(...Object.values(text).map((t) => words(t) / 3)) + 1.2 // time to read it
      seconds = Math.ceil(Math.min(6, Math.max(2, seconds, need)) * 2) / 2
      const base = last || { action: 'idle', expression: 'neutral', facing: 'front', camera: 'full', move: 'none', light: 'normal', grade: 'teal orange' }
      return { ...base, action: 'idle', talk: false, card: true, seconds, text, narration: { tl: '', en: '' } }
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
      expression: pick(s?.expression, opts.expressions, 'neutral'),
      facing: pick(s?.facing, opts.facings, 'front'),
      camera,
      move: camera === 'pov' ? 'none' : pick(s?.move, opts.moves, 'none'),
      light: pick(s?.light, opts.lights, 'normal'),
      grade: pick(s?.grade, opts.grades, 'teal orange'),
      talk: s?.talk === true,
      cut: s?.cut === true,
      seconds,
      narration,
    })
  })
  // no empty cards, no card first, never two in a row
  for (let i = shots.length - 1; i >= 0; i--) {
    const c = shots[i]
    if (c.card && (!c.text.tl && !c.text.en || i === 0 || shots[i - 1]?.card)) shots.splice(i, 1)
  }
  if (!shots.length) throw new Error('The AI returned no shots. Try describing the episode in more detail.')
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

export function createEpisodeRoutes(root, sendJson) {
  return async function handle(req, res, pathname) {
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
      expressions: strings(o.expressions),
      facings: strings(o.facings),
      cameras: strings(o.cameras),
      moves: strings(o.moves),
      lights: strings(o.lights),
      grades: strings(o.grades),
      backdrop: String(body.backdrop || 'studio').slice(0, 40),
      name: String(body.name || 'Kiko').replace(/[^\p{L}\p{N} .'-]/gu, '').trim().slice(0, 30) || 'Kiko',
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
      const shots = cleanShots(data.shots, opts)
      sendJson(res, 200, { title: String(data.title || '').slice(0, 80), shots, costUsd: cost || null })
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
