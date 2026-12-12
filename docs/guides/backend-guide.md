# OrbitGuard AI — Backend Development Guide & Technical Specification

**Project:** Satellite Collision Risk Predictor  
**Team:** Neural Knights  
**Problem Statement:** SW-5  
**Core Purpose:** Predict final satellite collision risk at the Time of Closest Approach (TCA) using exclusively Conjunction Data Messages (CDMs) received at least 48 hours prior to TCA, generating auditable operator recommendations (MANOEUVRE vs. NO_MANOEUVRE) with calibrated confidence levels.  
**Operational Scope:** OrbitGuard AI functions strictly as a decision-support prototype. The system never issues direct or autonomous commands to spacecraft; a human flight dynamics operator must review, approve, or override every recommendation.

---

## 1. System Architecture & Technical Stack

OrbitGuard AI transforms raw, multi-timestamp CDM message histories into event-level collision risk predictions and decision-support recommendations. The backend is designed for deterministic execution on CPU infrastructure without requiring external GPU acceleration or cloud API dependencies.

### Technical Stack Specifications

* **Runtime Language:** Python 3.10+
* **API Framework:** FastAPI (Asynchronous REST API with Pydantic schema validation)
* **Data Processing Pipeline:** Pandas, NumPy
* **Machine Learning Libraries:** scikit-learn, LightGBM, XGBoost
* **Explainability Framework:** SHAP (SHapley Additive exPlanations)
* **Probability Calibration:** scikit-learn (`IsotonicRegression` / `CalibratedClassifierCV` Platt Scaling)
* **Model Serialization:** Joblib
* **Database Engine:** SQLite (ACID-compliant local persistence)
* **Testing Framework:** Pytest

---

## 2. Directory & Module Architecture

The backend codebase follows a modular design pattern separating API routing, core configuration, data pipelines, machine learning modules, database persistence, and training scripts.

```text
backend/
├── app/
│   ├── main.py
│   ├── api/
│   │   ├── routes_predict.py
│   │   ├── routes_events.py
│   │   ├── routes_replay.py
│   │   ├── routes_evaluate.py
│   │   └── routes_audit.py
│   ├── core/
│   │   ├── config.py
│   │   └── constants.py
│   ├── schemas/
│   │   ├── prediction.py
│   │   ├── event.py
│   │   └── evaluation.py
│   ├── services/
│   │   ├── ingestion.py
│   │   ├── validation.py
│   │   ├── event_grouping.py
│   │   ├── cutoff.py
│   │   ├── feature_engineering.py
│   │   ├── inference.py
│   │   ├── calibration.py
│   │   ├── stability.py
│   │   ├── decision_policy.py
│   │   ├── explainability.py
│   │   └── evaluation.py
│   ├── db/
│   │   ├── database.py
│   │   └── repository.py
│   └── models/
│       ├── risk_regressor.joblib
│       ├── high_risk_classifier.joblib
│       ├── probability_calibrator.joblib
│       └── model_metadata.json
├── data/
│   ├── raw/
│   └── processed/
├── scripts/
│   ├── train.py
│   ├── evaluate.py
│   └── prepare_dataset.py
├── tests/
│   ├── test_cutoff.py
│   ├── test_features.py
│   ├── test_api.py
│   └── test_decision_policy.py
├── requirements.txt
└── README.md
```

---

## 3. Data Ingestion, Validation & Temporal Cutoff Pipeline

### 3.1 Ingestion, Validation & Event Grouping
The ingestion pipeline (`ingestion.py`, `validation.py`, `event_grouping.py`) accepts bulk ESA Kelvins CDM datasets or ad-hoc user-uploaded CSV files.

1. **Schema Validation:** Checks incoming payloads for required columns, data types, and timestamps. Returns explicit HTTP 422 error details for malformed rows.
2. **Event Grouping:** Conjunction Data Messages (CDMs) corresponding to the same physical encounter are grouped by `event_id` and sorted chronologically by `message_time`.
3. **Traceability:** Source metadata, upload timestamps, and raw payload hashes are preserved for auditability.

> **Operational Mandate:** Column names and timestamp conventions must be verified against the actual ESA dataset release. Mandatory columns include event identifier, message timestamp, time of closest approach (TCA), predicted risk ($\log_{10} Pc$), miss distance, relative velocity, and covariance matrices.

