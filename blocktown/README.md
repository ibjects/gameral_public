# Blocktown 2.3 — A Town Run by AI

Blocktown is a top-down, AI-directed town with driving, police, recurring residents, working equipment, branching missions and a continuing story. The release is a single self-contained `index.html`; it needs no build step or production JavaScript dependencies.

## Run or publish

Open `index.html` in a browser, or serve this folder:

```sh
python3 -m http.server 8000
```

Publish `blocktown/index.html` over the previous game file. Keep the existing `icon.png` for browser and share branding. Start **Play local story** to play without an API key. **New story** uses the Gemini key entered on the title screen; leave the model on `auto` for a free key. Existing version 1 saves migrate when continued.

## What changed in 2.3

**A crew of small AIs.** One big request used to write, draw and engineer everything. Now each job has its own small AI with a short brief:

| AI | Job | When it runs |
| --- | --- | --- |
| Story | Writes one chapter: people, steps, twist, rules, choices, season arc | Once per chapter |
| Maker | Draws the machines and vehicles the Story AI described in words | In the background, after the mission has started |
| City | Deals about four street events, side hustles and temporary laws in one request | When the event deck runs low |
| Voices | Speaks for residents and strangers (press F next to anyone) | When you talk to someone |
| Fixer | Repairs a chapter the engine cannot run | Only after the engine's own repair is not enough |

If the Fixer also fails, the engine swaps the parts that cannot run and plays the rest. Only the Story AI can hold up a chapter. If the Maker, City or Voices AI fails, the engine's sketches, event deck or stock lines are used.

**Built for free keys.** On `auto`, each AI has its own ordered list of models from Google's free tier. A model that reports a quota error is rested until its window opens, and the job moves to the next one. When every model is resting, the town stays playable and the saga waits.

**Things the game never had programmed.** The AI combines *effects* (`cash:200`, `lights:off:20`, `spawn:hostile:3:Name`, `size:2:30`, `mood:follow:20`…) and *rules* ("when this happens, do that": `{"on":"crash","do":["hurt:8"]}`). They work in steps, choices, machines and events. The engine clamps every value and ignores unknown effects. New step types: `chase`, `tail`, and `custom`, a challenge the AI defines.

**Streets.** Buildings, trees, cars and AI-made machines have height and lean away from the camera. Near misses, drifts, wrecks and escapes chain into a combo that pays cash and raises your street rank. From two stars, police also hunt you by car. City events and side hustles run between jobs, with or without a key.

## Mobile controls and creative construction in 2.2

The mobile mission starts as a slim tab on the left. Tap it to slide the full objective and AI status into view; tap again to close it. New objectives light the tab without covering the street. The minimap sits just above the joystick. The top HUD is smaller, service meters move into City, and City, Map, Thread and Journal are available through the single menu button. The desktop HUD retains its existing arrangement.

Car touch controls follow screen direction: drag south to drive south, regardless of the car’s previous heading. The car steers toward the drag, the stick strength controls acceleration, and dragging behind the car brakes and reverses. A gold arrow shows the car’s heading. Release to coast and hold BRAKE to stop. Keyboard pedal and steering controls are retained.

Each chapter receives a creative brief based on the saved saga, recent mission verbs and previous inventions, including sites retired from the map. The director gets underused play patterns and wider inspirations such as culture, craft, relationships and businesses. These are suggestions within the established story. They use the same chapter request; no extra brainstorming API calls are made.

The creation engine now supports linked state conditions: an action’s `requiresObjects:[{id,state}]` checks the actual state of another device. This allows calibration rigs, locks, evidence processors and linked mechanisms with prerequisites beyond electrical power. Every mission branch must satisfy those conditions, and timed work rechecks them before consuming supplies. Referenced devices are protected during cleanup and included in the director’s snapshot.

Parts can specify `whenState`, making an object visibly change as it opens, is repaired or becomes stocked. The same saved state controls its actions and its drawing. New inventions and their controls are recorded in mission history so the director can reuse them and avoid repeating the same device.

Power runs lights, traffic signals and connected equipment; supplies affect clinic prices and stocked services. They provide optional causes and consequences when a story needs them. Stable city services leave room for other kinds of stories.

## Story identity and automatic recovery in 2.1

**New story** gives Gemini a fresh saved saga identity, world seed and creative starting direction. The AI chooses the premise, city identity, cast, conflict and opening. The starter town supplies neutral playable services; its infrastructure does not impose the local harbor plot.

**Continue** restores the same saga, premise, city, choices, inventory and exact mission step. Future requests explicitly continue that story from recorded outcomes. Resolved plot threads stay resolved; the director can develop related new arcs without resetting the city.

