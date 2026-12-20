import React, { useState } from "react";
import { LiveCamera } from "./CaptureTools";
import type { Dashboard } from "./Nutrition";

export interface HealthProfile {
  displayName: string; heightCm: number | null; age: number | null;
  equation: string | null; activityFactor: number | null; bloodGroup: string | null;
  allergies: string | null; medicalConditions: string | null; dietaryPreferences: string | null;
}
export interface Avatar { preset: string | null; photo: boolean; version: string | null }
const presets = [
  {key:"leaf", label:"Leaf", symbol:"🌿"},
  {key:"sun", label:"Sun", symbol:"☀️"},
  {key:"mountain", label:"Mountain", symbol:"⛰️"},
  {key:"ocean", label:"Ocean", symbol:"🌊"}
];
export function AvatarPicture({ avatar }: {avatar: Avatar | null}) {
  if (avatar?.photo) return <img className="avatar-photo" src={"/api/v1/profile/avatar/image?v="+avatar.version} alt="" />;
  const preset=presets.find(value => value.key===avatar?.preset);
  return preset ? <span className={"avatar-preset "+preset.key} aria-hidden="true">{preset.symbol}</span> :
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><circle cx="12" cy="8" r="3.5"/><path d="M4.5 21v-2.5a7.5 7.5 0 0 1 15 0V21"/></svg>;
}

export function AvatarSettings({avatar, busy, onUpload, onPreset, onRemove}: {
  avatar: Avatar | null; busy: boolean; onUpload: (file: File) => void; onPreset: (preset:string) => void; onRemove: () => void;
}) {
  const [camera,setCamera]=useState(false);
  const [photo,setPhoto]=useState<File|null>(null);
  return <details className="card profile-card" onToggle={event=>{if(!event.currentTarget.open){setCamera(false);setPhoto(null);}}}>
    <summary>Profile photo</summary>
    <div className="entry">
      <div className="avatar-preview"><AvatarPicture avatar={avatar}/></div>
      <label>Upload profile photo<input type="file" accept="image/jpeg,image/png" disabled={busy} onChange={event => {
        const file=event.target.files?.[0]; if(file) onUpload(file); event.target.value="";
      }} /></label>
      <p className="muted">JPEG or PNG, up to 4 MB.</p>
      <button type="button" className="secondary" disabled={busy} onClick={()=>{setCamera(!camera);setPhoto(null);}}>{camera?"Close profile camera":"Use camera"}</button>
      {camera && <><LiveCamera disabled={busy} facingMode="user" onPhoto={setPhoto}/>
        {photo && <button type="button" disabled={busy} onClick={()=>{onUpload(photo);setPhoto(null);setCamera(false);}}>Save camera photo</button>}</>}
      <p className="muted">Choose a default avatar</p>
      <div className="avatar-options">{presets.map(preset=><button type="button" key={preset.key} aria-label={preset.label+" avatar"} aria-pressed={avatar?.preset===preset.key} disabled={busy} onClick={()=>onPreset(preset.key)}>
        <span className={"avatar-preset "+preset.key} aria-hidden="true">{preset.symbol}</span><small>{preset.label}</small></button>)}</div>
      {(avatar?.photo || avatar?.preset) && <button type="button" className="secondary" disabled={busy} onClick={onRemove}>Remove profile photo</button>}
    </div>
  </details>;
}

