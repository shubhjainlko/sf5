"""Validate bounded CSV uploads without storing them."""

import csv
from collections import Counter
from dataclasses import dataclass
from hashlib import sha256
from io import StringIO

import pandas as pd
from pydantic import TypeAdapter, ValidationError

from app.errors import ServiceError
from app.schemas import CDMInput, CSVEventPreview, CSVPreview, CSVRowError, EventId, HorizonEligibility
from ml.features import HORIZONS, OBSERVATION_COLUMNS, RISK, TIME, eligible_rows

REQUIRED_COLUMNS = ("event_id", TIME, RISK)
OPTIONAL_COLUMNS = tuple(column for column in OBSERVATION_COLUMNS if column not in REQUIRED_COLUMNS)
EVENT_ID = TypeAdapter(EventId)
CSV_CONTENT_TYPES = frozenset({"text/csv", "application/csv", "application/octet-stream", "application/vnd.ms-excel"})
CSV_PREVIEW_ROUTE = "/ingest/preview"
CSV_FORECAST_ROUTE = "/forecast/csv"
DEFAULT_CSV_MAX_BYTES = 512 * 1024
DEFAULT_CSV_MAX_ROWS = 1000


@dataclass
class CSVUpload:
    preview: CSVPreview
    histories: dict[str, pd.DataFrame]


def horizon_eligibility(rows: pd.DataFrame, horizon: int) -> HorizonEligibility:
    eligible = rows.loc[rows[TIME].ge(horizon / 24)]
    risks = eligible[RISK]
    usable = int((risks.notna() & risks.le(0)).sum())
    return HorizonEligibility(horizon_hours=horizon,
                              status="ready" if usable else "insufficient_history",
                              eligible_cdm_count=len(eligible), usable_risk_count=usable)


def parse_csv(data: bytes, max_rows: int = DEFAULT_CSV_MAX_ROWS) -> CSVUpload:
    try:
        decoded = data.decode("utf-8-sig")
    except UnicodeDecodeError as error:
        raise ServiceError(422, "INVALID_CSV", "Upload a UTF-8 encoded CSV file.") from error
    if "\0" in decoded:
        raise ServiceError(422, "INVALID_CSV", "CSV files cannot contain NUL characters.")
    reader = csv.reader(StringIO(decoded, newline=""), strict=True)
    histories = {}
    errors = []
    total_rows = invalid_rows = 0
    try:
        columns = [column.strip() for column in next(reader, [])]
        if len(columns) > len(OPTIONAL_COLUMNS) + len(REQUIRED_COLUMNS):
            raise ServiceError(422, "INVALID_CSV", "CSV contains more columns than the declared CDM schema allows.")
        missing = [column for column in REQUIRED_COLUMNS if column not in columns]
        unknown = sorted(set(columns).difference(REQUIRED_COLUMNS, OPTIONAL_COLUMNS))
        duplicates = [column for column, count in Counter(columns).items() if count > 1]
        fields = [{"location": ["header", column], "message": message}
                  for names, message in ((missing, "Required column is missing."),
                                         (unknown, "Unknown column."), (duplicates, "Duplicate column."))
                  for column in names]
        if fields:
            raise ServiceError(422, "INVALID_CSV", "CSV column validation failed.", fields)
        row_number = reader.line_num + 1
        for record_number, row in enumerate(reader, 1):
            if record_number > max_rows:
                raise ServiceError(413, "CSV_LIMIT_EXCEEDED", f"CSV files may contain up to {max_rows} rows.")
            if row:
                total_rows += 1
                problems = append_row(columns, row, row_number, histories)
                errors.extend(problems)
                invalid_rows += bool(problems)
            row_number = reader.line_num + 1
    except csv.Error as error:
        raise ServiceError(422, "INVALID_CSV", "Malformed CSV quoting or field size.",
                           [{"location": ["row", reader.line_num], "message": "CSV parsing failed."}]) from error
    if not total_rows:
        raise ServiceError(422, "INVALID_CSV", "The CSV needs at least one observation row.")

    frames = {event: pd.DataFrame(rows, columns=OBSERVATION_COLUMNS) for event, rows in histories.items()}
    previews = []
    for event, rows in frames.items():
        distinct = rows.drop_duplicates()
        eligible = eligible_rows(rows, min(HORIZONS))
        previews.append(CSVEventPreview(
            event_id=event, rows=len(rows), exact_duplicate_rows=len(rows) - len(distinct),
            additional_rows_at_tied_times=int(distinct.duplicated(TIME).sum()),
            missing_values={column: int(rows[column].isna().sum()) for column in OBSERVATION_COLUMNS},
            horizons=[horizon_eligibility(eligible, h) for h in HORIZONS],
        ))
    return CSVUpload(CSVPreview(
        valid=not invalid_rows, raw_file_sha256=sha256(data).hexdigest(), columns=columns,
        missing_optional_columns=[column for column in OPTIONAL_COLUMNS if column not in columns],
        total_rows=total_rows, invalid_rows=invalid_rows, row_errors=errors, events=previews,
    ), frames)


def append_row(columns: list[str], row: list[str], row_number: int, histories: dict) -> list[CSVRowError]:
    if len(row) != len(columns):
        return [CSVRowError(row=row_number, message="Row length does not match the header.")]
    values = dict(zip(columns, (cell.strip() or None for cell in row)))
    errors = []
    try:
        event = EVENT_ID.validate_python(values.pop("event_id"))
    except ValidationError as error:
        errors.extend(CSVRowError(row=row_number, field="event_id", message=item["msg"]) for item in error.errors())
    try:
        observation = CDMInput.model_validate(values)
    except ValidationError as error:
        errors.extend(CSVRowError(row=row_number, field=str(item["loc"][0]), message=item["msg"])
                      for item in error.errors())
    if not errors:
        histories.setdefault(event, []).append(observation.model_dump())
    return errors