### 3.2 T−48-Hour Data Cutoff Engine
To simulate real-world operational decision lead times and prevent temporal data leakage, the cutoff module (`cutoff.py`) filters message histories prior to feature calculation.

```python
import pandas as pd

def apply_t48_cutoff(messages: pd.DataFrame) -> pd.DataFrame:
    """
    Retains only CDMs received at least 48 hours before the event TCA.
    """
    eligible_messages = messages[
        messages["message_time"] <= (messages["tca"] - pd.Timedelta(hours=48))
    ]
    return eligible_messages
```

#### Temporal Leakage Guardrails
* Feature engineering must execute strictly on eligible messages passing the $T-48\text{h}$ boundary.
* CDMs received within the 48-hour window before TCA are excluded from model inference inputs.
* The final CDM risk value is retained exclusively as the ground-truth target label ($y$) during model training and evaluation.
* Automated unit tests (`test_cutoff.py`) enforce zero temporal leakage across training, replay, and live prediction pipelines.

---

## 4. Event-History Feature Engineering

The feature engineering module (`feature_engineering.py`) transforms a sequence of eligible CDMs into a single fixed-length feature vector per conjunction event.

### Derived Feature Taxonomy

| Feature Name | Type | Description |
| :--- | :--- | :--- |
| `last_risk` | Float | Risk value ($\log_{10} Pc$) in the latest eligible CDM |
| `max_risk` | Float | Maximum risk value recorded across eligible CDM history |
| `min_risk` | Float | Minimum risk value recorded across eligible CDM history |
| `risk_slope` | Float | Linear trend and rate of risk change over eligible message sequence |
| `risk_volatility` | Float | Standard deviation or variation in risk across eligible CDMs |
| `cdm_count` | Integer | Total number of eligible CDMs received prior to cutoff |
| `miss_distance` | Float | Predicted closest-approach distance from latest eligible CDM |
| `relative_speed` | Float | Relative velocity between target and chaser objects |
| `covariance` | Matrix/Float | Position uncertainty indicators from latest eligible CDM |
| `tracking_quality` | Float/Int | Available tracking quality, observation count, or arc metrics |

#### Execution Rules
* Message histories must be sorted chronologically by `message_time` before calculating trend metrics.
* Missing values must be handled consistently (e.g., sentinel imputation or model-native NaN handling). Missing feature flags are logged.
* Feature ordering must remain strictly identical between model training (`train.py`) and online inference (`inference.py`).

---

## 5. Machine Learning Modeling & Calibration Framework

OrbitGuard AI employs a dual-model architecture to forecast continuous risk and high-risk threshold breaching.

### 5.1 Model Architectures

#### Model 1: Final-Risk Regressor (LightGBM)
* **Algorithm:** LightGBM Regressor (`LGBMRegressor`)
* **Target ($y_1$):** Final $\log_{10}$ collision risk value reported in the final CDM.
* **Loss Function:** Root Mean Squared Error (RMSE) / Mean Absolute Error (MAE).
* **Output:** Continuous predicted final collision risk ($\hat{y}_{\text{risk}}$).

#### Model 2: High-Risk Classifier (XGBoost)
* **Algorithm:** XGBoost Classifier (`XGBClassifier`)
* **Target ($y_2$):** Binary indicator ($1$ if final $\log_{10} Pc \ge \text{threshold}$, else $0$).
* **Class Imbalance Mitigation:** Standard conjunction datasets suffer from extreme class imbalance (dangerous events are rare). Training utilizes positive scale weighting (`scale_pos_weight`), synthetic oversampling, or cost-sensitive loss tuning.
* **Output:** Uncalibrated high-risk probability score ($p_{\text{raw}}$).

#### Comparison Baselines
Models must be evaluated against three benchmark baselines:
1. **Latest-CDM Persistence Baseline:** Predicts the latest eligible CDM risk value directly as the final risk.
2. **Logistic Regression Baseline:** Standard baseline for binary high-risk classification.
3. **Random Forest Baseline:** Multi-tree ensemble benchmark.

### 5.2 Probability Calibration & Prediction Intervals
Raw output scores from tree classifiers do not represent true probabilities. The calibration module (`calibration.py`) maps raw model outputs to well-calibrated probabilities.

