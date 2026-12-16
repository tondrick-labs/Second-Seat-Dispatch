# Second Seat Dispatch

An airline-style dispatcher for general aviation pilots. Each pilot enters their own profile, aircraft and flight; the app pulls live weather, runs the flight math in code, and has Claude act as the dispatcher: a GO / GO WITH CONDITIONS / NO-GO call, an advisory release the PIC signs, flight following, and hold/divert/delay advice.

> Advisory only. Not an FAA-approved weather source or a Part 121 dispatch release. The pilot in command is responsible for the flight (14 CFR 91.3, 91.103). Always get an official briefing.

## What it does

| Dispatcher duty | How the app handles it |
|---|---|
| Flight planning | Great-circle distance and course, GFS winds aloft at three points, ground speed, climb/cruise/descent time, ETE/ETA (Z and local) |
| Fuel | Taxi, trip, alternate, reserve (91.151 / 91.167), 10% contingency, required vs on board, landing fuel, endurance. Rounded against the pilot |
| Weather monitoring | METAR, TAF, PIREPs, SIGMETs, G-AIRMETs and CWAs from aviationweather.gov; only advisories within 25 NM of the route are kept |
| Alternates | 91.169 1-2-3 rule from the destination TAF (ETA ±1 hr, TEMPO lines included); legs and fuel to each listed alternate |
| Runways | Head/tail and crosswind for every runway end, with gusts; density altitude |
| Personal minimums | Ceiling, visibility, gust and crosswind limits checked at departure and destination |
| Crew legality | Duty hours at ETA against the pilot's own limit; flight review, medical and IFR currency dates |
| Maintenance | Open squawks and inop items are judged against 91.213(d) and the planned conditions |
| NOTAMs | Pilot pastes the ForeFlight/FAA briefing; the dispatcher pulls out what matters (no free live NOTAM API exists) |
| At a glance | The dispatcher's 3-6 key notes in red / amber / green, plus color-coded tiles for departure, destination, crosswind, fuel, hazards, alternate, weight, pilot, and anything not checked |
| Flight picture | Route map (OpenStreetMap) with airports colored by flight category and SIGMET / G-AIRMET / CWA areas; side profile with terrain, climb-cruise-descent, freezing level and advisory altitude bands |
| Release | Airline-style release block, PIC sign button (locks it), print, and "void if" conditions |
| Flight following | After "Departed", weather is re-checked every 15 minutes while the page is open; check-ins and a timeline |
| Delay / divert | Nearby airports with current METARs and one recommendation with fuel math |

All personal data (profile, aircraft, flights) stays in the pilot's own browser (localStorage). The server only proxies weather and calls Claude.

## Data sources
- aviationweather.gov Data API (no key): `metar`, `taf`, `pirep`, `airsigmet`, `gairmet`, `cwa`, `airport`.
- Winds aloft: the old FD wind tables were retired in 2026, so winds and freezing level come from the GFS model via Open-Meteo (`api.open-meteo.com`). Cross-check with your ForeFlight NavLog.
- If a source fails, the app says so and the dispatcher lists it as unchecked. It never fills in weather.

## Run it locally
```bash
npm install
cp .env.example .env.local   # add ANTHROPIC_API_KEY
npm run dev                  # http://localhost:3000
npm test                     # flight-math and briefing tests (offline, recorded weather)
```

## Deploy on Vercel (free tier)
1. Import this GitHub repo at vercel.com/new.
2. Add environment variables: `ANTHROPIC_API_KEY` (required) and `ACCESS_CODE` (recommended for a public site).
3. Deploy. Share the URL and the access code with the pilots you want to use it.

Each release is one Claude Opus call with the full briefing. Expect a few cents per release and less per flight-following update; watch usage in the Claude Console.

## Code map
- `lib/calc.ts` — pure flight math (tested in `tests/calc.test.ts`)
- `lib/weather.ts` — fetches live data and assembles the briefing (tested offline in `tests/briefing.test.ts`)
- `lib/dispatcher.ts` — the Claude dispatcher prompt and structured outputs
- `app/page.tsx` — the whole UI
