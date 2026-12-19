import React, { useState } from "react";
import { request } from "./api";

interface HistoryResult {
  start: string; end: string; loggedDays: number; days: number; averageLoggedKcal: number | null;
  workoutMinutes: number; intake: { date: string; kcal: number }[]; weights: { date: string; kg: number }[];
}
export function History({ selectedDate, disabled, onSessionExpired }: {
  selectedDate: string; disabled: boolean; onSessionExpired: (message: string) => void;
}) {
  const [start, setStart] = useState(selectedDate);
  const [end, setEnd] = useState(selectedDate);
  const [result, setResult] = useState<HistoryResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function load(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      setResult(await request<HistoryResult>("/api/v1/analytics?" + new URLSearchParams({ start, end })));
    } catch (failure) {
      if (failure instanceof Error && 'status' in failure && failure.status === 401) onSessionExpired(failure.message);
      else setError(failure instanceof Error ? failure.message : 'History unavailable.');
      setResult(null);
    } finally {
      setBusy(false);
    }
  }

  return <details className="card profile-card">
    <summary>Nutrition and fitness history</summary>
    <form className="entry" onSubmit={load}>
      <label>From<input type="date" value={start} required onChange={event => setStart(event.target.value)} /></label>
      <label>Through<input type="date" value={end} min={start} required onChange={event => setEnd(event.target.value)} /></label>
      <button disabled={busy || disabled}>View history</button>
    </form>
    {error && <p role="alert">{error}</p>}
    {result && <>
      <p>{result.start} to {result.end} · {result.loggedDays} of {result.days} days have meal entries.</p>
      <p>Average intake on logged days: {result.averageLoggedKcal ?? "—"} kcal · Workouts: {result.workoutMinutes} min</p>
      <table className="weight-history">
        <thead><tr><th>Date</th><th>Logged kcal</th><th>Weight (kg)</th></tr></thead>
        <tbody>{[...new Set([...result.intake.map(day => day.date), ...result.weights.map(day => day.date)])].sort().map(date =>
          <tr key={date}><td>{date}</td><td>{result.intake.find(day => day.date === date)?.kcal ?? "—"}</td>
            <td>{result.weights.find(day => day.date === date)?.kg ?? "—"}</td></tr>)}</tbody>
      </table>
    </>}
  </details>;
}