* **Calibration Methods:** Isotonic Regression or Platt Scaling (`CalibratedClassifierCV`) fitted on an independent validation split.
* **Calibrated Output ($p$):** True probability of breaching the high-risk threshold.
* **Prediction Interval Estimation:** Empirical residuals from validation regression models generate a non-parametric $(1 - \alpha)$ prediction interval $[\hat{y}_{\text{lower}}, \hat{y}_{\text{upper}}]$.
* **Confidence Rating:**
  * **HIGH:** Narrow prediction interval and high probability calibration alignment.
  * **MEDIUM:** Moderate prediction variance.
  * **LOW:** Wide prediction interval or poor model stability.

---

## 6. Decision Policy Engine & Decision Stability Lab

### 6.1 Cost-Sensitive Decision Policy
The decision policy module (`decision_policy.py`) translates calibrated high-risk probabilities into actionable operational recommendations.

Let:
* $R = \frac{\text{Cost of Missed Dangerous Event}}{\text{Cost of Unnecessary Manoeuvre}}$
* $p = \text{Calibrated probability of high-risk event}$

The theoretical cost-optimal decision boundary is defined as:

$$p_{\text{threshold}} = \frac{1}{1 + R}$$

$$\text{Recommendation} = \begin{cases} \text{MANOEUVRE}, & \text{if } p \ge \frac{1}{1 + R} \\ \text{NO\_MANOEUVRE}, & \text{if } p < \frac{1}{1 + R} \end{cases}$$

> **Operator Control:** Flight dynamics operators can adjust $R$ (default $R=10 \implies p_{\text{threshold}} = 0.0909$). The selected ratio and calculated threshold are logged in every prediction payload.

### 6.2 Decision Stability Lab
The stability engine (`stability.py`) stress-tests model predictions against input perturbations and policy variations.

#### Stress Scenarios
1. **Drop Latest CDM:** Re-evaluate features and decision after excluding the most recent eligible CDM.
2. **Drop Latest 2 CDMs:** Re-evaluate features and decision after excluding the 2 most recent eligible CDMs.
3. **Shift Threshold:** Test recommendation stability under a $\pm 15\%$ shift in decision threshold.
4. **Alternative Model Agreement:** Compare XGBoost decision against the LightGBM regressor threshold projection.

#### Stability Score Metric

$$\text{Stability Score} = \frac{\text{Count of stress scenarios preserving original action}}{\text{Total number of stress scenarios}}$$

If $\text{Stability Score} < \text{Threshold}_{\text{stability}}$ (tuned on validation data), the system automatically flags `review_required = true`.

---

## 7. Model Explainability & SHAP Engine

The explainability module (`explainability.py`) uses SHAP (SHapley Additive exPlanations) to extract feature attribution vectors for every inference call.

* **Driver Extraction:** Identifies top positive and negative feature contributions driving the risk score.
* **Human-Readable Explanations:** Maps numerical SHAP values to concise operational descriptions (e.g., *"Risk trend rising across last 3 CDMs"*, *"Miss distance below orbital radius uncertainty"*, *"Sparse CDM history (count < 3)"*).
* **Strict Grounding:** Explanations must be computed dynamically from model tree structures. Hardcoded or generic driver lists are strictly prohibited.

---

## 8. REST API Endpoint Specification

The FastAPI application (`app/main.py`) exposes six primary API endpoints.

### Summary of Endpoints

| HTTP Method | Path | Description |
| :--- | :--- | :--- |
| `POST` | `/predict` | Ingests event history, executes cutoff, features, inference, stability, and SHAP. |
| `GET` | `/events` | Lists conjunction events with filtering and pagination. |
| `GET` | `/events/{event_id}` | Retrieves detailed event profile, eligible CDMs, features, and model outputs. |
| `POST` | `/replay/{event_id}` | Replays event history frozen at $T-48\text{h}$, revealing final CDM only for post-scoring. |
| `POST` | `/evaluate` | Returns offline model evaluation metrics across held-out datasets. |
| `GET` | `/audit` | Queries operational audit logs of model predictions and operator overrides. |
| `POST` | `/audit/{event_id}/decision` | Records operator approval or manual decision override. |

### Endpoint Specifications & JSON Schemas

#### 1. `POST /predict`
* **Request Payload:**
```json
{
  "event_id": "EVENT_8904",
  "cost_ratio": 10.0,
  "messages": [
    {
      "message_id": "CDM_001",
      "message_time": "2026-12-09T10:00:00Z",
      "tca": "2026-12-12T10:00:00Z",
      "miss_distance": 850.5,
      "relative_speed": 14.2,
      "risk": -6.1
    },
    {
      "message_id": "CDM_002",
      "message_time": "2026-12-10T08:00:00Z",
      "tca": "2026-12-12T10:00:00Z",
      "miss_distance": 420.0,
      "relative_speed": 14.2,
      "risk": -4.8
    }
  ]
}
```

