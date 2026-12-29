# 兔兔陪练 Implementation Plan

> **For agentic workers:** Implement task-by-task. Do not commit unless the user asks.

**Goal:** Add rule-based corrective coaching to free read-aloud practice.

**Architecture:** `coach.mjs` decides the coaching plan from an assessment. The server exposes fixed lines and attaches the plan to assessment responses without storing it. `public/coach.js` plays the sequence, starts a short drill, and restores the original card.

**Tech Stack:** Node.js, existing demo TTS, browser practice UI, `node --test`.

## Global Constraints

- UI name is 「兔兔陪练」. No free conversation and no new audio upload.
- Do not change scoring or the mini program.
- Enable only for `sheet`, `round`, and `custom` when coaching and auto assessment are on and the card has no parent mark.
- Commits only when the user asks.

---

### Task 1: Coaching rules

**Files:** Create `coach.mjs`, `coach.test.mjs`

- [ ] Write failing tests for clear result, five kinds, order, 包子/抛子, 高/刀, 哥哥/得得, missing demo, and line ids.
- [ ] Run `node --test coach.test.mjs` and confirm failure.
- [ ] Implement `COACH_LINES`, `coachSpeechItems()`, `coachPlan()`.
- [ ] Re-run the test and `npm test`.

### Task 2: Server wiring

**Files:** Modify `server.mjs`, `Dockerfile`

- [ ] Register coach speech items, return `coachLines` from `/api/library`, attach `coach` on assess responses without saving it.
- [ ] Copy `coach.mjs` in the Dockerfile.

### Task 3: Practice UI

**Files:** Create `public/coach.js`. Modify `public/practice.js`, `public/app.js`, `public/learning.js`, `public/rewards.js`, `public/course.js`, `public/index.html`, `public/styles.css`

- [ ] Start coaching after an unclear assessment, with skip and next controls.
- [ ] After a second unclear reading, run the matching drill and restore the original card, selection, and flower count.
- [ ] Add the parent switch, default on.

### Task 4: Docs and verification

- [ ] Update README.
- [ ] Rebuild the container, run `npm test`, and verify the practice flows in the browser.
