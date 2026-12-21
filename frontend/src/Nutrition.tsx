import React, { useState, useEffect, useRef } from "react";
import { create, request } from "./api";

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

interface AssistantEntry {id:string;logDate:string;question:string;answer:string;createdAt:string}
export function NutritionAssistant({date,disabled,mode="nutrition",onSessionExpired}:{date:string;disabled:boolean;mode?:"nutrition"|"fitness";onSessionExpired:(message:string)=>void}) {
  const [open,setOpen]=useState(false);
  const [history,setHistory]=useState<AssistantEntry[]>([]);
  const historyPane=useRef<HTMLDivElement>(null);
  useEffect(()=>{if(historyPane.current)historyPane.current.scrollTop=historyPane.current.scrollHeight;},[history]);
  const [question,setQuestion]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [loading,setLoading]=useState(false);
  const topic=mode==="fitness"?"FITNESS":"NUTRITION";
  const title=mode==="fitness"?"Fitness Assistant":"Nutrition Assistant";
  const historyUrl="/api/v1/assistant/history?mode="+topic;
  useEffect(()=>{
    if(!open)return;
    const controller=new AbortController();setLoading(true);setError("");
    request<AssistantEntry[]>(historyUrl,{signal:controller.signal})
      .then(entries=>{if(!controller.signal.aborted)setHistory(entries)})
      .catch(failure=>{if(controller.signal.aborted)return;if(failure.status===401)onSessionExpired(failure.message);else setError("Conversation history could not load.");})
      .finally(()=>{if(!controller.signal.aborted)setLoading(false)});
    return()=>controller.abort();
  },[open,historyUrl,onSessionExpired]);

  async function ask(event:React.FormEvent<HTMLFormElement>){
    event.preventDefault();const text=question.trim();if(!text)return;
    setBusy(true);setError("");
    try{
      const result=await create<{answer:string}>("/api/v1/assistant",{date,topic,question:text});
      setQuestion("");
      setHistory(entries=>[...entries,{id:crypto.randomUUID(),logDate:date,question:text,answer:result.answer,createdAt:new Date().toISOString()}]);
      try{setHistory(await request<AssistantEntry[]>(historyUrl));}catch{/* The answer remains visible if refreshing history fails. */}
    }catch(failure){
      if(failure instanceof Error&&"status" in failure&&failure.status===401)onSessionExpired(failure.message);
      else if(failure instanceof Error&&"status" in failure&&failure.status===503)setError("The assistant is unavailable. Your logs are still available.");
      else setError(failure instanceof Error?failure.message:"Assistant unavailable.");
    }finally{setBusy(false)}
  }
  return <details className={"header-assistant "+mode} onToggle={event=>setOpen(event.currentTarget.open)}
    onKeyDown={event=>{if(event.key==="Escape"){event.currentTarget.open=false;event.currentTarget.querySelector("summary")?.focus();}}}>
    <summary aria-label={title} title={title}>
      {mode==="nutrition"?<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 21v-8M12 16C6 16 3 12 3 5c6 0 9 4 9 9M12 13c0-6 4-9 9-10 0 6-4 10-9 10Z"/><path d="m5 8 7 6m7-8-7 7"/></svg>:<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 8v8m3-11v14m12-14v14m3-11v8M6 12h12M1 12h2m18 0h2"/></svg>}
      <span>{title}</span>
    </summary>
    <div className="assistant-panel">
      <div className="assistant-panel-heading"><strong>{title}</strong><span>Private conversation history</span></div>
      <div ref={historyPane} className="assistant-history" aria-label={title+" conversation history"} aria-live="polite">
        {loading&&<p className="muted">Loading history…</p>}
        {!loading&&history.length===0&&<p className="muted">Ask about your logs, progress or healthy habits for your goal.</p>}
        {history.map(entry=><article className="assistant-turn" key={entry.id}><div className="assistant-question"><small>You · {new Date(entry.createdAt).toLocaleDateString()}</small><p>{entry.question}</p></div><div className="assistant-reply"><small>{title}</small><p>{entry.answer}</p></div></article>)}
      </div>
      {error&&<p role="alert" className="notice">{error}</p>}
      <form className="assistant-question-form" onSubmit={ask}>
        <label>Your question<textarea required maxLength={500} rows={2} value={question} onChange={event=>setQuestion(event.target.value)} placeholder={mode==="fitness"?"How can I exercise consistently?":"What can I improve in my meals?"}/></label>
        <button disabled={busy||disabled||!date||!question.trim()}>{busy?"Thinking…":"Ask assistant"}</button>
      </form>
    </div>
  </details>;
}
