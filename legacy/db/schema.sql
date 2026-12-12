-- Kepler-Adapted PostgreSQL Schema for OrbitGuard AI
-- Stores historical Conjunction Data Messages (CDMs), event summaries, and T-48h predictions.

CREATE TABLE IF NOT EXISTS conjunction_events (
    event_id VARCHAR(64) PRIMARY KEY,
    dataset_source VARCHAR(128) NOT NULL,
    total_cdms INTEGER NOT NULL,
    pre_cutoff_cdms INTEGER NOT NULL,
    final_risk DOUBLE PRECISION,
    target_high_risk INTEGER,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS cdm_observations (
    id BIGSERIAL PRIMARY KEY,
    event_id VARCHAR(64) NOT NULL REFERENCES conjunction_events(event_id) ON DELETE CASCADE,
    time_to_tca DOUBLE PRECISION NOT NULL,
    risk DOUBLE PRECISION NOT NULL,
    miss_distance DOUBLE PRECISION NOT NULL,
    relative_speed DOUBLE PRECISION NOT NULL,
    c_sigma_r DOUBLE PRECISION NOT NULL DEFAULT 25.0,
    c_sigma_t DOUBLE PRECISION NOT NULL DEFAULT 300.0,
    c_sigma_n DOUBLE PRECISION NOT NULL DEFAULT 45.0,
    t_sigma_r DOUBLE PRECISION NOT NULL DEFAULT 25.0,
    t_sigma_t DOUBLE PRECISION NOT NULL DEFAULT 300.0,
    t_sigma_n DOUBLE PRECISION NOT NULL DEFAULT 45.0,
    max_risk_estimate DOUBLE PRECISION NOT NULL DEFAULT -12.0,
    mahalanobis_distance DOUBLE PRECISION NOT NULL DEFAULT 5.0
);

CREATE INDEX IF NOT EXISTS ix_cdm_event_tca
    ON cdm_observations (event_id, time_to_tca DESC);

CREATE TABLE IF NOT EXISTS event_predictions (
    event_id VARCHAR(64) PRIMARY KEY REFERENCES conjunction_events(event_id) ON DELETE CASCADE,
    manoeuvre_probability DOUBLE PRECISION NOT NULL,
    predicted_final_log10_risk DOUBLE PRECISION NOT NULL,
    decision VARCHAR(16) NOT NULL,
    risk_tier VARCHAR(16) NOT NULL,
    stability_status VARCHAR(16) NOT NULL DEFAULT 'FIRM',
    stability_score DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    threshold_used DOUBLE PRECISION NOT NULL,
    evaluated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
    id BIGSERIAL PRIMARY KEY,
    event_id VARCHAR(64) NOT NULL REFERENCES conjunction_events(event_id) ON DELETE CASCADE,
    action VARCHAR(16) NOT NULL,
    recommended_decision VARCHAR(16) NOT NULL,
    final_decision VARCHAR(16) NOT NULL,
    manoeuvre_probability DOUBLE PRECISION NOT NULL,
    predicted_final_log10_risk DOUBLE PRECISION NOT NULL,
    decision_threshold DOUBLE PRECISION NOT NULL,
    cost_ratio DOUBLE PRECISION NOT NULL,
    model_version VARCHAR(64) NOT NULL,
    data_hash VARCHAR(64) NOT NULL,
    operator_note VARCHAR(512) NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_audit_created_at
    ON audit_logs (created_at DESC);
