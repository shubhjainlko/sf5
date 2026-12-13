import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { fetchEventForecast, forecastCdmCsv, previewCdmCsv } from "../../api/client";
import { formatApiErrorMessage } from "../../api/errors";
import type { EventForecast } from "../../types/api";

const button = "rounded-lg border border-subtle bg-elevated px-3 py-2 font-semibold disabled:opacity-50";

function ForecastResults({ result }: { result: EventForecast }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <caption className="py-2 text-left text-secondary">
          Advisory forecasts of final recorded CDM risk for {result.event_id}
        </caption>
        <thead>
          <tr>
            <th scope="col">Cutoff</th><th scope="col">Eligible CDMs</th>
            <th scope="col">Risk and interval (log10)</th><th scope="col">High-risk probability</th>
            <th scope="col">Advisory</th>
          </tr>
        </thead>
        <tbody>
          {result.forecasts.map(({ horizon_hours, status, prediction, eligible_cdm_count }) => (
            <tr key={horizon_hours} className="border-t border-subtle">
              <th scope="row" className="py-2">T-{horizon_hours}h</th>
              <td>{eligible_cdm_count}</td>
              {prediction ? (
                <>
                  <td>{prediction.predicted_final_risk_log10.toFixed(2)} [{prediction.prediction_interval.lower_log10.toFixed(2)}, {prediction.prediction_interval.upper_log10.toFixed(2)}]</td>
                  <td>{(prediction.dangerous_event_probability * 100).toFixed(1)}%</td>
                  <td>{prediction.recommendation.replace("_", " ")}
                    {prediction.data_quality_warnings.length > 0 && (
                      <ul className="text-xs text-secondary">{prediction.data_quality_warnings.map((warning) => (
                        <li key={warning}>{warning.replaceAll("_", " ")}</li>
                      ))}</ul>
                    )}
                  </td>
                </>
              ) : (
                <td colSpan={3}>{status === "insufficient_history" ? "Insufficient eligible history" : "Model unavailable"}</td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function HistoricalForecast({ eventId }: { eventId: string }) {
  const forecast = useQuery({
    queryKey: ["historical-forecast", eventId],
    queryFn: () => fetchEventForecast(eventId),
    enabled: false,
    retry: false,
  });
  return (
    <section className="space-y-2 rounded-xl border border-subtle bg-surface p-4 text-sm">
      <button className={button} disabled={forecast.isFetching} onClick={() => void forecast.refetch()}>
        {forecast.isFetching ? "Loading forecasts…" : "Compare prediction horizons"}
      </button>
      {forecast.error && <p role="alert">{formatApiErrorMessage(forecast.error)}</p>}
      {forecast.data && <ForecastResults result={forecast.data} />}
    </section>
  );
}

export function CsvForecastPanel() {
  const [file, setFile] = useState<File | null>(null);
  const [eventId, setEventId] = useState("");
  const validation = useMutation({
    mutationFn: previewCdmCsv,
    onSuccess: (preview) => setEventId(preview.events[0]?.event_id ?? ""),
  });
  const forecast = useMutation({
    mutationFn: ({ upload, id }: { upload: File; id: string }) => forecastCdmCsv(upload, id),
  });
  const busy = validation.isPending || forecast.isPending;
  const preview = validation.data;

  return (
    <details className="space-y-3 rounded-xl border border-subtle bg-surface p-4 text-sm">
      <summary className="cursor-pointer font-semibold">CSV forecasting</summary>
      <p className="text-secondary">Upload a UTF-8 CDM CSV with event_id, time_to_tca in days, and risk as log10 probability.</p>
      <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => {
        event.preventDefault();
        if (!file || busy) return;
        forecast.reset();
        validation.mutate(file);
      }}>
        <label className="grid gap-1">CDM CSV file
          <input type="file" accept=".csv,text/csv" disabled={busy} onChange={(event) => {
            setFile(event.currentTarget.files?.[0] ?? null);
            setEventId("");
            validation.reset();
            forecast.reset();
          }} />
        </label>
        <button className={button} disabled={!file || busy}>{validation.isPending ? "Validating…" : "Validate CSV"}</button>
      </form>
      {preview && <p role="status">{preview.total_rows} rows, {preview.events.length} events</p>}
      {preview && preview.missing_optional_columns.length > 0 && (
        <p className="text-secondary">Missing optional columns: {preview.missing_optional_columns.join(", ")}</p>
      )}
      {preview?.row_errors.length ? (
        <ul role="alert" className="list-inside list-disc">{preview.row_errors.map((error, index) => (
          <li key={index}>Row {error.row}{error.field && `, ${error.field}`}: {error.message}</li>
        ))}</ul>
      ) : null}
      {preview?.valid && (
        <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => {
          event.preventDefault();
          if (file && eventId && !busy) forecast.mutate({ upload: file, id: eventId });
        }}>
          <label className="grid gap-1">CSV event
            <select className={button} value={eventId} disabled={busy} onChange={(event) => {
              setEventId(event.target.value);
              forecast.reset();
            }}>
              {preview.events.map((item) => <option key={item.event_id} value={item.event_id}>{item.event_id}</option>)}
            </select>
          </label>
          <button className={button} disabled={!eventId || busy}>{forecast.isPending ? "Forecasting…" : "Forecast selected event"}</button>
        </form>
      )}
      {(validation.error || forecast.error) && (
        <p role="alert">{formatApiErrorMessage(validation.error ?? forecast.error)}</p>
      )}
      {forecast.data && <ForecastResults result={forecast.data} />}
    </details>
  );
}
