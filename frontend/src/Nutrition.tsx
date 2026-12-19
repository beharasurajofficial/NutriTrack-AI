import React, { useState } from "react";
import { create } from "./api";

const display = (value: number | null | undefined) => value == null ? "—" : new Intl.NumberFormat().format(value);
const optionalNumber = (data: FormData, field: string) => data.get(field) ? Number(data.get(field)) : null;

export interface Goals { componentMode?: boolean; equation?: string | null; maintenanceKcal?: number | null;
  heightCm?: number | null; age?: number | null; activityFactor?: number | null; proteinTargetG?: number | null; fatTargetG?: number | null }
export function NutritionSettings({ goals, busy, onSave }: { goals: Goals; busy: boolean; onSave: (values: Record<string, unknown>) => void }) {
  const [mode, setMode] = useState(goals.componentMode ? "component" : goals.equation ? "estimate" : goals.maintenanceKcal ? "manual" : "none");

  function settings(data: FormData) {
    return {
      maintenanceKcal: mode === "manual" ? optionalNumber(data, "maintenanceKcal") : null,
      heightCm: ["estimate", "component"].includes(mode) ? optionalNumber(data, "heightCm") : null,
      age: ["estimate", "component"].includes(mode) ? optionalNumber(data, "age") : null,
      equation: ["estimate", "component"].includes(mode) ? data.get("equation") : null,
      activityFactor: mode === "estimate" ? optionalNumber(data, "activityFactor") : mode === "component" ? 1.2 : null,
      componentMode: mode === "component",
      proteinTargetG: optionalNumber(data, "proteinTargetG"),
      fatTargetG: optionalNumber(data, "fatTargetG"),
    };
  }

  return <details className="card profile-card">
    <summary>Nutrition goals and energy settings</summary>
    <form className="entry" onSubmit={(event) => {
      event.preventDefault();
      onSave(settings(new FormData(event.currentTarget)));
    }}>
      <label>Protein target (g)<input type="number" name="proteinTargetG" min="0" max="1000"
        defaultValue={goals.proteinTargetG ?? ""} /></label>
      <label>Fat target (g)<input type="number" name="fatTargetG" min="0" max="1000"
        defaultValue={goals.fatTargetG ?? ""} /></label>
      <label>Daily expenditure method<select value={mode} onChange={(event) => setMode(event.target.value)}>
        <option value="none">Off</option><option value="manual">Enter maintenance calories</option>
        <option value="estimate">Estimate from adult profile and activity level</option>
        <option value="component">Estimate from recorded activity intervals</option>
      </select></label>
      {mode === "manual" && <label>Maintenance (kcal/day)<input type="number" name="maintenanceKcal" min="1"
        max="10000" required defaultValue={goals.maintenanceKcal ?? ""} /></label>}
      {["estimate", "component"].includes(mode) && <>
        <p>The Mifflin–St Jeor estimate uses your latest logged weight on or before the selected date.
          {mode === "estimate" ? " Use your usual activity level, including exercise." :
            " Recorded intervals replace resting calories. Unlogged time is rest; steps and separate workout logs are excluded. Digestion is estimated from logged intake."}</p>
        <label>Age (19–78)<input type="number" name="age" min="19" max="78" required defaultValue={goals.age ?? ""} /></label>
        <label>Height (cm)<input type="number" name="heightCm" min="100" max="250" required
          defaultValue={goals.heightCm ?? ""} /></label>
        <label>Equation setting<select name="equation" required defaultValue={goals.equation ?? ""}>
          <option value="">Choose</option><option value="FEMALE">Female equation</option><option value="MALE">Male equation</option>
        </select></label>
        {mode === "estimate" && <label>Usual activity level<select name="activityFactor" defaultValue={goals.activityFactor ?? 1.2}>
          <option value="1.2">Mostly seated</option><option value="1.38">Light activity</option>
          <option value="1.55">Moderate activity</option><option value="1.73">Very active</option>
          <option value="1.9">Extremely active</option>
        </select></label>}
      </>}
      <button disabled={busy}>Save nutrition settings</button>
    </form>
  </details>;
}

interface DayTotal { date: string; meals: number; kcal: number; proteinG: number | null; carbsG: number | null; fatG: number | null; incomplete: number }
export interface Dashboard { day: DayTotal; history: DayTotal[]; calorieTarget: number | null; remainingKcal: number | null; expenditureKcal: number | null; expenditureSensitivityLowKcal?: number | null; expenditureSensitivityHighKcal?: number | null; balanceKcal: number | null; proteinTargetG: number | null; carbsTargetG: number | null; fatTargetG: number | null }
export function NutritionSummary({ result }: { result?: Dashboard | null }) {
  if (!result) return null;
  const { day, history } = result;
  const macros: [string, number | null, number | null][] = [
    ["Protein", day.proteinG, result.proteinTargetG],
    ["Carbs", day.carbsG, result.carbsTargetG],
    ["Fat", day.fatG, result.fatTargetG],
  ];
  return <>
    <p className="metric">{display(day.kcal)} kcal logged</p>
    {result.remainingKcal != null && <p>{display(Math.abs(result.remainingKcal))} kcal {
      result.remainingKcal < 0 ? "above target" : "remaining"
    } of {display(result.calorieTarget)}</p>}
    {result.expenditureKcal != null && <p>Estimated expenditure {display(result.expenditureKcal)} kcal</p>}
    {result.expenditureSensitivityLowKcal != null && result.expenditureSensitivityHighKcal != null &&
      <p>Illustrative 10% sensitivity range: {display(result.expenditureSensitivityLowKcal)}–{display(result.expenditureSensitivityHighKcal)} kcal. Actual expenditure varies with activity and individual physiology.</p>}
    {result.balanceKcal != null && <p>Logged intake minus estimated expenditure {display(result.balanceKcal)} kcal</p>}
    <div className="macro-totals">{macros.map(([label, grams, target]) =>
      <span key={label}>{label} {display(grams)}{target == null ? " g" : " / " + display(target) + " g"}</span>)}</div>
    {day.incomplete > 0 && <p>Macro totals are partial. {day.incomplete} meal(s) have missing values.</p>}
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

export function NutritionAssistant({ date, disabled, onSessionExpired }: { date: string; disabled: boolean; onSessionExpired: (message: string) => void }) {
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function ask(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const topic = new FormData(event.currentTarget).get("topic");
    setBusy(true);
    setError("");
    setAnswer("");
    try {
      const result = await create<{answer: string}>("/api/v1/assistant", { date, topic });
      setAnswer(result.answer);
    } catch (failure) {
      if (failure instanceof Error && 'status' in failure && failure.status === 401) onSessionExpired(failure.message);
      else if (failure instanceof Error && 'status' in failure && failure.status === 503) setError("The assistant is unavailable. Your nutrition summary is still available.");
      else setError(failure instanceof Error ? failure.message : 'Assistant unavailable.');
    } finally {
      setBusy(false);
    }
  }

  return <details className="entry">
    <summary>Nutrition assistant</summary>
    <form className="entry" onSubmit={ask}>
      <label>What would you like explained?<select name="topic">
        <option value="INTAKE">Logged calories</option>
        <option value="MACROS">Logged macros</option>
        <option value="ENERGY">Estimated energy balance</option>
        <option value="HISTORY">Seven-day logging pattern</option>
      </select></label>
      <button className="secondary" disabled={busy || disabled || !date}>{busy ? "Preparing summary…" : "Explain my logs"}</button>
    </form>
    {answer && <p role="status">{answer}</p>}
    {error && <p role="alert">{error}</p>}
  </details>;
}
