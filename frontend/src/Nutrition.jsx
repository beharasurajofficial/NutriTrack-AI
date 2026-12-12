import React, { useState } from "react";

const display = (value) => value == null ? "—" : new Intl.NumberFormat().format(value);
const optionalNumber = (data, field) => data.get(field) ? Number(data.get(field)) : null;

export function NutritionSettings({ goals, busy, onSave }) {
  const [mode, setMode] = useState(goals.equation ? "estimate" : goals.maintenanceKcal ? "manual" : "none");

  function settings(data) {
    return {
      maintenanceKcal: mode === "manual" ? optionalNumber(data, "maintenanceKcal") : null,
      heightCm: mode === "estimate" ? optionalNumber(data, "heightCm") : null,
      age: mode === "estimate" ? optionalNumber(data, "age") : null,
      equation: mode === "estimate" ? data.get("equation") : null,
      activityFactor: mode === "estimate" ? optionalNumber(data, "activityFactor") : null,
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
      </select></label>
      {mode === "manual" && <label>Maintenance (kcal/day)<input type="number" name="maintenanceKcal" min="1"
        max="10000" required defaultValue={goals.maintenanceKcal ?? ""} /></label>}
      {mode === "estimate" && <>
        <p>The Mifflin–St Jeor estimate uses your latest logged weight on or before the selected date.
          Use the activity level for your usual day, including exercise.</p>
        <label>Age (19–78)<input type="number" name="age" min="19" max="78" required defaultValue={goals.age ?? ""} /></label>
        <label>Height (cm)<input type="number" name="heightCm" min="100" max="250" required
          defaultValue={goals.heightCm ?? ""} /></label>
        <label>Equation setting<select name="equation" required defaultValue={goals.equation ?? ""}>
          <option value="">Choose</option><option value="FEMALE">Female equation</option><option value="MALE">Male equation</option>
        </select></label>
        <label>Usual activity level<select name="activityFactor" defaultValue={goals.activityFactor ?? 1.2}>
          <option value="1.2">Mostly seated</option><option value="1.38">Light activity</option>
          <option value="1.55">Moderate activity</option><option value="1.73">Very active</option>
          <option value="1.9">Extremely active</option>
        </select></label>
      </>}
      <button disabled={busy}>Save nutrition settings</button>
    </form>
  </details>;
}

export function NutritionSummary({ result }) {
  if (!result) return null;
  const { day, history } = result;
  const macros = [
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
