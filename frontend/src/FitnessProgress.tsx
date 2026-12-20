import React, {useEffect,useState} from "react";
import {request} from "./api";

interface WorkoutDay {date:string;workouts:number;minutes:number;activeKcal:number|null}
interface WeightDay {date:string;kg:number}
interface ProgressReport {start:string;end:string;workoutMinutes:number;workoutDays:WorkoutDay[];weights:WeightDay[]}
function datesThrough(end:string,count:number) {
  const date=new Date(end+"T00:00:00Z");
  return Array.from({length:count},(_,index)=>new Date(date.getTime()-(count-1-index)*86400000).toISOString().slice(0,10));
}
function dateLabel(day:string) {return day.slice(5).replace("-","/");}
function WorkoutGraph({dates,data}:{dates:string[];data:WorkoutDay[]}) {
  const values=dates.map(date=>data.find(point=>point.date===date));
  const max=Math.max(1,...values.map(point=>point?.activeKcal??0));
  const w=570,h=190,step=w/dates.length;
  return <svg className="progress-graph" viewBox="0 0 620 228" role="img" aria-label="Daily active calories burned bar chart">
    {[0,.5,1].map(fraction=><g key={fraction}><line x1="36" y1={h-160*fraction} x2="606" y2={h-160*fraction} stroke="#dbe5df"/><text x="29" y={h-160*fraction+4} textAnchor="end" fill="#52675e" fontSize="11">{Math.round(max*fraction)}</text></g>)}
    {values.map((point,index)=>{
      const value=point?.activeKcal??0;const height=160*value/max;
      return <g key={dates[index]}>{point?.activeKcal===null?<circle cx={36+step*(index+.5)} cy={h-5} r="3" fill="#b56c24"><title>{dates[index]}: weight unavailable</title></circle>:
        <rect x={36+step*index+step*.18} y={h-Math.max(2,height)} width={step*.64} height={Math.max(2,height)} rx="3" fill={value>0?"#267768":"#dce8e2"}><title>{dates[index]}: {Math.round(value)} active kcal</title></rect>}
      {(index===0||index===dates.length-1||dates.length===7||index%7===0)&&<text x={36+step*(index+.5)} y={h+22} textAnchor="middle" fontSize="10" fill="#52675e">{dateLabel(dates[index])}</text>}</g>;
    })}
  </svg>;
}
function WeightGraph({dates,data}:{dates:string[];data:WeightDay[]}) {
  if(!data.length) return <p className="empty-chart">Log weight to see your trend.</p>;
  const low=Math.min(...data.map(point=>point.kg));const high=Math.max(...data.map(point=>point.kg));
  const padding=Math.max(.5,(high-low)*.15),min=low-padding,max=high+padding;
  const x=(day:string)=>38+570*dates.indexOf(day)/Math.max(1,dates.length-1);
  const y=(kg:number)=>186-155*(kg-min)/(max-min);
  const points=data.map(point=>x(point.date)+","+y(point.kg)).join(" ");
  return <svg className="progress-graph" viewBox="0 0 620 228" role="img" aria-label="Logged body weight line chart">
    {[0,.5,1].map(fraction=><g key={fraction}><line x1="38" y1={186-155*fraction} x2="608" y2={186-155*fraction} stroke="#dbe5df"/><text x="32" y={190-155*fraction} textAnchor="end" fill="#52675e" fontSize="11">{(min+(max-min)*fraction).toFixed(1)}</text></g>)}
    <polyline points={points} fill="none" stroke="#576ca9" strokeWidth="3" strokeLinejoin="round"/>
    {data.map(point=><circle key={point.date} cx={x(point.date)} cy={y(point.kg)} r="4.5" fill="#576ca9"><title>{point.date}: {point.kg} kg</title></circle>)}
    {dates.filter((_,index)=>index===0||index===dates.length-1||dates.length===7||index%7===0).map(day=><text key={day} x={x(day)} y="210" textAnchor="middle" fontSize="10" fill="#52675e">{dateLabel(day)}</text>)}
  </svg>;
}
export function FitnessProgress({date,refresh,onSessionExpired}:{date:string;refresh:number;onSessionExpired:(message?:string)=>void}) {
  const [period,setPeriod]=useState(7);
  const [report,setReport]=useState<ProgressReport|null>(null);
  const [error,setError]=useState("");
  const dates=date?datesThrough(date,period):[];
  useEffect(()=>{
    if(!date)return;
    const controller=new AbortController();
    const start=datesThrough(date,period)[0];
    setReport(null);setError("");
    request<ProgressReport>("/api/v1/analytics?"+new URLSearchParams({start,end:date}),{signal:controller.signal})
      .then(result=>{if(!controller.signal.aborted)setReport(result);})
      .catch(failure=>{if(controller.signal.aborted)return;if(failure.status===401)onSessionExpired(failure.message);else setError("Progress is temporarily unavailable.");});
    return()=>controller.abort();
  },[date,period,refresh,onSessionExpired]);
  const total=report?.workoutDays.reduce((sum,point)=>sum+(point.activeKcal??0),0)??0;
  const incomplete=report?.workoutDays.some(point=>point.activeKcal==null);
  const change=report&&report.weights.length>1?report.weights[report.weights.length-1].kg-report.weights[0].kg:null;
  return <section className="card fitness-progress">
    <div className="progress-heading"><h3>Fitness progress</h3><div className="period-options" aria-label="Progress period">
      <button type="button" aria-pressed={period===7} onClick={()=>setPeriod(7)}>Weekly</button>
      <button type="button" aria-pressed={period===30} onClick={()=>setPeriod(30)}>Monthly</button>
    </div></div>
    {error&&<p role="alert">{error}</p>}
    {!report&&!error&&<p className="muted">Loading progress…</p>}
    {report&&<div className="progress-cards">
      <article className="chart-card"><h4>Active calories burned</h4><strong>{Math.round(total).toLocaleString()} kcal{incomplete?" recorded":""}</strong><p className="muted">{report.workoutMinutes} workout minutes · {report.workoutDays.reduce((sum,day)=>sum+day.workouts,0)} workouts</p>
        <WorkoutGraph dates={dates} data={report.workoutDays}/>
        {incomplete&&<p className="muted">Some workouts have no weight-based estimate; amber dots mark these dates.</p>}</article>
      <article className="chart-card"><h4>Weight trend</h4><strong>{report.weights.length?report.weights[report.weights.length-1].kg+" kg":"—"}</strong>
        <p className="muted">{change==null?"Add two or more weights to track change.":new Intl.NumberFormat(undefined,{maximumFractionDigits:2,signDisplay:"exceptZero"}).format(change)+" kg during this period"}</p>
        <WeightGraph dates={dates} data={report.weights}/></article>
    </div>}
  </section>;
}
