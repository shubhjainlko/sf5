# OrbitGuard AI

Predict Early. Decide Wisely. Protect Space.

OrbitGuard forecasts the final recorded conjunction risk from early ESA CDMs. It reports a separate dangerous-event probability, an advisory manoeuvre recommendation, a calibrated confidence value where supported, and a prediction interval. The backend serves held-out event replay, risk history, explanations, decision simulation and measured benchmarks.

## Start the local backend

Run these commands from the repository root in PowerShell. The checked-in lock records the environment used to produce the model artifacts, on Windows x64 and Python 3.14.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.lock.txt
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

The existing workspace virtual environment can be used directly with the last command. If the Windows Store alias intercepts `python`, invoke the installed Python executable when creating the virtual environment. On the development laptop that executable is `$env:LOCALAPPDATA\Python\pythoncore-3.14-64\python.exe`. Open [Swagger](http://127.0.0.1:8000/docs) or [health](http://127.0.0.1:8000/health).

## Train from ESA data

The trainer detects the official archive at `data/raw/train_data.zip`. It can acquire the archive with `--download`. An existing copy can be supplied with `--data PATH`. [ESA data](https://kelvins.esa.int/collision-avoidance-challenge/data/) · [Archive catalog and attribution](https://doi.org/10.5281/zenodo.4463683)

```powershell
.\.venv\Scripts\python.exe -m ml.training --download
.\.venv\Scripts\python.exe -m pytest -q
```

Training runs offline when the archive is already on disk. Use `--horizons 48` for the primary model only. The default trains 48, 72, 96 and 120-hour models. `--risk-threshold-log10` changes the research label threshold at training time. The default is `-6`, which corresponds to the ESA benchmark of one in a million. [ESA scoring](https://live.kelvins.esa.int/collision-avoidance-challenge/scoring/)

## Handoff

- [API contract](API_CONTRACT.md), [OpenAPI](docs/openapi.json) and [captured responses](docs/api_examples.json) for frontend integration.
- [Data audit](DATASET_AUDIT.md) and [architecture](ARCHITECTURE.md) for evaluation assumptions and the cutoff policy.
- [Verification results](TEST_RESULTS.md), [benchmark](artifacts/metrics/benchmark.json), [stress tests](artifacts/metrics/reliability.json) and [split manifest](artifacts/metrics/split_manifest.json).
- Local binary model, replay data and preprocessing bundles in `artifacts/models/orbitguard.joblib`. Rebuild this file after a fresh clone.
- SQLite audit database in `artifacts/decisions.sqlite`. Set `ORBITGUARD_AUDIT_DB` to choose another file.

The evaluation target is the risk recorded by the last CDM. The release lacks absolute event chronology, so the benchmark uses seeded event-disjoint partitions. Read the data audit before interpreting retrospective scores or recommendations.

## Neural Knights · StarForge Phase 2

The Decision Stability Lab is available from event detail and the dedicated stability routes. [Phase 2 report](PHASE2_REPORT.md) covers the 48-hour research candidates, their held-out confirmation and the audit of Lab review flags.

Reproduce the research results separately from the Phase 1 artifacts with `python -m ml.phase2`. Generate the validation plots with `python -m scripts.plot_phase2` in an environment with Matplotlib installed. The API uses the original inference dependencies.
