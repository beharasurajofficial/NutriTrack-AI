import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { createPortal } from "react-dom";
import { create, request, write } from "./api";
import { BarcodeLookup, VoiceDescription, LiveCamera } from "./CaptureTools";
import { NutritionAssistant, NutritionSummary } from "./Nutrition";
import { NutritionMetrics } from "./NutritionMetrics";
import { FitnessProgress } from "./FitnessProgress";
import { Onboarding } from "./Onboarding";
import type { WellnessGoal } from "./Onboarding";
import { StreakMotion } from "./StreakMotion";
import { AvatarPicture, AvatarSettings, DailyCalorieTarget, PersonalDetails } from "./ProfileSettings";
import type { Avatar, HealthProfile } from "./ProfileSettings";
import { RemoteCapture } from "./RemoteCapture";
import { FoodCatalog } from "./FoodCatalog";
import { ActivityLog } from "./ActivityLog";
import { History } from "./History";
import type { ActivityRecord } from "./ActivityLog";
import type { Dashboard as NutritionDashboard } from "./Nutrition";
import type { MealDraft, MealRecord, MealItem, MacroKey, Provenance } from "./mealTypes";
type Profile = {displayName: string; timeZone: string; dailyKcal: number | null};
type Exercise = {name: string; sets?: number | string; reps?: number | string; loadKg?: number | string};
type Workout = {id: string; activity: string; minutes: number; sets?: number; reps?: number; loadKg?: number; startTime?: string; met?: number; netKcalEstimate?: number; estimatedMet?: number; activeKcalEstimate?: number; exercises?: Exercise[]};
type Weight = {id: string; date: string; kg: number};
type Logs = {date: string; meals: MealRecord[]; workouts: Workout[]; weights: Weight[]; weightTrend: Weight[]; nutrition: NutritionDashboard; activity: ActivityRecord[]};
type Job = {id: string; state: string; draft?: MealDraft; photoAvailable: boolean};

const api = "/api/v1";
const localTime = new Date();
const today = new Date(localTime.getTime() - localTime.getTimezoneOffset() * 60_000)
  .toISOString().slice(0, 10);
const macroFields: [MacroKey, string][] = [["proteinG", "Protein"], ["carbsG", "Carbs"], ["fatG", "Fat"]];

