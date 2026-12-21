import React,{useRef} from "react";
import type {HealthProfile} from "./ProfileSettings";
export interface WellnessGoal {status:"NEW"|"COMPLETE"|"SKIPPED";goal:"LOSE"|"GAIN"|"MAINTAIN"|null;targetWeight:number|null}
export interface Setup {health:HealthProfile;weight:number;weightId:string;date:string;goal:string;targetWeight:number|null}
export function Onboarding({health,goal,weight,date,busy,onSave,onSkip}:{health:HealthProfile;goal:WellnessGoal;weight:number|null;date:string;busy:boolean;onSave:(setup:Setup)=>void;onSkip:()=>void}){
  const weightId=useRef(crypto.randomUUID());
  const [choice,setChoice]=React.useState(goal.goal??"MAINTAIN");
  return <section className="card onboarding-card"><div className="section-heading"><div><p className="form-eyebrow">PERSONALIZE YOUR JOURNEY</p><h2>Set up your profile</h2></div><button type="button" className="secondary" disabled={busy} onClick={onSkip}>Skip for now</button></div>
    <p className="muted">Complete the details for personalized adult calorie and workout estimates. You can return to setup any time from Profile.</p>
    <form onSubmit={event=>{event.preventDefault();const data=new FormData(event.currentTarget);onSave({health:{...health,displayName:String(data.get("name")),age:Number(data.get("age")),heightCm:Number(data.get("height")),equation:String(data.get("equation")),activityFactor:Number(data.get("activity"))},weight:Number(data.get("weight")),weightId:weightId.current,date,goal:choice,targetWeight:choice==="MAINTAIN"?null:Number(data.get("target"))});}}>
      <div className="setup-fields">
        <label>Display name<input name="name" required maxLength={80} defaultValue={health.displayName}/></label>
        <label>Age (19–78)<input name="age" type="number" min="19" max="78" required defaultValue={health.age??""}/></label>
        <label>Height (cm)<input name="height" type="number" min="100" max="250" required defaultValue={health.heightCm??""}/></label>
        <label>Current weight (kg)<input name="weight" type="number" min="25" max="350" step=".01" required defaultValue={weight??""}/></label>
        <label>Energy equation<select name="equation" required defaultValue={health.equation??""}><option value="">Choose</option><option value="FEMALE">Female equation</option><option value="MALE">Male equation</option></select></label>
        <label>Usual activity level<select name="activity" required defaultValue={health.activityFactor??"1.2"}><option value="1.2">Mostly seated</option><option value="1.38">Light activity</option><option value="1.55">Moderate activity</option><option value="1.73">Very active</option><option value="1.9">Extremely active</option></select></label>
        <label>Your goal<select value={choice} onChange={event=>setChoice(event.target.value as NonNullable<WellnessGoal["goal"]>)}><option value="MAINTAIN">Maintain weight</option><option value="LOSE">Lose weight gradually</option><option value="GAIN">Gain weight gradually</option></select></label>
        {choice!=="MAINTAIN"&&<label>Target weight (kg)<input name="target" type="number" min="25" max="350" step=".01" required defaultValue={goal.targetWeight??""}/></label>}
      </div>
      <p className="muted">The app estimates maintenance and uses a modest adjustment when appropriate. If pregnant, breastfeeding, under medical care, or outside the supported adult age range, skip automatic targets and seek personalized advice.</p>
      <button disabled={busy}>Save setup and calculate target</button>
    </form>
  </section>;
}