An AI outage leaves the town playable immediately. It does not install a local chapter or overwrite the current mission. The director keeps retrying with increasing waits, respects provider retry windows, and shows a countdown. Retrying while a mission is active requests a world update rather than replacing the objective. Retry state survives saves and reloads. Requests pause while the game is paused or its tab is hidden, and resume when play resumes. Explicit local story mode remains available separately.

The provider schema retains every gameplay field but avoids the nested array limits that caused live Gemini HTTP 400 rejections. Array, reference, inventory, state, power and branch limits remain enforced by the game. A provider that rejects the structured format gets one JSON-mode compatibility attempt with the same detailed game validation.

The AI receives actual ammunition, cash, equipment costs, work durations, supplies, cooldowns, state changes, power connections, emergencies and mission progress. A failed connection never becomes fictional city history.

## What changed in 2.0

- Creations are assembled from actual rectangle, circle, line and polygon parts. Their drawing dimensions also determine their physical footprint. SVG and glyph assets remain supported.
- Equipment has a purpose, condition, state, power dependencies and up to four usable actions. Actions can require tools, consume supplies, produce items, repair, switch equipment, restore health, or change city conditions.
- Work takes time. Leaving the work area or taking damage cancels it without consuming the inputs or charging the player.
- The harbor transformer supplies the clinic cold room and the community transmitter. Fixing the transformer enables those places. Delivering medicine stocks the clinic; broadcasting evidence produces an actual public record.
- City services continue during free roam. A freight counter sells medicine, the workshop lends tools, and the cafe and clinic offer recovery. Story jobs are optional.
- Named residents retain their identities and follow work/home schedules. Deaths and completed jobs become durable facts supplied to the director. Mission cleanup keeps surviving recurring residents.
- Traffic follows visible signals. Electricity powers lights and signals. Rain changes traction and braking. Fire crews navigate to incidents and extinguish them.
- Marked rooftop helipads support actual landings and stairwell access. Ordinary solid roofs remain blocked.
- The fallback story follows the opening neighborhood chain and then creates varied jobs and service sites. Failed repair work can open a different backup solution. Completed temporary sites can retire without deleting essential infrastructure or its power connections.
- Districts have consistent residential, industrial, market, medical and transit zoning. Visited districts keep their geometry.
- Saves run in order: an awaited save includes its requested snapshot even when another write was in flight.

## Controls

| Control | Action |
| --- | --- |
| WASD / arrows | Walk; accelerate, brake/reverse and steer in vehicles |
| Shift | Sprint on foot |
| Mouse + click | Aim and fire |
| Space | Auto-aim/fire on foot or in an armed vehicle; handbrake in an ordinary car |
| R | Reload |
| E | Enter/exit a vehicle; use the stairwell at a rooftop helipad |
| F | Talk, collect, deliver, use a creation, open a service or select a mission choice |
| H | Take off / land in a flying vehicle |
| Q | Inspect nearby equipment |
| C | City services, working places, consequences and free roam |
| G | Vehicle horn |
| Z | Draw / holster the weapon |
| J / T / M | Journal / story thread / map |
| Escape | Pause / resume |

Touch controls include a screen-relative joystick, ENTER/EXIT, USE, FIRE/BRAKE, SPRINT, RELOAD and flight controls. The left JOB tab opens mission details; the menu button opens secondary screens. Menus pause the simulation; mission conversations hold their objective timer.

## AI architecture and request budget

Each AI in the crew gets only what its job needs. The Story AI receives the saga, season arc, cast, recent outcomes, nearby working objects, your inventory and how you have been playing. The Maker receives a description, a size and a list of states. Every response uses a JSON schema.

`tidyPlan` first repairs common slips without a request. The client then checks references, inventory along every branch, object states, power, affordability, forward-only mission edges, artwork bounds and safe placement. A plan that still fails gets one Fixer request, then `salvagePlan`. Construction applies atomically; a rejected build cannot leave half its changes in the city.

On `auto`, a normal chapter costs one Story request, plus one Maker request per three new designs. **Economy** deals City events at most every 7 minutes; **Lively** at most every 3.5 minutes. Requests pause while the game is paused or its tab is hidden.

`auto` only uses models listed with a free tier when 2.3 was written; the lists are in `CREW`. If billing is enabled for the key's project, Google charges for these requests. Typing one model name uses only that model, with one request per attempt; the City and Voices AIs then stay off in Economy mode. Google applies limits per project and per model, so a second key in the same project does not add quota.

