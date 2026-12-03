# Pacelab

A personal training-insights dashboard for Garmin data. It focuses on what Garmin Connect doesn't show, especially for watches like the **Forerunner 45**, which have no Training Status, Training Load, Load Focus, HRV Status, Training Readiness or Hill Score.

- **Frontend:** React, Vite, Tailwind v4, shadcn/ui and Recharts. The theme is a dark graphite background with lime accents.
- **Backend:** FastAPI and SQLite. The analytics engine is plain Python with no numpy or pandas.

## What it shows

| Page | Insights |
|---|---|
| **Overview** | Headline tiles only. Training: this week, 5 km prediction vs goal, VO2max, form. Body: resting HR, illness check, sleep, intensity minutes. Plus recent sessions. Each tile opens its detail page |
| **What works** (the lab) | Which training was followed by fitness gains across your whole history: **per week**, per 2- or 4-week block, and **per run**. It uses partial correlations controlled for training volume and starting fitness, bootstrap intervals that account for week-to-week correlation, dose-response thirds, a joint model across run types, and a run-type effect plot |
| **Fitness** | Grade-adjusted pace at a fixed heart-rate band, aerobic decoupling (cardiac drift), pace–duration curve vs last year, critical speed and D′, best efforts found inside runs, VO2max |
| **Training** | Weekly volume by auto-classified session type, intensity split against the 80/20 guide, fitness/fatigue/form from heart-rate TRIMP, a **race-day planner** with taper projection, and injury-risk signals (ramp rate, acute:chronic workload ratio, long-run share), and a 12-month consistency calendar |
| **Plan** | A periodised 5 km plan (base, build, sharpen, taper) built around fixed team-sport days, modelled on a reference block from your own history. Paces come from your current VDOT, volume ramps at most 12% a week with an easier week every 4th, and completed runs are ticked off automatically |
| **Race predictor** | Flat-course race times from four models (recent races, Garmin VO2max calibrated to your races, a fitness-markers regression, critical speed), each back-tested on your past races and blended by accuracy. Includes hill and taper scenarios, factor contributions, 5 km fitness over your history, and the gap to a goal time |
| **Recovery** | A strain score that warns of illness or overreaching (built from resting HR, stress, Body Battery and sleep), the resting-HR baseline, sleep window and regularity, what affects your next day, recovery time per session type |
| **Health** (research) | Your Garmin numbers placed against peer-reviewed cohort studies, with the paper, effect size and caveats on each card: **fitness age** and VO2max percentile (HUNT3 norms, Loe 2013) with mortality gradients (Kodama 2009, Mandsager 2018) and the long-run fitness trend (Tari 2019, dementia); **intensity minutes** vs WHO 2020 and Wen 2011; **daily steps** vs Paluch 2022's quartiles; **resting HR** (Zhang 2016); **sleep duration** (Cappuccio 2010, Milewski 2014); a **Sleep Regularity Index** computed from your sleep windows vs Windred 2024's quintiles; and a resting-HR **illness early warning** (Mishra 2020, Quer 2021). Stress and Body Battery are left out because they have no peer-reviewed outcome validation. There is no combined score, because the hazard ratios overlap |
| **Activities** | Every session with zones and aerobic pace. The detail page shows linked HR, pace and elevation charts, and lets you **override the session type** |

Session types (easy, long, tempo, intervals, hills, recovery, race, cross-training) are detected automatically. Each run is classified from its time above 80% and 88% of max HR, its pace variability after the warm-up, its climbing per km, and its duration compared with your recent runs.

## Setup

```bash
# backend
cd backend
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
cp .env.example .env          # then paste your Personal API key into it

# frontend
cd ../frontend
npm install

# run both (from the repo root)
npm run dev                   # API on :8000, app on http://localhost:5173  (or ./dev.sh)
```

## Getting your data in: Garmin Personal API

1. Create a key at [Garmin Connect → Personal API tokens](https://connect.garmin.com/app/settings/personalApiToken). It starts with `GCDC_` and is only shown once.
2. Put it in `backend/.env`, which git ignores:
   ```
   GARMIN_PERSONAL_API_KEY=GCDC_…
   ```
3. Start the app and open **Data & settings → Sync entire history**. The first sync lists every activity, downloads each one's original FIT file (for second-by-second HR, pace and elevation), then pulls daily summaries, stress, Body Battery, sleep and VO2max. Later syncs only fetch what's new.

How it works: the key is exchanged for a 24-hour bearer token (`POST /personalapitoken-service/…/token` with `Authorization: ApiKey …`), and data is read from `personal.connectapi.garmin.com`. The endpoints follow [Garmin's official client](https://github.com/garmin/connect-personal-api-python). Garmin publishes the response schemas only in its Swagger docs, so the parsers are tolerant of field-name variations, and every raw response is kept in the database. If something comes through empty:

```bash
cd backend
.venv/bin/python -m app.cli probe     # prints each endpoint's structure (keys/types only, no values)
.venv/bin/python -m app.cli reparse   # after fixing a parser, re-process stored responses
```

**Alternative:** drop a Garmin data-export zip or `.fit` files onto **Data & settings → Import files**.

## CLI

```bash
python -m app.cli status        # sync state + stored raw responses
python -m app.cli sync [--full] [--no-files]
python -m app.cli probe
python -m app.cli reparse
python -m app.cli import-fit PATH
python -m app.cli recompute     # recompute all metrics
```

## Settings worth setting

On **Data & settings**, enter your **birth year** (the Health page's age norms need it) and your real **max HR** (the auto-estimate from wrist HR is usually low) and an **aerobic band**: a narrow, roughly 10 bpm window inside your easy-run heart rate. The band drives the main fitness marker.

**GPS climb noise:** watches without a barometer (like the FR45) report roughly double the real climb. Pacelab subtracts a per-km noise floor, estimated from your flattest runs or set on Data & settings, before it classifies hills or adjusts race times.

## Notes on the analysis

The lab is observational. It shows what tended to follow what in *your* history, after adjusting for obvious confounders. It does not prove cause and effect. Use 2–4 week blocks and a 3–6 week lag for the most stable answers.

Data is stored in `backend/data/pacelab.db`, which git ignores. Set `PACELAB_DB` to use a different file. `tests/synthetic.py` is a dev-only fixture generator. Point it at a separate `PACELAB_DB`, because it wipes the target database.
