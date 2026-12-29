// node --test tests/*.test.mjs
// PomoModel.js is a QML `.pragma library` script, not a module: load it by
// dropping the pragma and returning its top-level functions.
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

const src = readFileSync(new URL("../PomoModel.js", import.meta.url), "utf8").replace(/^\.pragma library$/m, "")
const names = [...src.matchAll(/^function (\w+)/gm)].map((m) => m[1])
const Pomo = new Function(`${src}\nreturn { DEFAULTS, ${names.join(", ")} }`)()

test("config fills in the new settings", () => {
  const c = Pomo.config({})
  assert.equal(c.music, true)
  assert.equal(c.showSubject, true)
  assert.equal(c.todoistFilter, "today | overdue")
  const d = Pomo.config({ music: "false", todoistFilter: "##WGU | @study" })
  assert.equal(d.music, false)
  assert.equal(d.todoistFilter, "##WGU | @study")
})

test("cleanSubject flattens control characters and caps length", () => {
  assert.equal(Pomo.cleanSubject("  D340\tch.4\nreading  "), "D340 ch.4 reading")
  assert.equal(Pomo.cleanSubject(null), "")
  assert.equal(Pomo.cleanSubject("x".repeat(300)).length, 120)
})

test("cleanTaskId only accepts plain ids", () => {
  assert.equal(Pomo.cleanTaskId("6X7rM8997g3RQmvh"), "6X7rM8997g3RQmvh")
  assert.equal(Pomo.cleanTaskId("../close"), "")
  assert.equal(Pomo.cleanTaskId(""), "")
})

test("addRecent puts the newest first, dedupes and caps", () => {
  assert.deepEqual(Pomo.addRecent(["A", "B"], "b"), ["b", "A"])
  assert.deepEqual(Pomo.addRecent(["A"], ""), ["A"])
  const many = Array.from({ length: 20 }, (_, i) => "s" + i)
  assert.equal(Pomo.addRecent(many, "new").length, 8)
})

test("shorten adds an ellipsis only when needed", () => {
  assert.equal(Pomo.shorten("short", 10), "short")
  assert.equal(Pomo.shorten("a longer subject", 8), "a longe…")
})

test("focusEntry rounds minutes and normalizes fields", () => {
  const e = Pomo.focusEntry(1000, 2000, 12.6 * 60000, 25 * 60000, "skipped", " D340 ", "bad id!")
  assert.deepEqual(e, {
    start: 1000, end: 2000, minutes: 13, planned: 25, outcome: "skipped",
    subject: "D340", taskId: ""
  })
  assert.equal(Pomo.focusEntry(0, 0, 0, 0, "weird", "", "").outcome, "done")
})

test("doneEntry keeps a clean task id and subject", () => {
  assert.deepEqual(Pomo.doneEntry(1234.4, " D340 ch.4 ", "6hr3xWqPh8pF9JV2"), {
    kind: "done", at: 1234, subject: "D340 ch.4", taskId: "6hr3xWqPh8pF9JV2"
  })
  assert.equal(Pomo.doneEntry(0, "", "bad id!").taskId, "")
})

test("playersToPause skips proxies, idle and uncontrollable players", () => {
  const players = [
    { dbusName: "org.mpris.MediaPlayer2.playerctld", isPlaying: true, canPause: true },
    { dbusName: "org.mpris.MediaPlayer2.chromium.instance42", isPlaying: true, canPause: true },
    { dbusName: "org.mpris.MediaPlayer2.spotify", isPlaying: false, canPause: true },
    { dbusName: "org.mpris.MediaPlayer2.mpv", isPlaying: true, canPause: false, canTogglePlaying: false },
    { dbusName: "org.mpris.MediaPlayer2.pandora", isPlaying: true, canPause: false, canTogglePlaying: true }
  ]
  assert.deepEqual(Pomo.playersToPause(players).map((p) => p.dbusName), [
    "org.mpris.MediaPlayer2.chromium.instance42",
    "org.mpris.MediaPlayer2.pandora"
  ])
})

test("extendBlock keeps planned = elapsed + remaining", () => {
  const min = 60000
  assert.deepEqual(Pomo.extendBlock(25 * min, 10 * min, 5 * min), { plannedMs: 30 * min, remainingMs: 15 * min })
  // 20 min in, 5 left, minus 10: the 20 focused minutes must survive.
  assert.deepEqual(Pomo.extendBlock(25 * min, 5 * min, -10 * min), { plannedMs: 20 * min, remainingMs: 0 })
  assert.equal(Pomo.extendBlock(25 * min, 5 * min, Infinity).remainingMs, 24 * 60 * min)
})

test("blockMs clamps to a minute and a day", () => {
  assert.equal(Pomo.blockMs(0), 60000)
  assert.equal(Pomo.blockMs(25), 25 * 60000)
  assert.equal(Pomo.blockMs(Infinity), 24 * 60 * 60000)
})
