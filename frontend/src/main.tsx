import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { create, request, write } from "./api";
import { BarcodeLookup, VoiceDescription, LiveCamera } from "./CaptureTools";
import { NutritionAssistant, NutritionSettings, NutritionSummary } from "./Nutrition";
import { RemoteCapture } from "./RemoteCapture";
import { FoodCatalog } from "./FoodCatalog";
import { ActivityLog } from "./ActivityLog";
import { History } from "./History";
import type { ActivityRecord } from "./ActivityLog";
import type { Goals, Dashboard as NutritionDashboard } from "./Nutrition";
import type { MealDraft, MealRecord, MealItem, MacroKey, Provenance } from "./mealTypes";
type Profile = {displayName: string; timeZone: string; dailyKcal: number | null};
type Exercise = {name: string; sets?: number | string; reps?: number | string; loadKg?: number | string};
type Workout = {id: string; activity: string; minutes: number; sets?: number; reps?: number; loadKg?: number; startTime?: string; met?: number; netKcalEstimate?: number; exercises?: Exercise[]};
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
  const [logs, setLogs] = useState<Logs | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<MealDraft | null>(null);
  const [items, setItems] = useState<MealItem[]>([]);
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [photoJob, setPhotoJob] = useState<string | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [mealType, setMealType] = useState("");
  const [mealTime, setMealTime] = useState("");
  const [kcal, setKcal] = useState<string | number>("");
  const [macros, setMacros] = useState<Partial<Record<MacroKey, string | number>>>({});
  const [editingMeal, setEditingMeal] = useState<string | null>(null);
  const [provenance, setProvenance] = useState<Provenance>({});
  const [captureType, setCaptureType] = useState("file");
  const [cameraPhoto, setCameraPhoto] = useState<File | null>(null);
  const [description, setDescription] = useState("");
  const [account, setAccount] = useState<{operator: boolean} | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [goals, setGoals] = useState<Goals | null>(null);
  const [invite, setInvite] = useState("");
  const [notice, setNotice] = useState("");
  const pending = useRef<Record<string,{signature: string; id: string}>>({});

  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    request<{operator: boolean}>(api + "/account", options)
      .then(identity => {
        if (controller.signal.aborted) return;
        setAccount(identity);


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
      request<Goals>(api + "/goals" + suffix, options),
      request<Profile>(api + "/profile" + suffix, options)
    ]).then(([meals, workouts, weights, weightTrend, nutrition, activity, nutritionGoals, settings]) => {
      if (controller.signal.aborted) return;
      setGoals(nutritionGoals);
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

  async function save(kind: string, values: object) {
    const signature = JSON.stringify({ ...values, date });
    if (pending.current[kind]?.signature !== signature) {
      pending.current[kind] = { signature, id: crypto.randomUUID() };
    }
    await create(api + "/" + kind, { ...values, date, id: pending.current[kind].id });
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
    setPhotoJob(result.photoAvailable ? result.analysisJobId ?? null : null);
    setPhotoUrl(null);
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
      await save("meals", values);
    }
    clearMealForm();
  }
  return <>
    <div className="dashboard-actions">
      <a href="/api/v1/account/export">Export my data</a>
      <button className="secondary" disabled={busy} onClick={() => run(async () => {
        await write("/logout");
        onSignInRequired();
      })}>Sign out</button>
    </div>
    {error && <p role="alert" className="notice">{error}</p>}
    {notice && <p role="status" className="notice">{notice}</p>}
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
      {profile && <details key={date + JSON.stringify(profile)} className="card profile-card" open={!profile.displayName}>
        <summary>Profile and daily calorie target</summary>
        <form className="entry" onSubmit={(event) => submit(event, async (data) => {
          const target = String(data.get("dailyKcal"));
          const saved = await write<Profile>(api + "/profile?" + new URLSearchParams({ date }), {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ displayName: data.get("displayName"), timeZone: data.get("timeZone"),
              dailyKcal: target ? Number(target) : null }),
          });
          setProfile(saved);
          setRefresh((count) => count + 1);
          setNotice("Profile saved.");
        })}>
          <label>Display name<input name="displayName" defaultValue={profile.displayName} required maxLength={80} /></label>
          <label>Time zone<input name="timeZone" defaultValue={profile.displayName ? profile.timeZone :
            Intl.DateTimeFormat().resolvedOptions().timeZone} required maxLength={80} /></label>
          <label>Daily calorie target (optional)<input name="dailyKcal" type="number" min="1" max="10000"
            defaultValue={profile.dailyKcal ?? ""} /></label>
          <button disabled={busy}>Save profile</button>
        </form>
        {account?.operator && <div className="entry">
          <button className="secondary" disabled={busy} onClick={() => run(async () => {
            setInvite((await write<{code: string}>(api + "/invites")).code);
          })}>Generate one-time signup code</button>
          {invite && <label>Invitation code (expires in 24 hours)<input value={invite} readOnly /></label>}
        </div>}
      </details>}
      {goals && <NutritionSettings key={date + JSON.stringify(goals)} goals={goals} busy={busy} onSave={(values) => run(async () => {
        const saved = await write<Goals>(api + "/goals?" + new URLSearchParams({ date }), {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(values),
        });
        setGoals(saved);
        setRefresh((count) => count + 1);
        setNotice("Nutrition settings saved.");
      })} />}
      <label className="date">Log date<input type="date" value={date} required disabled={busy}
        onChange={(event) => setDate(event.target.value)} /></label>
      <div className="grid">
        <section className="card">
          <h2>Meals</h2>
          <NutritionSummary result={displayed?.nutrition} />
          <NutritionAssistant key={date} date={date} disabled={busy} onSessionExpired={onSignInRequired} />
          <form onSubmit={(event) => submit(event, async (data) => {
            const input = new FormData();
            const description = String(data.get("description")).trim();
            const selectedPhoto = data.get("photo");
            const photo = cameraPhoto ?? (selectedPhoto instanceof File ? selectedPhoto : null);
            if (!description && !photo?.size) throw new Error("Enter a meal description or choose a photo.");
            if ((photo?.size ?? 0) > 8 * 1024 * 1024) throw new Error("Choose a photo smaller than 8 MB.");
            if (description) input.append("description", description);
            if (photo?.size) input.append("photo", photo);
            const id = crypto.randomUUID();
            input.append("id", id);
            let job = await write<Job>(api + "/analyses?async=true", { body: input });
            for (let attempt = 0; attempt < 90 && ["QUEUED", "RUNNING"].includes(job.state); attempt++) {
              await new Promise(resolve => setTimeout(resolve, 1000));
              job = await request<Job>(api + "/analyses/" + id);
            }
            if (job.state !== "READY" || !job.draft) throw new Error("Meal analysis could not finish. Try again or log manually.");
            useDraft(job.draft);
            if (job.photoAvailable) setPhotoJob(id);
          })}>
            <VoiceDescription value={description} onChange={setDescription} disabled={busy} />
            <label>Photo input<select value={captureType} onChange={(event) => { setCaptureType(event.target.value); setCameraPhoto(null); }}>
              <option value="file">Choose photo</option><option value="camera">Use camera</option>
            </select></label>
            <label>Meal photo<input key={captureType} name="photo" type="file" accept="image/jpeg,image/png"
              capture={captureType === "camera" ? "environment" : undefined} onChange={() => setCameraPhoto(null)} /></label>
            {captureType === "camera" && <LiveCamera disabled={busy} onPhoto={setCameraPhoto} />}
            <button className="secondary" disabled={busy}>Estimate meal</button>
          </form>
          <BarcodeLookup disabled={busy} onDraft={useDraft} onSessionExpired={onSignInRequired} />
          <FoodCatalog disabled={busy} onDraft={useDraft} onSessionExpired={onSignInRequired} />
          <RemoteCapture disabled={busy} onDraft={useDraft} onSessionExpired={onSignInRequired} />
          {draft && <p className="notice" role="status">{{
            manual: "Manual meal draft.",
            mock: "Demo draft. Enter your own calorie estimate.",
            barcode: "Packaged food draft.",
            catalog: "Catalog nutrition draft.",
            bedrock: "AI estimate. Check the food and portion before saving.",
          }[draft.source ?? 'manual']} {draft.notes}</p>}
          {photoJob && <div className="entry">
            <button type="button" className="secondary" disabled={busy} onClick={() => run(async () => {
              const result = await request<{url: string}>(api + "/analyses/" + photoJob + "/photo");
              setPhotoUrl(result.url);
            })}>Get private photo link</button>
            {photoUrl && <a href={photoUrl} target="_blank" rel="noreferrer">Open meal photo (expires in two minutes)</a>}
          </div>}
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
                notes: "Catalog estimate for the selected portion. Check the recipe before saving."});
            }}>
              <label>Catalog portion (grams)<input name="grams" type="number" required min="0.01" max="9999" step="0.01" /></label>
              <button disabled={busy}>Use catalog nutrition values</button>
            </form>
          </details>}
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
            <button disabled={busy || !date}>{editingMeal ? "Save meal changes" : draft ? "Confirm meal" : "Add meal"}</button>
            {editingMeal && <button type="button" className="secondary" onClick={clearMealForm} disabled={busy}>Cancel edit</button>}
          </form>
          <LogList records={displayed?.meals} kind="meals" busy={busy} remove={remove} edit={editMeal}
            describe={(meal) => meal.name + " · " + meal.kcal + " kcal" + (meal.items ? " · " + meal.items.length + " items" : "")} />
        </section>
        <section className="card">
          <h2>Fitness</h2>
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
            form.reset();
          })}>
            <label>Activity<input name="activity" required maxLength={100} /></label>
            <label>Duration (minutes)<input name="minutes" required type="number" min="1" max="1440" /></label>
            <label>Sets (optional)<input name="sets" type="number" min="1" max="200" /></label>
            <label>Repetitions per set (optional)<input name="reps" type="number" min="1" max="1000" /></label>
            <label>Load (kg, optional)<input name="loadKg" type="number" min="0" max="99999.99" step="0.01" /></label>
            <label>Workout start time (optional)<input name="startTime" type="time" /></label>
            <label>Workout intensity (MET, optional)<input name="met" type="number" min="1" max="25" step="0.01" /></label>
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
            <button disabled={busy || !date}>Log workout</button>
          </form>
          <LogList records={displayed?.workouts} kind="workouts" busy={busy} remove={remove}
            describe={(workout) => workout.activity + " · " + workout.minutes + " min" +
              (workout.sets != null ? " · " + workout.sets + " sets" : "") +
              (workout.reps != null ? " · " + workout.reps + " reps" : "") +
              (workout.loadKg != null ? " · " + workout.loadKg + " kg" : "") +
              (workout.exercises?.length ? " · " + workout.exercises.map(exercise => exercise.name).join(", ") : "") +
              (workout.netKcalEstimate != null ? " · estimated net " + workout.netKcalEstimate + " kcal" : "")} />
          <form className="entry" onSubmit={(event) => submit(event, async (data, form) => {
            await save("weights", { kg: Number(data.get("kg")) });
            form.reset();
          })}>
            <label>Body weight (kg)<input name="kg" required type="number" min="0.01" max="999" step="0.01" /></label>
            <button disabled={busy || !date}>Log weight</button>
          </form>
          <LogList records={displayed?.weights} kind="weights" busy={busy} remove={remove}
            describe={(weight) => weight.kg + " kg"} />
          <WeightTrend points={displayed?.weightTrend} />
          <ActivityLog records={displayed?.activity} disabled={busy || !date}
            onSave={values => run(() => save("activity", values))} onRemove={id => remove("activity", id)} />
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
