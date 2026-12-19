import React, { useState } from "react";

const labels = { SLEEP: "Sleep", WALKING: "Walking", WORKOUT: "Workout interval", STEPS: "Daily steps" };

type ActivityKind = keyof typeof labels;
export interface ActivityValues {
  kind: ActivityKind; startMinute: number | null; durationMinutes: number | null;
  met: number | null; steps: number | null;
}
export interface ActivityRecord extends ActivityValues { id: string; }
export function ActivityLog({ records, disabled, onSave, onRemove }: {
  records?: ActivityRecord[]; disabled: boolean; onSave: (values: ActivityValues) => void; onRemove: (id: string) => void;
}) {
  const [kind, setKind] = useState<ActivityKind>("WALKING");

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const [hour, minute] = String(data.get("start") ?? "00:00").split(":").map(Number);
    const steps = kind === "STEPS";
    const values = {
      kind, startMinute: steps ? null : hour * 60 + minute,
      durationMinutes: steps ? null : Number(data.get("duration")),
      met: steps || kind === "SLEEP" ? null : Number(data.get("met")),
      steps: steps ? Number(data.get("steps")) : null,
    };
    onSave(values);
  }

  return <details className="entry">
    <summary>Daily activity, sleep and steps</summary>
    <form className="entry" onSubmit={submit}>
      <label>Activity type<select value={kind} onChange={event => setKind(event.target.value as ActivityKind)}>
        {Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      {kind === "STEPS" ? <label>Daily step count<input name="steps" type="number" min="0" max="100000" required /></label> : <>
        <label>Start time<input name="start" type="time" required /></label>
        <label>Interval length (minutes)<input name="duration" type="number" min="1" max="1440" required /></label>
        {kind !== "SLEEP" && <label>Activity intensity (MET)<input name="met" type="number" min="1" max="25" step="0.01" required /></label>}
        <p>Split intervals that cross midnight between the two dates.</p>
      </>}
      <button disabled={disabled}>Log daily activity</button>
    </form>
    {records && records.length > 0 && <ul>{records.map(activity => <li key={activity.id}>
      {labels[activity.kind]} · {activity.kind === "STEPS" ? activity.steps + " steps" :
        String(Math.floor((activity.startMinute ?? 0) / 60)).padStart(2,"0") + ":" +
        String((activity.startMinute ?? 0) % 60).padStart(2,"0") + " · " + activity.durationMinutes + " min"}
      <button className="secondary" disabled={disabled} onClick={() => onRemove(activity.id)}>Remove</button>
    </li>)}</ul>}
  </details>;
}
