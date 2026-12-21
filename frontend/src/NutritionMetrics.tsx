import React from "react";
import type { Dashboard } from "./Nutrition";

const number = (value: number | null | undefined) => value == null ? "—" : new Intl.NumberFormat(undefined,{maximumFractionDigits:1}).format(value);
function remaining(value:number|null,target:number|null,unit:string) {
  if (target==null) return "Set a daily target";
  if (value==null) return "No recorded value";
  const difference=target-value;
  return number(Math.abs(difference))+" "+unit+(difference<0?" over":" left");
}
function MacroRing({label,value,target,color}:{label:string;value:number|null;target:number|null;color:string}) {
  const percent=target!=null&&target>0&&value!=null?Math.min(100,Math.max(0,value/target*100)):0;
  return <article className="metric-card macro-card">
    <h3>{label}</h3>
    <div className="metric-value"><strong>{number(value)} g</strong><span> / {number(target)} g</span></div>
    <svg className="macro-ring" viewBox="0 0 100 100" role="img" aria-label={label+" progress "+Math.round(percent)+" percent"}>
      <circle cx="50" cy="50" r="39" fill="none" stroke="#e1eae5" strokeWidth="13"/>
      <circle cx="50" cy="50" r="39" fill="none" stroke={color} strokeWidth="13" strokeLinecap="round" pathLength="100" strokeDasharray={percent+" 100"} transform="rotate(-90 50 50)"/>
      <text x="50" y="50" textAnchor="middle" dominantBaseline="middle" fill="#23443a" fontSize="15" fontWeight="700">{Math.round(percent)}%</text>
    </svg>
    <p>{remaining(value,target,"g")}</p>
  </article>;
}
export function NutritionMetrics({result,onTarget}:{result:Dashboard|null;onTarget:()=>void}) {
  if (!result) return <section className="card"><p>Loading nutrition totals…</p></section>;
  const {day}=result;
  const amount=(value:number|null)=>day.meals===0?0:value;
  return <section className="nutrition-metrics" aria-label="Daily calorie and macro targets">
    <article className="metric-card calorie-card">
      <div className="calorie-card-head"><h3>Total calories</h3><button type="button" className="secondary compact" onClick={onTarget}>Daily target</button></div>
      <div className="metric-value"><strong>{number(day.kcal)}</strong><span> / {number(result.calorieTarget)} kcal</span></div>
      <progress value={result.calorieTarget?Math.min(day.kcal,result.calorieTarget):0} max={result.calorieTarget||1} aria-label="Calorie target progress"/>
      <p>{remaining(day.kcal,result.calorieTarget,"kcal")}</p>{result.goalAdjustmentKcal!==0&&result.goalAdjustmentKcal!=null&&<p className="muted">Goal adjustment: {result.goalAdjustmentKcal>0?"+":""}{result.goalAdjustmentKcal} kcal from estimated maintenance</p>}
    </article>
    <div className="macro-cards">
      <MacroRing label="Protein" value={amount(day.proteinG)} target={result.proteinTargetG} color="#267768"/>
      <MacroRing label="Carbs" value={amount(day.carbsG)} target={result.carbsTargetG} color="#b56c24"/>
      <MacroRing label="Fat" value={amount(day.fatG)} target={result.fatTargetG} color="#576ca9"/>
    </div>
    {day.incomplete>0&&<p className="muted">Some meals have missing macro values. The recorded totals may be incomplete.</p>}
  </section>;
}
