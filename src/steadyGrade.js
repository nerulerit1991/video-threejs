// One colour grade for the whole video. The look only changes for a real
// flashback or memory: a run of at least FLASHBACK_MIN shots in a row graded
// sepia or black & white. Anything else (a grade that flips shot to shot) is
// set back to the episode's main grade. Text cards are skipped over.
export const FLASHBACK = new Set(['sepia', 'black & white'])
export const FLASHBACK_MIN = 3

export function steadyGrades(shots, fallback = 'teal orange') {
  const pics = shots.map((s, i) => [s, i]).filter(([s]) => !s.card)
  if (!pics.length) return { shots, changed: 0 }
  // the main grade: the most used outside flashbacks
  const count = new Map()
  for (const [s] of pics) {
    const g = s.grade || fallback
    if (!FLASHBACK.has(g)) count.set(g, (count.get(g) || 0) + 1)
  }
  const main = [...count].sort((a, b) => b[1] - a[1])[0]?.[0] || fallback
  const keep = new Set()
  for (let a = 0; a < pics.length; ) {
    const g = pics[a][0].grade || fallback
    let b = a
    while (b + 1 < pics.length && (pics[b + 1][0].grade || fallback) === g) b++
    if (FLASHBACK.has(g) && b - a + 1 >= FLASHBACK_MIN) for (let k = a; k <= b; k++) keep.add(pics[k][1])
    a = b + 1
  }
  let changed = 0
  const out = shots.map((s, i) => {
    if (s.card || keep.has(i) || (s.grade || fallback) === main) return s
    changed++
    return { ...s, grade: main }
  })
  return { shots: out, changed, main }
}
