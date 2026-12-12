# OrbitGuard AI

**Predict Early. Decide Wisely. Protect Space.**

SW-5 Satellite Collision Risk Predictor. At least 48 hours before closest approach, forecast the risk reported in the final available ESA conjunction data message. Use only CDMs that existed at the cutoff according to their recorded creation-to-TCA offset. Return the risk estimate, dangerous-event probability, uncertainty interval and an advisory action with a decision audit record.

Use an event-disjoint benchmark, a latest-eligible-CDM baseline, class-imbalance-aware training and separately fitted calibration. Report dangerous events missed and false positive manoeuvre recommendations. Make held-out replay predictions and their risk histories available before the recorded final outcome is requested.

The local CPU backend runs FastAPI, Joblib and SQLite. Training and benchmarking run offline against preserved ESA data. Frontend development stays with the Mission Control team.