export function PersonalDetails({health,busy,latestWeight,onSave,onWeight}:{
  health:HealthProfile; busy:boolean; latestWeight:number | null; onSave:(values:HealthProfile)=>void; onWeight:()=>void;
}) {
  function submit(event:React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const text=(field:string)=>String(data.get(field)??"").trim()||null;
    const number=(field:string)=>text(field)==null?null:Number(text(field));
    onSave({displayName:String(data.get("displayName")),heightCm:number("heightCm"),age:number("age"),
      equation:text("equation"),activityFactor:number("activityFactor"),bloodGroup:text("bloodGroup"),
      allergies:text("allergies"),medicalConditions:text("medicalConditions"),dietaryPreferences:text("dietaryPreferences")});
  }
  return <details className="card profile-card">
    <summary>Personal and medical details</summary>
    <form className="entry" onSubmit={submit}>
      <label>Display name<input name="displayName" required maxLength={80} defaultValue={health.displayName}/></label>
      <label>Age (years)<input name="age" type="number" min="1" max="120" defaultValue={health.age??""}/></label>
      <label>Height (cm)<input name="heightCm" type="number" min="100" max="250" defaultValue={health.heightCm??""}/></label>
      <div className="profile-weight"><span>Latest weight</span><strong>{latestWeight==null?"Not logged":latestWeight+" kg"}</strong><button type="button" className="secondary" onClick={onWeight}>Update weight in Fitness</button></div>
      <label>Energy equation<select name="equation" defaultValue={health.equation??""}><option value="">Choose if you want automatic targets</option><option value="FEMALE">Female equation</option><option value="MALE">Male equation</option></select></label>
      <label>Usual activity level<select name="activityFactor" defaultValue={health.activityFactor??""}>
        <option value="">Choose</option><option value="1.2">Mostly seated</option><option value="1.38">Light activity</option><option value="1.55">Moderate activity</option><option value="1.73">Very active</option><option value="1.9">Extremely active</option></select></label>
      <label>Blood group (optional)<select name="bloodGroup" defaultValue={health.bloodGroup??""}><option value="">Unknown / prefer not to say</option>{["A+","A-","B+","B-","AB+","AB-","O+","O-"].map(group=><option key={group}>{group}</option>)}</select></label>
      <label>Allergies (optional)<textarea name="allergies" maxLength={500} rows={2} defaultValue={health.allergies??""}/></label>
      <label>Medical conditions (optional)<textarea name="medicalConditions" maxLength={1000} rows={2} defaultValue={health.medicalConditions??""}/></label>
      <label>Dietary preferences (optional)<textarea name="dietaryPreferences" maxLength={500} rows={2} defaultValue={health.dietaryPreferences??""}/></label>
      <p className="muted">Personal health details are private. Automatic nutrition estimates use weight, height, age, the selected energy equation and activity level for adults aged 19–78. Medical notes are stored for your reference.</p>
      <button disabled={busy}>Save personal details</button>
    </form>
  </details>;
}

export function DailyCalorieTarget({manualTarget,result,busy,onSave}:{manualTarget:number|null;result:Dashboard|null;busy:boolean;onSave:(target:number|null)=>void}) {
  const [mode,setMode]=useState(manualTarget==null?"auto":"manual");
  return <details className="card profile-card daily-target-settings">
    <summary>Daily calorie target</summary>
    <form className="entry" onSubmit={event=>{
      event.preventDefault();const data=new FormData(event.currentTarget);
      onSave(mode==="auto"?null:Number(data.get("dailyKcal")));
    }}>
      <label>Target method<select value={mode} onChange={event=>setMode(event.target.value)}><option value="auto">Automatic from profile and weight</option><option value="manual">Set my own calorie target</option></select></label>
      {mode==="manual"&&<label>Daily calories (kcal)<input name="dailyKcal" type="number" required min="1" max="10000" defaultValue={manualTarget??result?.calorieTarget??""}/></label>}
      {mode==="auto"&&<p className="muted">{result?.expenditureKcal==null?"Complete personal details and log your weight to calculate a daily estimate.":"Estimated daily expenditure: "+Math.round(result.expenditureKcal)+" kcal."}</p>}
      <p className="muted">Automatic macros use a balanced 50% carbohydrate, 25% protein and 25% fat energy distribution. Values are general adult estimates.</p>
      <button disabled={busy}>Save calorie target</button>
    </form>
  </details>;
}
