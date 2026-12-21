import React, { useState } from "react";
import { create } from "./api";

const display = (value: number | null | undefined) => value == null ? "—" : new Intl.NumberFormat().format(value);
interface DayTotal { date: string; meals: number; kcal: number; proteinG: number | null; carbsG: number | null; fatG: number | null; incomplete: number }
export interface Dashboard { day: DayTotal; history: DayTotal[]; calorieTarget: number | null; remainingKcal: number | null; expenditureKcal: number | null; expenditureSensitivityLowKcal?: number | null; expenditureSensitivityHighKcal?: number | null; balanceKcal: number | null; proteinTargetG: number | null; carbsTargetG: number | null; fatTargetG: number | null; latestWeightKg?:number|null; goalAdjustmentKcal?:number }
export function NutritionSummary({ result }: { result?: Dashboard | null }) {
  if (!result) return null;
  const { history } = result;
  return <>
    {result.expenditureKcal == null && <p className="muted">Complete your personal details and log your weight for estimated daily expenditure.</p>}
    {result.expenditureKcal != null && <p>Estimated expenditure {display(result.expenditureKcal)} kcal</p>}
    {result.expenditureSensitivityLowKcal != null && result.expenditureSensitivityHighKcal != null &&
      <p>Illustrative 10% sensitivity range: {display(result.expenditureSensitivityLowKcal)}–{display(result.expenditureSensitivityHighKcal)} kcal. Actual expenditure varies with activity and individual physiology.</p>}
    {result.balanceKcal != null && <p>Logged intake minus estimated expenditure {display(result.balanceKcal)} kcal</p>}
    {history.length > 0 && <details className="entry">
      <summary>Nutrition history · 7 days</summary>
      <table className="weight-history">
        <thead><tr><th scope="col">Date</th><th scope="col">Meals</th><th scope="col">Logged kcal</th></tr></thead>
        <tbody>{history.map((point) => <tr key={point.date}>
          <td>{point.date}</td><td>{point.meals}</td><td>{display(point.kcal)}</td>
        </tr>)}</tbody>
      </table>
    </details>}
  </>;
}

export function NutritionAssistant({ date, disabled, mode="nutrition", onSessionExpired }: { date: string; disabled: boolean; mode?:"nutrition"|"fitness"; onSessionExpired: (message: string) => void }) {
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function ask(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data=new FormData(event.currentTarget);
    const topic=mode==="fitness"?"FITNESS":"NUTRITION";
    const question=String(data.get("question")??"").trim();
    setBusy(true);
    setError("");
    setAnswer("");
    try {
      const result = await create<{answer: string}>("/api/v1/assistant", { date, topic, question });
      setAnswer(result.answer);
    } catch (failure) {
      if (failure instanceof Error && 'status' in failure && failure.status === 401) onSessionExpired(failure.message);
      else if (failure instanceof Error && 'status' in failure && failure.status === 503) setError("The assistant is unavailable. Your logs are still available.");
      else setError(failure instanceof Error ? failure.message : 'Assistant unavailable.');
    } finally {
      setBusy(false);
    }
  }

  return <details className="entry">
    <summary>{mode==="fitness"?"Ask about your fitness":"Ask about your nutrition"}</summary>
    <form className="entry" onSubmit={ask}>
      <p className="muted">Ask about your own logs, progress or healthy habits for your goal.</p>
      <label>Your question<textarea name="question" required maxLength={500} rows={3} placeholder={mode==="fitness"?"How can I build a consistent workout routine?":"What can I improve in my meals?"}/></label>
      <button className="secondary" disabled={busy || disabled || !date}>{busy ? "Preparing summary…" : "Ask assistant"}</button>
    </form>
    {answer && <p role="status">{answer}</p>}
    {error && <p role="alert">{error}</p>}
  </details>;
}
