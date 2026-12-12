# Architecture

```mermaid
flowchart LR
    ESA[ESA archive] --> Ingest[Schema, provenance and event audit]
    Ingest --> Firewall[Cutoff and observed-field allowlist]
    Ingest --> Labels[Final recorded CDM labels]
    Firewall --> Features[Temporal feature extraction]
    Labels --> Splits[Four frozen event partitions]
    Features --> Train[Train-only preprocessing and weighted learning]
    Splits --> Train
    Train --> Select[Validation model selection]
    Select --> Calibrate[Independent sigmoid and split conformal calibration]
    Calibrate --> Decide[Validation cost threshold]
    Decide --> Test[Frozen baseline and held-out benchmarks]
    Decide --> Artifact[Trusted local Joblib artifact]
    Artifact --> API[FastAPI prediction and blind replay]
    API --> Audit[SQLite decision audit]
    API --> Frontend[Mission Control]
```

Each event has one vector per available horizon. The cutoff uses CDM creation because the anonymized release supplies creation-to-TCA offsets. Risk statistics, trends, covariance inputs, freshness, cadence and missingness use the same cutoff-filtered sequence during training and serving. Full-event data establishes labels and evaluation subgroups. Final outcome records are accessed through the outcome endpoint.

Four class-weighted classifiers compete on validation average precision. XGBoost direct and residual regressors are compared on the sum of overall and high-risk validation log-MAE. Each horizon selects its own classifier and risk regressor. Sigmoid calibration uses independent scores and requires 20 positives and 20 negatives. Isotonic calibration would require more tail examples to estimate its steps reliably. Independent split conformal calibration uses the finite-sample rank of absolute log-risk residuals for a 90% marginal interval. Calibration and coverage describe the retrospective evaluation population.

The deployed decision minimizes validation cost at the default relative 20-to-1 miss-to-false-positive cost. A second comparison threshold targets baseline recall on validation. The frozen test metrics record the actual recall achieved at both choices. False positives are a proxy for unnecessary manoeuvre recommendations. Calibration, conformal coverage and the decision optimizer use the final-CDM threshold labels.

The API initializes one model catalog per process. Held-out predictions are cached and each served advisory is recorded with a new SQLite ID. Explanation contributions use the classifier's uncalibrated output and are labelled with the actual attribution method and scale. High uncertainty, distribution tails, sparse or stale messages and other documented checks create human-review flags.
