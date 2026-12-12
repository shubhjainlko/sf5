# OrbitGuard AI final backend test results

The complete project suite passed **41 tests** in **228.62 seconds** with the project virtual environment. One existing Starlette test-client deprecation warning was emitted. The suite ran while the development validation was in progress. [Test suite](tests/)

```powershell
.\.venv\Scripts\python.exe -m pytest -q -p no:cacheprovider
```

| Check | Result |
| --- | --- |
| Frozen 48h classifier parity | All **2,167** saved blind advisories matched. Classifier probabilities, retained continuous estimates and interval endpoints matched to `1e-12`. The test read public observations and saved blind predictions, without opening competition labels. |
| Temporal cutoff | The full suite checked adding, removing and changing post-cutoff rows and verified all four horizon outputs. |
| Replay and audit | Blind replay and assessment concealed final recorded risk until explicit reveal. SQLite rollback, persisted history and operator approval/override tests passed. |
| Rollback and integrity | Explicit legacy rollback and corrupt-release fallback passed. The rollback bundle matched the original serving bundle. The release retained its exact threshold and feature order. |
| Input validation | Automated cases passed for malformed CSV, upload limits, unavailable history, invalid input, safe errors and a failed audit transaction. |
| Development Stability Lab parity | For 24 authentic development histories, batch metrics and the API's underlying Lab used the same original probability, scenario count, score and flags. The seeded result reproduced. Invalid perturbations that removed all usable observations returned an unavailable probability. |

The checkout test used a temporary SQLite database and the workspace's lock-matched Windows environment. The original data and model content hashes are recorded for verification. [Protected hashes](docs/phase5a_protected_hashes.json) · [Stability Lab validation](PHASE4F_REPORT.md)

## Live HTTP verification

- A real isolated Uvicorn instance exercised **24 paths and 25 OpenAPI operations**. The response schema matched the committed OpenAPI document. The capture exercised event 349 for the held-out replay workflow, including the explicit reveal and printable assessment, and separately checked uploaded CSV and JSON histories. The historical reveal used the original replay catalog.
- Malformed CSV, a 524,289-byte upload, missing or non-finite risk, invalid horizon and event ID, invalid simulation seed and zero cost ratio returned structured errors. The configured CORS preflight succeeded and an unconfigured origin was rejected with no allow-origin header.
- Live approval was idempotent. A contradictory operator action returned **409** and preserved the prior audit record. The capture also exercised simulated override. **32** repeated predictions sent by eight concurrent clients agreed and wrote unique audit IDs.
- The checkout activated the exact Phase 4D version and threshold, served the three retained longer horizons and shut down cleanly. Analytics returned **82.42%** empirical interval coverage with **90%** nominal coverage. [Runtime test data](docs/phase5a_performance.json)
- The final staged tree also started with Git's automatic line-ending conversion disabled, with all nine runtime and source-data checksums intact. Port 8000 served 40 read-only health requests using normal connection pooling, including 20 sent by four concurrent clients.

The tracked text scan found no matches for private-key headers or common GitHub, AWS, OpenAI or Slack token patterns. The runtime checkout uses the source, model bundles and original archive already in Git. Its lock-matched dependency set passed `pip check`. The isolated database and local research caches stay outside the checkpoint.