function Dashboard({ onSignInRequired }: { onSignInRequired: (message?: string) => void }) {
  const [date, setDate] = useState(today);
  const [refresh, setRefresh] = useState(0);
  const [menu, setMenu] = useState<"nutrition" | "fitness">(() => sessionStorage.getItem("nutritrack-menu") === "fitness" ? "fitness" : "nutrition");
  const [activityName, setActivityName] = useState("");
  const [duration, setDuration] = useState("");
  const [intensity, setIntensity] = useState("");
  const [estimate, setEstimate] = useState<{estimatedMet: number; activeKcalEstimate: number | null} | null>(null);
  useEffect(() => {
    setEstimate(null);
    if (!activityName.trim() || !duration || Number(duration) < 1 || Number(duration) > 1440) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({date, activity: activityName, minutes: duration});
      if (intensity) params.set("met", intensity);
      request<{estimatedMet: number; activeKcalEstimate: number | null}>("/api/v1/workouts/estimate?" + params, { signal: controller.signal })
        .then(result => { if (!controller.signal.aborted) setEstimate(result); }).catch(() => {});
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [date, activityName, duration, intensity, refresh]);
  const [logs, setLogs] = useState<Logs | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<MealDraft | null>(null);
  const [items, setItems] = useState<MealItem[]>([]);
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [photoJob, setPhotoJob] = useState<string | null>(null);
  const [photoReady,setPhotoReady]=useState(false);
  const [photoError,setPhotoError]=useState(false);
  const [photoRetry,setPhotoRetry]=useState(0);
  const [photoInputRevision,setPhotoInputRevision]=useState(0);
  const [name, setName] = useState("");
  const [mealType, setMealType] = useState("");
  const [mealTime, setMealTime] = useState("");
  const [kcal, setKcal] = useState<string | number>("");
  const [macros, setMacros] = useState<Partial<Record<MacroKey, string | number>>>({});
  const [editingMeal, setEditingMeal] = useState<string | null>(null);
  const [provenance, setProvenance] = useState<Provenance>({});
  const [captureType, setCaptureType] = useState("description");
  const [logOpen, setLogOpen] = useState(false);
  const [workoutOpen, setWorkoutOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [avatar,setAvatar] = useState<Avatar|null>(null);
  const [health,setHealth] = useState<HealthProfile|null>(null);
  const [wellness,setWellness]=useState<WellnessGoal|null>(null);
  const [setupOpen,setSetupOpen]=useState(false);
  const [streak, setStreak] = useState<{currentDays:number; bestDays:number; totalDays:number} | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const record = () => {
      if (document.visibilityState === "hidden") return;
      write<{currentDays:number; bestDays:number; totalDays:number}>(api + "/account/streak", {signal:controller.signal})
        .then(value => { if (!controller.signal.aborted) setStreak(value); })
        .catch(failure => { if (!controller.signal.aborted && failure.status === 401) onSignInRequired(failure.message); });
    };
    record();
    document.addEventListener("visibilitychange", record);
    const timer = window.setInterval(record, 60 * 60 * 1000);
    return () => {controller.abort(); document.removeEventListener("visibilitychange", record); window.clearInterval(timer);};
  }, [onSignInRequired]);
  useEffect(() => {
    const closeOutside = (event: PointerEvent) => {
      for(const panel of document.querySelectorAll<HTMLDetailsElement>(".profile-menu,.header-assistant")){
        if(panel.open&&event.target instanceof Node&&!panel.contains(event.target))panel.open=false;
      }
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, []);
  function selectCapture(method: string) {
    setCameraPhoto(null);
    setCaptureType(method);
  }
  const [cameraPhoto, setCameraPhoto] = useState<File | null>(null);
  const [description, setDescription] = useState("");
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [account, setAccount] = useState<{operator: boolean; username: string; email?:string} | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);

  const [notice, setNotice] = useState("");
  const pending = useRef<Record<string,{signature: string; id: string}>>({});

  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    Promise.all([request<{operator:boolean;username:string;email?:string}>(api+"/account",options),request<HealthProfile>(api+"/health-profile",options),request<Avatar>(api+"/profile/avatar",options),request<WellnessGoal>(api+"/wellness-goal",options)])
      .then(([identity,details,picture,goal]) => {
        if (controller.signal.aborted) return;
        setAccount(identity);
        setHealth(details);
        setAvatar(picture);
        setWellness(goal);
        if(!identity.operator&&goal.status==="NEW")setSetupOpen(true);
      }).catch((failure) => {
        if (controller.signal.aborted) return;
        if (failure.status === 401) onSignInRequired(failure.message);
        else setError(failure.message);
      });
    return () => controller.abort();
  }, [onSignInRequired]);

  useEffect(() => {
    if (!date) return;
    const controller = new AbortController();
    const suffix = "?" + new URLSearchParams({ date });
    const options = { signal: controller.signal };
    Promise.all([
      request<MealRecord[]>(api + "/meals" + suffix, options),
      request<Workout[]>(api + "/workouts" + suffix, options),
      request<Weight[]>(api + "/weights" + suffix, options),
      request<Weight[]>(api + "/weights/trend" + suffix, options),
      request<NutritionDashboard>(api + "/dashboard" + suffix, options),
      request<ActivityRecord[]>(api + "/activity" + suffix, options),
      request<Profile>(api + "/profile" + suffix, options)
    ]).then(([meals, workouts, weights, weightTrend, nutrition, activity, settings]) => {
      if (controller.signal.aborted) return;
      setProfile(settings);
      setLogs({ date, meals, workouts, weights, weightTrend, nutrition, activity });
    }).catch((failure) => {
      if (controller.signal.aborted) return;
      if (failure.status === 401) {
        onSignInRequired(failure.message);
      } else setError(failure.message);
    });
    return () => controller.abort();
  }, [date, refresh, onSignInRequired]);

  async function run(operation: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await operation();
    } catch (failure) {
      if (failure instanceof Error && 'status' in failure && failure.status === 401) {
        onSignInRequired(failure.message);
        return;
      }
      setError(failure instanceof Error ? failure.message : 'Request failed.');
    } finally {
      setBusy(false);
    }
  }

  function submit(event: React.FormEvent<HTMLFormElement>, operation: (data: FormData, form: HTMLFormElement) => Promise<void>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    run(() => operation(data, form));
  }

  async function save(kind: string, values: object, photoId?:string) {
    const signature = JSON.stringify({ ...values, date, photoId });
    if (pending.current[kind]?.signature !== signature) {
      pending.current[kind] = { signature, id: crypto.randomUUID() };
    }
    await create(api + "/" + kind + (photoId ? "?photoJob="+encodeURIComponent(photoId) : ""), { ...values, date, id: pending.current[kind].id });
    delete pending.current[kind];
    setRefresh((count) => count + 1);
  }

  function remove(kind: string, id: string) {
    run(async () => {
      await write(api + "/" + kind + "/" + id, { method: "DELETE" });
      setRefresh((count) => count + 1);
    });
  }

  const displayed = logs?.date === date ? logs : null;
  function useDraft(result: MealDraft) {
    const nextPhoto=result.photoAvailable?result.analysisJobId??null:null;
    if(nextPhoto!==photoJob){setPhotoReady(false);setPhotoError(false);setPhotoRetry(0);}
    setPhotoJob(nextPhoto);
    setEditingMeal(null);
    setDraft(result);
    setItems(result.items ?? []);
    setName(result.name);
    setMealType(result.mealType ?? '');
    setMealTime(result.mealTime?.slice(0,5) ?? '');
    setKcal(result.kcal ?? "");
    setMacros(Object.fromEntries(macroFields.map(([key]) => [key, result[key] ?? ""])));
    setProvenance({ sourceKind: result.sourceKind ?? result.source ?? "manual",
      sourceRef: result.sourceRef ?? (result.modelId && result.promptVersion ? result.modelId + ' / ' + result.promptVersion : undefined), portionGrams: result.portionGrams });
  }

  function clearMealForm() {
    useDraft({ name: "" });
    setDraft(null);
  }

  function editMeal(meal: MealRecord) {
    useDraft(meal);
    setDraft(null);
    setEditingMeal(meal.id);
    setCaptureType("manual");
    setLogOpen(true);
  }

  async function submitMeal() {
    if (!name.trim()) throw new Error("Enter a food name.");
    const values: Record<string, unknown> = { name, kcal: items.length ? 0 : Number(kcal), ...provenance,
      mealType: mealType || null, mealTime: mealTime || null };
    if (items.length) values.items = items.map(item => ({ ...item, kcal: Number(item.kcal), grams: item.grams ? Number(item.grams) : null,
      ...Object.fromEntries(macroFields.map(([key]) => [key, item[key] === "" || item[key] == null ? null : Number(item[key])])) }));
    for (const [key] of macroFields) {
      values[key] = macros[key] == null || macros[key] === "" ? null : Number(macros[key]);
    }
    if (editingMeal) {
      await write(api + "/meals/" + editingMeal, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...values, date, id: editingMeal }),
      });
      setRefresh((count) => count + 1);
    } else {
      await save("meals", values,photoJob??undefined);
    }
    clearMealForm();
    setLogOpen(false);
  }
  return <>
    <nav className="dashboard-nav" aria-label="Main menu">
      <button type="button" aria-pressed={menu === "nutrition"} onClick={() => { setMenu("nutrition"); sessionStorage.setItem("nutritrack-menu", "nutrition"); }}>Nutrition</button>
      <button type="button" aria-pressed={menu === "fitness"} onClick={() => { setMenu("fitness"); sessionStorage.setItem("nutritrack-menu", "fitness"); }}>Fitness</button>
    </nav>
    {createPortal(<div className="header-account">
      {streak && <div className="streak-badge" title={streak.bestDays + " day best · " + streak.totalDays + " total login days"}>
        <StreakMotion/><span><strong>{streak.currentDays} day streak</strong><small>{streak.currentDays >= 30 ? "30-day milestone" : streak.currentDays >= 7 ? "7-day milestone" : "Keep showing up"}</small></span>
      </div>}
      <NutritionAssistant date={date} mode="nutrition" disabled={busy} onSessionExpired={onSignInRequired}/>
      <NutritionAssistant date={date} mode="fitness" disabled={busy} onSessionExpired={onSignInRequired}/>
      <details className="profile-menu" onToggle={event=>setProfileOpen(event.currentTarget.open)} onKeyDown={event => { if (event.key === "Escape") { event.currentTarget.open = false; event.currentTarget.querySelector("summary")?.focus(); } }}>
        <summary aria-label="Profile menu"><AvatarPicture avatar={avatar}/></summary>
        <div className="profile-panel">
          <div className="profile-heading"><strong>{profile?.displayName || account?.username || "Your account"}</strong>{account && <span>@{account.username}</span>}{account?.email && <span>{account.email}</span>}</div>
          {streak && <div className="streak-detail"><strong>{streak.currentDays} consecutive login days</strong><span>Personal best {streak.bestDays} · {streak.totalDays} days total</span><progress max={streak.currentDays >= 30 ? 100 : streak.currentDays >= 7 ? 30 : 7} value={streak.currentDays} aria-label="Next streak milestone" /></div>}
      {account && !account.operator && <details className="card">
        <summary>Account security</summary>
        <form className="entry" onSubmit={(event) => submit(event, async (data, form) => {
          await create(api + "/account/password", {
            currentPassword: data.get("currentPassword"), newPassword: data.get("newPassword"),
          });
          form.reset();
          onSignInRequired("Password changed. Sign in with your new password.");
        })}>
          <label>Current password<input type="password" name="currentPassword" autoComplete="current-password" required maxLength={72} /></label>
          <label>New password<input type="password" name="newPassword" autoComplete="new-password" required minLength={12} maxLength={72} /></label>
          <button disabled={busy}>Change password</button>
        </form>
        <details>
          <summary>Delete account</summary>
          <p>This permanently deletes your profile, logs, goals and drafts. Encrypted backups expire separately.</p>
          <form className="entry" onSubmit={event => submit(event, async data => {
            await create(api + "/account/delete", Object.fromEntries(data));
            onSignInRequired("Account deleted.");
          })}>
            <label>Confirm current password<input name="currentPassword" type="password" autoComplete="current-password" required /></label>
            <label>Type DELETE<input name="confirmation" pattern="DELETE" required /></label>
            <button disabled={busy}>Permanently delete account</button>
          </form>
        </details>
      </details>}
      {wellness && <button type="button" className="secondary profile-setup-button" onClick={()=>{setSetupOpen(true);document.querySelector<HTMLDetailsElement>(".profile-menu")!.open=false;}}>{wellness.status==="COMPLETE"?"Update wellness goal":"Complete profile setup"}</button>}
      {profileOpen && <AvatarSettings avatar={avatar} busy={busy} onUpload={file=>run(async()=>{
        if(file.size>4*1024*1024)throw new Error("Choose a profile photo under 4 MB.");
        const data=new FormData();data.append("photo",file);
        setAvatar(await write<Avatar>(api+"/profile/avatar",{body:data}));setNotice("Profile photo saved.");
      })} onPreset={preset=>run(async()=>{
        setAvatar(await write<Avatar>(api+"/profile/avatar",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({preset})}));
        setNotice("Profile avatar saved.");
      })} onRemove={()=>run(async()=>{await write(api+"/profile/avatar",{method:"DELETE"});setAvatar(null);setNotice("Profile photo removed.");})}/>}
      {health && <PersonalDetails key={JSON.stringify(health)} health={health} busy={busy} latestWeight={displayed?.nutrition.latestWeightKg??null}
        onWeight={()=>{setMenu("fitness");setWorkoutOpen(false);sessionStorage.setItem("nutritrack-menu","fitness");document.querySelector<HTMLDetailsElement>(".profile-menu")!.open=false;}}
        onSave={values=>run(async()=>{
          const saved=await write<HealthProfile>(api+"/health-profile",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify(values)});
          setHealth(saved);setRefresh(count=>count+1);setNotice("Personal details saved.");
        })}/>}
      {profile && <DailyCalorieTarget key={date+profile.dailyKcal} manualTarget={profile.dailyKcal} result={displayed?.nutrition??null} busy={busy} onSave={dailyKcal=>run(async()=>{
        const saved=await write<Profile>(api+"/daily-target?"+new URLSearchParams({date}),{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({dailyKcal})});
        setProfile(saved);setRefresh(count=>count+1);setNotice("Daily calorie target saved.");
      })}/>}
    <div className="profile-menu-actions">
      <a className="secondary-button" href="/api/v1/account/export">Export my data</a>
      <button className="secondary" disabled={busy} onClick={() => run(async () => {
        await write("/logout");
        onSignInRequired();
      })}>Sign out</button>
    </div>
        </div>
      </details>
    </div>, document.getElementById("profile-menu-host")!)}
    {error && <p role="alert" className="notice">{error}</p>}
    {notice && <p role="status" className="notice">{notice}</p>}
      {setupOpen&&health&&wellness&&<Onboarding health={health} goal={wellness} weight={displayed?.nutrition.latestWeightKg??null} date={today} busy={busy}
        onSkip={()=>run(async()=>{setWellness(await write<WellnessGoal>(api+"/wellness-goal/skip"));setSetupOpen(false);})}
        onSave={values=>run(async()=>{const updated=await write<WellnessGoal>(api+"/wellness-goal",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify(values)});
          setWellness(updated);setHealth(values.health);setSetupOpen(false);setRefresh(count=>count+1);setNotice("Your personalized calorie target is ready.");})}/>}
      <label className="date">Log date<input type="date" value={date} required disabled={busy}
        onChange={(event) => setDate(event.target.value)} /></label>
      <div className="workspace-grid">
        <section className="nutrition-workspace" hidden={menu !== "nutrition"}>
          <NutritionMetrics result={displayed?.nutrition??null} onTarget={()=>{const panel=document.querySelector<HTMLDetailsElement>(".profile-menu");if(panel){panel.open=true;const target=panel.querySelector<HTMLDetailsElement>(".daily-target-settings");if(target){target.open=true;target.scrollIntoView({block:"nearest"});}}}}/>
          <div className="section-heading"><div><p className="form-eyebrow">YOUR DAILY NUTRITION</p><h2>Meals</h2></div><button type="button" className={logOpen ? "secondary" : ""} disabled={busy} onClick={() => setLogOpen(!logOpen)}>{logOpen ? "Back to overview" : "Log meals"}</button></div>
          <div className="nutrition-overview" hidden={logOpen}>
            <section className="card overview-card"><h3>Energy and nutrition history</h3><NutritionSummary result={displayed?.nutrition} /></section>

          </div>
          {logOpen && menu === "nutrition" && <div className="meal-entry-workspace">
            <section className="card"><h3>Log meals</h3><p className="muted">Choose how to add your food.</p>
              <div className="capture-methods" aria-label="Meal entry methods">
                {[[ "description", "Describe or dictate", "Text and voice"], ["file", "Upload photo", "Choose an image"], ["camera", "Camera", "Capture a meal"], ["barcode", "Barcode", "Packaged food"], ["catalog", "Food catalog", "Search ingredients"], ["manual", "Manual entry", "Enter values"]].map(([method,title,subtitle]) =>
                  <button key={method} type="button" disabled={busy} aria-pressed={method === "camera" ? ["camera","device","phone"].includes(captureType) : captureType === method} onClick={() => selectCapture(method)}><strong>{title}</strong><small>{subtitle}</small></button>)}
              </div>
              {["camera","device","phone"].includes(captureType) && <div className="camera-methods">
                <button type="button" className="secondary" aria-pressed={captureType === "device"} onClick={() => selectCapture("device")} disabled={busy}>Camera on this device</button>
                <button type="button" className="secondary" aria-pressed={captureType === "phone"} onClick={() => selectCapture("phone")} disabled={busy}>Phone via temporary QR code</button>
              </div>}
            </section>
          <section className="card capture-panel" hidden={["camera","manual","barcode","catalog","phone"].includes(captureType)}>
            <h3>{captureType === "file" ? "Upload a meal photo" : captureType === "device" ? "Camera on this device" : "Describe your meal"}</h3>
          <form onSubmit={(event) => submit(event, async (data) => {
            const input = new FormData();
            const description = String(data.get("description") ?? "").trim();
            const measured = String(data.get("measuredGrams") ?? "").trim();
            const knownGrams = measured ? Number(measured) : undefined;
            const selectedPhoto = data.get("photo");
            const photo = cameraPhoto ?? (selectedPhoto instanceof File ? selectedPhoto : null);
            if (!description && !photo?.size) throw new Error("Enter a meal description or choose a photo.");
            if ((photo?.size ?? 0) > 8 * 1024 * 1024) throw new Error("Choose a photo smaller than 8 MB.");
            if (knownGrams!==undefined && (!Number.isFinite(knownGrams) || knownGrams<1 || knownGrams>9999)) throw new Error("Enter a measured portion between 1 and 9999 g.");
            const context = [knownGrams!==undefined ? `Measured total meal weight: ${knownGrams} g.` : "", description].filter(Boolean).join(" ");
            if (context.length>500) throw new Error("Shorten the meal description before adding a measured portion.");
            if (context) input.append("description", context);
            if (photo?.size) input.append("photo", photo);
            const id = crypto.randomUUID();
            input.append("id", id);
            let job = await write<Job>(api + "/analyses?async=true", { body: input });
            for (let attempt = 0; attempt < 90 && ["QUEUED", "RUNNING"].includes(job.state); attempt++) {
              await new Promise(resolve => setTimeout(resolve, 1000));
              job = await request<Job>(api + "/analyses/" + id);
            }
            if (job.state !== "READY" || !job.draft) throw new Error("Meal analysis could not finish. Try again or log manually.");
            useDraft({...job.draft,portionGrams:knownGrams,analysisJobId:id,photoAvailable:job.photoAvailable});
          })}>
            {captureType === "description" && <VoiceDescription value={description} onChange={setDescription} disabled={busy} onBusyChange={setVoiceBusy} />}
            {["file","device"].includes(captureType) && <label>Meal photo<input key={captureType+":"+photoInputRevision} name="photo" type="file" accept="image/jpeg,image/png"
              capture={captureType === "device" ? "environment" : undefined} onChange={() => setCameraPhoto(null)} /></label>}
            {captureType === "device" && <LiveCamera disabled={busy} onPhoto={setCameraPhoto} />}
            {["file","device"].includes(captureType) && <label>Meal details (optional)<textarea name="description" rows={2} maxLength={450} value={description}
              onChange={event=>setDescription(event.target.value)} placeholder="Ingredients, preparation or portions you know" /></label>}
            <label>Measured total portion (g, optional)<input key={captureType+":"+photoInputRevision} name="measuredGrams" type="number" min="1" max="9999" step="0.01" placeholder="e.g. 250" />
              <small>Enter the food weight if you know it. This helps the AI estimate total calories.</small></label>
            <button className="secondary" disabled={busy||voiceBusy}>Estimate meal</button>
          </form>
          </section>
          {captureType === "barcode" && <section className="card"><h3>Find packaged food</h3><BarcodeLookup disabled={busy} onDraft={useDraft} onSessionExpired={onSignInRequired} /></section>}
          {captureType === "catalog" && <section className="card"><h3>Search food catalog</h3><FoodCatalog disabled={busy} onDraft={useDraft} onSessionExpired={onSignInRequired} /></section>}
          <section className="card" hidden={captureType !== "phone"}><h3>Phone camera</h3><p className="muted">Generate a single-use link to capture from your phone.</p><RemoteCapture disabled={busy} onDraft={useDraft} onSessionExpired={onSignInRequired} /></section>
          <section className="card meal-review" hidden={!draft && !editingMeal && captureType !== "manual"}>
          <h3>{editingMeal ? "Edit meal" : draft ? "Review meal estimate" : "Enter a meal manually"}</h3>
          {draft && <p className="notice" role="status">{{
            manual: "Manual meal draft.",
            mock: "Demo draft. Enter your own calorie estimate.",
            barcode: "Packaged food draft.",
            catalog: "Catalog nutrition draft.",
            bedrock: "AI estimate. Check the food and portion before saving.",
          }[draft.source ?? 'manual']} {draft.notes}</p>}
          {photoJob&&<section className="photo-review" aria-label="Review uploaded meal photo">
            <h4>Review your meal photo</h4>
            <p className="muted">Check the uploaded picture and nutrition estimate before confirming your meal.</p>
            <a href={api+"/analyses/"+photoJob+"/image"} target="_blank" rel="noreferrer" aria-label="Open full-size meal photo">
              <img key={photoJob+":"+photoRetry} className="meal-photo-preview" src={api+"/analyses/"+photoJob+"/image?retry="+photoRetry} alt="Uploaded meal photo preview"
                onLoad={()=>{setPhotoReady(true);setPhotoError(false)}} onError={()=>{setPhotoReady(false);setPhotoError(true)}}/>
            </a>
            {!photoReady&&!photoError&&<p role="status">Loading your photo…</p>}
            {photoError&&<p role="alert">The photo could not load. Try again or continue without the photo.</p>}
            <div className="photo-review-actions">
              {photoError&&<button type="button" className="secondary" onClick={()=>{setPhotoError(false);setPhotoRetry(value=>value+1)}}>Retry photo</button>}
              <button type="button" className="secondary" disabled={busy} onClick={()=>{clearMealForm();setCameraPhoto(null);setPhotoInputRevision(value=>value+1);setCaptureType("file");}}>Choose another photo</button>
              <button type="button" className="secondary" disabled={busy} onClick={()=>{setPhotoJob(null);setPhotoReady(false);setPhotoError(false);}}>Continue without photo</button>
            </div>
          </section>}
          {draft?.catalogMatch && <details className="entry">
            <summary>Nutrition catalog match</summary>
            <p>{draft.catalogMatch.name} · {draft.catalogMatch.preparation}. Confirm the preparation and enter a measured or estimated portion.</p>
            <form className="entry" onSubmit={event => {
              event.preventDefault();
              const grams = Number(new FormData(event.currentTarget).get("grams"));
              const match = draft.catalogMatch;
              if (!match) return;
              const portion = (value: number | null) => value == null ? null : Number((value * grams / 100).toFixed(2));
              useDraft({name: match.name, kcal: portion(match.kcalPer100), proteinG: portion(match.proteinPer100),
                carbsG: portion(match.carbsPer100), fatG: portion(match.fatPer100), source: "catalog",
                sourceRef: "USDA FDC " + match.fdcId + " / " + match.sourceRevision, portionGrams: grams,
                notes: "Catalog estimate for the selected portion. Check the recipe before saving.",analysisJobId:photoJob??undefined,photoAvailable:!!photoJob});
            }}>
              <label>Catalog portion (grams)<input key={draft.analysisJobId+":"+draft.catalogMatch.fdcId} name="grams" type="number" required min="0.01" max="9999" step="0.01" defaultValue={draft.portionGrams} /></label>
              <button disabled={busy}>Use catalog nutrition values</button>
            </form>
          </details>}
          {draft?.portionGrams!=null && <p className="muted">Portion provided: {draft.portionGrams} g. Verify the calorie estimate against this weight.</p>}
          {draft?.source === "bedrock" && <div className="entry">
            {(draft.gramsMin != null || draft.gramsMax != null) && <p>Estimated portion: {
              draft.gramsMin != null && draft.gramsMax != null ? draft.gramsMin + "–" + draft.gramsMax :
              draft.gramsMin != null ? "at least " + draft.gramsMin : "up to " + draft.gramsMax
            } g</p>}
            {draft.ingredients && draft.ingredients.length > 0 && <p>Possible ingredients: {draft.ingredients.join(", ")}</p>}
            {draft.cookingMethod && <p>Possible cooking method: {draft.cookingMethod}</p>}
          </div>}
          <form className="entry" onSubmit={(event) => submit(event, submitMeal)}>
            <label>Food<input required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} /></label>
            <label>Meal type<select value={mealType} onChange={event => setMealType(event.target.value)}>
              <option value="">Unspecified</option><option value="BREAKFAST">Breakfast</option><option value="LUNCH">Lunch</option>
              <option value="DINNER">Dinner</option><option value="SNACK">Snack</option>
            </select></label>
            <label>Meal time (optional)<input type="time" value={mealTime} onChange={event => setMealTime(event.target.value)} /></label>
            <label>Calories (kcal)<input required={items.length === 0} disabled={items.length > 0} type="number" min="0" max="99999.99" step="0.01" value={kcal}
              onChange={(event) => setKcal(event.target.value)} /></label>
            {macroFields.map(([key, label]) => <label key={key}>{label} (g, optional)
              <input type="number" disabled={items.length > 0} min="0" max="99999.99" step="0.01" value={macros[key] ?? ""}
                onChange={(event) => setMacros({ ...macros, [key]: event.target.value })} />
            </label>)}
            <details className="entry" open={items.length > 0}>
              <summary>Meal items (optional)</summary>
              {items.map((item, index) => <fieldset key={index}>
                <legend>Food item {index + 1}</legend>
                <label>Item name<input required maxLength={120} value={item.name}
                  onChange={event => setItems(items.map((value,i) => i === index ? {...value,name:event.target.value} : value))} /></label>
                {([["grams","Portion (grams)"],["kcal","Item calories (kcal)"],...macroFields] as [MacroKey | "grams" | "kcal", string][]).map(([key,label]) => <label key={key}>{label}
                  <input type="number" required={key === "kcal"} min={key === "grams" ? "0.01" : "0"} max="99999.99" step="0.01"
                    value={item[key] ?? ""} onChange={event => setItems(items.map((value,i) => i === index ? {...value,[key]:event.target.value} : value))} />
                </label>)}
                <button type="button" className="secondary" disabled={busy} onClick={() => setItems(items.filter((_,i) => index !== i))}>Remove item</button>
              </fieldset>)}
              <button type="button" className="secondary" disabled={busy || items.length >= 20}
                onClick={() => setItems([...items,{ name:"",kcal:"", grams:"", sourceKind:"manual" }])}>Add food item</button>
              {items.length > 0 && <p>Meal totals are calculated from the items.</p>}
            </details>
            <button disabled={busy || !date || !!photoJob&&!photoReady}>{editingMeal ? "Save meal changes" : draft ? "Confirm meal" : "Add meal"}</button>
            {editingMeal && <button type="button" className="secondary" onClick={() => {clearMealForm(); setLogOpen(false);}} disabled={busy}>Cancel edit</button>}
          </form>
          </section>
          </div>}
          <section className="card meal-history"><h3>Logged meals</h3>
          {displayed?.meals.length === 0 && <p className="muted">No meals logged for this date.</p>}
          <LogList records={displayed?.meals} kind="meals" busy={busy} remove={remove} edit={editMeal}
            describe={(meal) => meal.name + " · " + meal.kcal + " kcal" + (meal.items ? " · " + meal.items.length + " items" : "")} />
          </section>

        </section>
        <section className="fitness-workspace" hidden={menu !== "fitness"}>
          <div className="section-heading"><div><p className="form-eyebrow">YOUR DAILY MOVEMENT</p><h2>Fitness</h2></div><button type="button" className={workoutOpen?"secondary":""} disabled={busy} onClick={()=>setWorkoutOpen(!workoutOpen)}>{workoutOpen?"Back to overview":"Log workout"}</button></div>
          <section className="card fitness-overview"><h3>Activity summary</h3>
          <div className="fitness-summary">
            <div><span>Estimated active calories burned</span><strong>{displayed?.workouts.length && displayed.workouts.every(workout => workout.activeKcalEstimate != null) ? Math.round(displayed.workouts.reduce((sum, workout) => sum + (workout.activeKcalEstimate ?? 0), 0)) : displayed?.workouts.length ? "—" : 0} <small>kcal</small></strong></div>
            <div><span>Workout minutes</span><strong>{displayed?.workouts.reduce((sum, workout) => sum + workout.minutes, 0) ?? 0}</strong></div>
          </div>
          <p className="muted">Based on logged workouts, duration, intensity and your latest weight on or before this date. Add a weight below for calorie estimates. Sleep and step counts are tracked separately to avoid double counting.</p>
          </section>
          <div className="fitness-cards">{workoutOpen && menu==="fitness" && <section className="card workout-entry-card"><h3>Log a workout</h3>
          <form onSubmit={(event) => submit(event, async (data, form) => {
            const activity = String(data.get("activity")).trim();
            if (!activity) throw new Error("Enter an activity name.");
            await save("workouts", { activity, minutes: Number(data.get("minutes")),
              sets: data.get("sets") ? Number(data.get("sets")) : null,
              reps: data.get("reps") ? Number(data.get("reps")) : null,
              loadKg: data.get("loadKg") ? Number(data.get("loadKg")) : null,
              startTime: data.get("startTime") || null, met: data.get("met") ? Number(data.get("met")) : null,
              exercises: exercises.length ? exercises.map(exercise => ({name:exercise.name, sets:exercise.sets ? Number(exercise.sets):null,
                reps:exercise.reps ? Number(exercise.reps):null, loadKg:exercise.loadKg !== "" && exercise.loadKg != null ? Number(exercise.loadKg):null})) : null });
            setExercises([]);
            setActivityName(""); setDuration(""); setIntensity("");
            form.reset();setWorkoutOpen(false);
          })}>
            <label>Activity<input name="activity" required maxLength={100} list="activity-options" placeholder="e.g. Walking, cycling, strength training" value={activityName} onChange={event => setActivityName(event.target.value)} /></label>
            <datalist id="activity-options">{["Walking", "Brisk walking", "Running", "Cycling", "Swimming", "Strength training", "Yoga", "Dance"].map(name => <option key={name} value={name} />)}</datalist>
            <label>Duration (minutes)<input name="minutes" required type="number" min="1" max="1440" value={duration} onChange={event => setDuration(event.target.value)} /></label>
            <label>Sets (optional)<input name="sets" type="number" min="1" max="200" /></label>
            <label>Repetitions per set (optional)<input name="reps" type="number" min="1" max="1000" /></label>
            <label>Load (kg, optional)<input name="loadKg" type="number" min="0" max="99999.99" step="0.01" /></label>
            <label>Workout start time (optional)<input name="startTime" type="time" /></label>
            <label>Workout intensity<select name="met" value={intensity} onChange={event => setIntensity(event.target.value)}><option value="">Estimate automatically</option><option value="2">Light</option><option value="3.5">Moderate</option><option value="6">Vigorous</option><option value="8">Very vigorous</option></select></label>
            {estimate && <p className="estimate-preview">{estimate.activeKcalEstimate == null ? "Log your weight to see estimated calories." : "Estimated burn: " + Math.round(estimate.activeKcalEstimate) + " active kcal"} · {estimate.estimatedMet} MET</p>}
            <p className="muted">Automatic intensity uses representative adult activity values; unfamiliar activities default to moderate effort. <a href="https://pacompendium.com/" target="_blank" rel="noreferrer">Estimation method</a>.</p>
            <details className="entry" open={exercises.length > 0}>
              <summary>Exercise details</summary>
              {exercises.map((exercise,index) => <fieldset key={index}>
                <legend>Exercise {index + 1}</legend>
                <label>Exercise name<input required maxLength={100} value={exercise.name}
                  onChange={event => setExercises(exercises.map((item,i) => i===index ? {...item,name:event.target.value}:item))} /></label>
                {([["sets","Exercise sets",1,200,"1"],["reps","Exercise repetitions",1,1000,"1"],["loadKg","Exercise load (kg)",0,99999.99,"0.01"]] as const).map(([key,label,min,max,step]) =>
                  <label key={key}>{label}<input type="number" min={min} max={max} step={step} value={exercise[key] ?? ""}
                    onChange={event=>setExercises(exercises.map((item,i)=>i===index?{...item,[key]:event.target.value}:item))} /></label>)}
                <button type="button" className="secondary" onClick={() => setExercises(exercises.filter((_,i)=>i!==index))}>Remove exercise</button>
              </fieldset>)}
              <button type="button" className="secondary" disabled={busy || exercises.length >=30} onClick={() => setExercises([...exercises,{name:""}])}>Add exercise</button>
            </details>
            <button disabled={busy || !date}>Save workout</button>
          </form></section>}
          <section className="card workout-history"><h3>Workout history</h3>{displayed?.workouts.length===0&&<p className="muted">No workouts logged for this date.</p>}
          <LogList records={displayed?.workouts} kind="workouts" busy={busy} remove={remove}
            describe={(workout) => workout.activity + " · " + workout.minutes + " min" +
              (workout.sets != null ? " · " + workout.sets + " sets" : "") +
              (workout.reps != null ? " · " + workout.reps + " reps" : "") +
              (workout.loadKg != null ? " · " + workout.loadKg + " kg" : "") +
              (workout.exercises?.length ? " · " + workout.exercises.map(exercise => exercise.name).join(", ") : "") +
              (workout.activeKcalEstimate != null ? " · " + Math.round(workout.activeKcalEstimate) + " active kcal estimated" : "")} />
          </section>
          <section className="card weight-tracking"><h3>Weight tracking</h3><p className="weight-current">{displayed?.nutrition.latestWeightKg??"—"} <small>kg latest</small></p>
          <form onSubmit={(event) => submit(event, async (data, form) => {
            await save("weights", { kg: Number(data.get("kg")) });
            form.reset();
          })}>
            <label>Body weight (kg)<input name="kg" required type="number" min="0.01" max="999" step="0.01" /></label>
            <button disabled={busy || !date}>Log weight</button>
          </form>
          <LogList records={displayed?.weights} kind="weights" busy={busy} remove={remove}
            describe={(weight) => weight.kg + " kg"} />
          <WeightTrend points={displayed?.weightTrend} />
          </section>
          <section className="card"><h3>Activity and recovery</h3><ActivityLog records={displayed?.activity} disabled={busy || !date}
            onSave={values => run(() => save("activity", values))} onRemove={id => remove("activity", id)} /></section>
          </div>
          {menu==="fitness"&&<FitnessProgress date={date} refresh={refresh} onSessionExpired={onSignInRequired}/>}

        </section>
      </div>
      <History key={date} selectedDate={date} disabled={busy || !date} onSessionExpired={onSignInRequired} />
  </>;
}