* **Response Payload (HTTP 200 OK):**
```json
{
  "event_id": "EVENT_8904",
  "predicted_final_log10_risk": -4.25,
  "high_risk_probability": 0.884,
  "prediction_interval": {
    "lower": -4.65,
    "upper": -3.85
  },
  "recommendation": "MANOEUVRE",
  "confidence": "HIGH",
  "stability_score": 1.0,
  "review_required": false,
  "risk_drivers": [
    "Risk trend rising significantly",
    "Miss distance decreased by 50%"
  ],
  "model_version": "v1.2.0"
}
```

#### 2. `POST /audit/{event_id}/decision`
* **Request Payload:**
```json
{
  "operator_action": "OVERRIDE",
  "selected_action": "NO_MANOEUVRE",
  "reason": "Secondary observation confirmed target object trajectory cleared."
}
```

* **Response Payload (HTTP 200 OK):**
```json
{
  "status": "SUCCESS",
  "audit_id": "AUDIT_9901",
  "recorded_at": "2026-12-11T22:30:00Z"
}
```

### Standard HTTP Error Conventions

| HTTP Status | Error Type | Cause / Trigger |
| :--- | :--- | :--- |
| **400 Bad Request** | `INVALID_INPUT` | Missing mandatory payload fields or invalid timestamps. |
| **404 Not Found** | `EVENT_NOT_FOUND` | Specified `event_id` does not exist in local SQLite storage. |
| **422 Unprocessable** | `SCHEMA_VALIDATION_ERROR` | Schema mismatch or invalid data types. |
| **500 Internal Error** | `SERVER_ERROR` | Model file missing or unexpected runtime exception. |

---

## 9. SQLite Database Schema & Persistence Architecture

Data persistence (`db/database.py`, `repository.py`) uses an SQLite relational database structure consisting of four core tables.

### Relational Schema Design

```sql
-- 1. Events Table
CREATE TABLE events (
    event_id TEXT PRIMARY KEY,
    tca TIMESTAMP NOT NULL,
    source TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 2. CDM Messages Table
CREATE TABLE cdm_messages (
    message_id TEXT PRIMARY KEY,
    event_id TEXT NOT NULL,
    message_time TIMESTAMP NOT NULL,
    payload_json TEXT NOT NULL,
    eligible_at_cutoff BOOLEAN NOT NULL,
    FOREIGN KEY(event_id) REFERENCES events(event_id)
);

-- 3. Predictions Table
CREATE TABLE predictions (
    prediction_id TEXT PRIMARY KEY,
    event_id TEXT NOT NULL,
    predicted_log_risk REAL NOT NULL,
    high_risk_probability REAL NOT NULL,
    recommendation TEXT NOT NULL,
    confidence TEXT NOT NULL,
    stability_score REAL NOT NULL,
    review_required BOOLEAN NOT NULL,
    model_version TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(event_id) REFERENCES events(event_id)
);

-- 4. Audit Logs Table
CREATE TABLE audit_logs (
    audit_id TEXT PRIMARY KEY,
    event_id TEXT NOT NULL,
    recommendation TEXT NOT NULL,
    operator_action TEXT NOT NULL, -- 'APPROVE' or 'OVERRIDE'
    selected_action TEXT NOT NULL, -- 'MANOEUVRE' or 'NO_MANOEUVRE'
    reason TEXT,
    model_version TEXT NOT NULL,
    data_hash TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(event_id) REFERENCES events(event_id)
);
```

---

## 10. Model Evaluation Framework & Validation Protocol

Evaluation (`evaluation.py`, `scripts/evaluate.py`) requires event-disjoint validation to eliminate data leakage across identical satellite conjunction encounters.

### Data Splitting Strategy
* **Event-Disjoint Splitting:** All CDMs associated with a specific `event_id` must reside exclusively within either the training set, validation set, or test set.
* **Chronological Splitting:** Where calendar dates exist, splitting must occur chronologically by TCA to test forward-in-time generalization.

### Standardized Evaluation Metrics

