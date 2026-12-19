import React, { useState } from "react";
import { request } from "./api";

export function History({ selectedDate, disabled, onSessionExpired }) {
  const [start, setStart] = useState(selectedDate);
  const [end, setEnd] = useState(selectedDate);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function load(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      setResult(await request("/api/v1/analytics?" + new URLSearchParams({ start, end })));
    } catch (failure) {
      if (failure.status === 401) onSessionExpired(failure.message);
      else setError(failure.message);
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