function WeightTrend({ points }: {points?: Weight[]}) {
  if (!points?.length) return null;
  const latest = points[points.length - 1];
  const change = Math.round((latest.kg - points[0].kg) * 100) / 100;
  const format = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2, signDisplay: "exceptZero" });
  return <details className="entry">
    <summary>Weight history · 30 days</summary>
    {points.length > 1 && <p>{format.format(change)} kg since {points[0].date}</p>}
    <table className="weight-history">
      <thead><tr><th scope="col">Date</th><th scope="col">Latest weight (kg)</th></tr></thead>
      <tbody>{[...points].reverse().map(({ date, kg }) =>
        <tr key={date}><td>{date}</td><td>{kg}</td></tr>)}</tbody>
    </table>
  </details>;
}

function LogList<T extends {id: string}>({ records, kind, busy, remove, edit, describe }: {records?: T[]; kind: string; busy: boolean; remove: (kind: string,id: string) => void; edit?: (record: T) => void; describe: (record: T) => string}) {
  if (!records?.length) return null;
  return <ul>{records.map((record) => <li key={record.id}>
    {describe(record)}
    <span className="row-actions">
      {edit && <button className="secondary" aria-label={"Edit " + describe(record)} disabled={busy}
        onClick={() => edit(record)}>Edit</button>}
      <button className="secondary" aria-label={"Remove " + describe(record)} disabled={busy}
        onClick={() => remove(kind, record.id)}>Remove</button>
    </span>
  </li>)}</ul>;
}

export function mountDashboard(element: HTMLElement, onSignInRequired: (message?: string) => void) {
  const root = createRoot(element);
  root.render(<Dashboard onSignInRequired={onSignInRequired} />);
  return () => root.unmount();
}