| Metric | Target / Purpose |
| :--- | :--- |
| **Recall (Dangerous Events)** | Maximize detection of true high-risk conjunctions (minimize false negatives). |
| **Missed Dangerous Events** | Absolute count of dangerous events misclassified as `NO_MANOEUVRE`. |
| **Unnecessary Manoeuvres** | Absolute count of safe events misclassified as `MANOEUVRE`. |
| **PR-AUC** | Area under Precision-Recall curve (robust metric for imbalanced data). |
| **$F_2$ Score** | Weights Recall twice as heavily as Precision ($F_2 = 5 \cdot \frac{\text{Precision} \cdot \text{Recall}}{4 \cdot \text{Precision} + \text{Recall}}$). |
| **Brier Score** | Evaluates calibration quality of predicted probabilities ($BS = \frac{1}{N} \sum (p_i - y_i)^2$). |
| **RMSE ($\log_{10} Pc$)** | Root Mean Squared Error for final risk regression model. |
| **Stability Error Rate** | Failure/error rate comparison between stability-flagged vs. unflagged events. |

---

## 11. Implementation Phasing & Test Matrix

### Development Phases

```text
Phase 1: Foundation
├── Download ESA Dataset
├── Schema & Ingestion
└── T-48h Cutoff Engine

Phase 2: Modeling
├── Baseline Models
├── LightGBM & XGBoost
└── Calibration Pipeline

Phase 3: Intelligence
├── Cost Policy Engine
├── Decision Stability Lab
└── SHAP Explainability

Phase 4: API & Audit
├── FastAPI Endpoints
├── SQLite Repository
└── Audit Logging

Phase 5: Verification
├── Cutoff Unit Testing
├── Held-out Evaluation
└── End-to-End Replay Demo
```

### Comprehensive Unit & Integration Test Matrix

| Test Scenario | Module | Expected Behavior |
| :--- | :--- | :--- |
| **Eligible CDM ($T \le \text{TCA}-48\text{h}$)** | `cutoff.py` | Message included in feature computation vector. |
| **Ineligible CDM ($T > \text{TCA}-48\text{h}$)** | `cutoff.py` | Message strictly excluded from feature inputs. |
| **Missing Optional Feature** | `feature_engineering.py` | Imputed cleanly using documented default strategy. |
| **Missing Mandatory Event ID** | `validation.py` | Ingestion rejects payload with HTTP 422 error. |
| **Zero Eligible CDMs** | `inference.py` | System returns `INSUFFICIENT_DATA` error status. |
| **Non-Existent Event Lookup** | `routes_events.py` | API returns HTTP 404 Not Found. |
| **Unstable Recommendation** | `stability.py` | System automatically sets `review_required = true`. |
| **Operator Override Submission** | `routes_audit.py` | Recorded in `audit_logs` table with SHA-256 data hash. |
| **Event Replay Execution** | `routes_replay.py` | Freezes input at $T-48\text{h}$; reveals final CDM only after scoring. |

---

## 12. Operational Guardrails, Limitations & External Datasets

### Essential Operational Limitations

> 1. **Proxy Label Distinction:** Final CDM collision risk ($\log_{10} Pc$) serves as a surrogate label, not physical proof of a spacecraft collision.
> 2. **Operational Frequency Bias:** The class distribution in challenge datasets may not reflect operational satellite fleet background rates.
> 3. **Decision Support Only:** Models provide probabilistic risk estimates; they do not replace high-fidelity orbit determination or hydrodynamic breakup tools.
> 4. **No Autonomous Commands:** OrbitGuard AI is strictly passive. Autonomous thruster firing or maneuver execution is prohibited.

### Reference Resources & Dataset Links

* **ESA Kelvins Collision Avoidance Challenge:** [https://kelvins.esa.int/collision-avoidance-challenge/](https://kelvins.esa.int/collision-avoidance-challenge/)
* **ESA Dataset Description & Schema:** [https://kelvins.esa.int/collision-avoidance-challenge/data/](https://kelvins.esa.int/collision-avoidance-challenge/data/)
* **ESA Anonymised CDM Dataset (Zenodo Repository):** [https://zenodo.org/records/4463683](https://zenodo.org/records/4463683)
* **ESA Space Debris Office Overview:** [https://www.esa.int/Our_Activities/Space_Safety/Space_Debris/Space_debris_by_the_numbers](https://www.esa.int/Our_Activities/Space_Safety/Space_Debris/Space_debris_by_the_numbers)
* **NASA Conjunction Assessment Risk Analysis (CARA):** [https://www.nasa.gov/cara/](https://www.nasa.gov/cara/)