Provider references: [models](https://ai.google.dev/gemini-api/docs/models), [free tier](https://ai.google.dev/gemini-api/docs/pricing), [structured output](https://ai.google.dev/gemini-api/docs/structured-output), [quota and rate limits](https://ai.google.dev/gemini-api/docs/rate-limits).

## Creation format

This is an example of a new working object; it is data interpreted by the engine. The Story AI normally sends `look` (one sentence) instead of `parts`, and the Maker AI supplies the parts:

```json
{
  "creations": [{
    "id": "water_analyzer",
    "name": "Canal water analyzer",
    "purpose": "Tests a water sample and produces a signed report.",
    "role": "utility",
    "dx": 400,
    "dy": 200,
    "w": 60,
    "h": 40,
    "state": "working",
    "parts": [
      {"shape":"rect","w":90,"h":80,"fill":"#749c98"},
      {"shape":"circle","r":20,"fill":"#d2d6b5","motion":"spin"}
    ],
    "actions": [{
      "id": "analyze",
      "label": "Test the water sample",
      "verb": "operate",
      "consume": ["Water sample"],
      "gives": ["Signed water report"],
      "duration": 4,
      "city": {"safety": 3}
    }]
  }]
}
```

A mission first collects `Water sample`, then uses `{ "type":"use", "creation":"water_analyzer", "action":"analyze" }`, then delivers `Signed water report`. The validator rejects the plan if the sample cannot be obtained on every branch.

Parts use local coordinates from -50 to 50 around the object center. Geometry is clipped to the same bounds used for collision. `links` connects equipment to existing power sources; cycles are rejected. `requiresObjects:[{"id":"lens_jig","state":"working"}]` gates an action on another device’s real state. A part with `whenState:"open"` appears only when its object is open. `requires` checks tools without removing them, `consume` removes input items, and `gives` produces output. `once:false` plus a cooldown permits repeatable services.

The AI can invent new designs and combinations of these capabilities. It cannot create an entirely new physics engine merely by naming a vehicle or drawing a picture. No generated JavaScript is executed.

## Code map

All runtime code is inside `index.html`:

| Entry point | Responsibility |
| --- | --- |
| `newState`, `ensureLivingState`, `validSave` | State, version migration and import validation |
| `saveGame`, `storageInit` | Ordered persistence in IndexedDB, with localStorage fallback |
| `CREW`, `callCrew`, `crewJob` | The small AIs, their model order, quota resting and background jobs |
| `direct`, `livingAskGemini`, `directorSchema` | Chapter requests, structured responses and retry |
| `tidyPlan`, `salvagePlan`, `spiceUp` | Repairs and complications that cost no request |
| `runFx`, `emit`, `normalizeRule` | Effects, triggers and AI-written rules |
| `streetTick`, `startEvent`, `LOCAL_EVENTS` | Combos, street rank, city events and side hustles |
| `runnerTick`, `cruiserTick`, `sceneTick` | Getaway cars, police cars, chase/tail/custom steps |
| `paintBuildings`, `boxWalls` | Building height and perspective |
| `contextSnapshot`, `livingSnapshot`, `inventionBrief` | Actual world knowledge, objective dependencies and creative direction sent to the director |
| `validateChapter`, `validateLivingMission` | Branch, inventory, power, state and cost validation |
| `applyWorld`, `buildCreations` | Atomic construction and safe physical placement |
| `performCreationAction`, `tickWork` | Working controls, costs, inputs, outputs and interruption |
| `compileMission`, `missionTick` | Mission activation, progress, branching and outcomes |
| `groundedLocalPlan`, `recoverLocalStory` | Continuing offline jobs and failure recovery |
| `cityTick`, `tickResponders`, `navigateWalker` | Services, routines, emergency response and navigation |
| `paintParts`, `drawCreations`, `roadPaint` | Native artwork, equipment states and city graphics |
| `livingToggleFlight`, `rooftopAccess` | Clear-street and rooftop landings, stairwells |
| `cityBoard` | City needs, tracking working places, facts and free roam |

## Verification

Development checks use Playwright; the published game does not depend on it:

```sh
npm install
npx playwright install chromium
npm test
```

To use an already installed Chromium binary, set `BLOCKTOWN_BROWSER` to its executable path when running the tests.

The suite covers mobile drawers and menus across seven viewports, actual touch driving and cancellation, cardinal and reverse steering, analog acceleration, linked-state branch validation, state-dependent artwork, invention memory, desktop and touch layouts, keyboard interaction, mission completion and reward idempotency, creation placement across multiple seeds, generated equipment through the API/UI boundary, power and inventory dependencies, interrupted work, failure recovery, persistent residents, rate-limit fallback, save migration, traffic signals, rooftop access, fire response and longer local story/simulation runs.

The 2.3 tests cover model failover and resting, a rejected key, background drawing, chapter salvage, event decks, effect limits, rule limits, chase and tail, police cars, combos, strangers and older saves, all with intercepted responses. Version 2.3 has not been checked against the live Gemini service.

Live Gemini checks of an earlier version verified distinct fresh stories and a saved saga continuing into chapter two, including a newly authored clock mechanism. The supplied test credential is not embedded in the game or exported saves. Automated failure and retry scenarios use intercepted responses for reproducible checks.
