import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { create, request, write } from "./api";
import "./style.css";

const api = "/api/v1";
const localTime = new Date();
const today = new Date(localTime.getTime() - localTime.getTimezoneOffset() * 60_000)
  .toISOString().slice(0, 10);

function App() {
  const [signedIn, setSignedIn] = useState(null);
  const [date, setDate] = useState(today);
  const [logs, setLogs] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState(null);
  const [name, setName] = useState("");
  const [kcal, setKcal] = useState("");
  const [captureType, setCaptureType] = useState("file");
  const [registering, setRegistering] = useState(false);
  const [account, setAccount] = useState(null);
  const [profile, setProfile] = useState(null);
  const [invite, setInvite] = useState("");
  const [notice, setNotice] = useState("");
  const pending = useRef({});

  useEffect(() => {
    if (!signedIn) return;
    const controller = new AbortController();
    const options = { signal: controller.signal };
    Promise.all([request(api + "/account", options), request(api + "/profile", options)])
      .then(([identity, settings]) => {
        if (controller.signal.aborted) return;
        setAccount(identity);
        setProfile(settings);
      }).catch((failure) => {
        if (!controller.signal.aborted) setError(failure.message);
      });
    return () => controller.abort();
  }, [signedIn]);

  useEffect(() => {
    if (!date || signedIn === false) return;
    const controller = new AbortController();
    const suffix = "?" + new URLSearchParams({ date });
    Promise.all(["meals", "workouts", "weights", "weights/trend"].map((type) =>
      request(api + "/" + type + suffix, { signal: controller.signal })
    )).then(([meals, workouts, weights, weightTrend]) => {
      if (controller.signal.aborted) return;
      setLogs({ date, meals, workouts, weights, weightTrend });
      setSignedIn(true);
    }).catch((failure) => {
      if (controller.signal.aborted) return;
      if (failure.status === 401) {
        clearPrivateData();
        setSignedIn(false);
      } else setError(failure.message);
    });
    return () => controller.abort();
  }, [date, refresh, signedIn]);

  function clearPrivateData() {
    setLogs(null);
    setDraft(null);
    setName("");
    setKcal("");
    setAccount(null);
    setProfile(null);
    setInvite("");
    setNotice("");
    pending.current = {};
  }

  async function run(operation) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await operation();
    } catch (failure) {
      if (failure.status === 401) {
        setSignedIn(false);
        clearPrivateData();
      }
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  function submit(event, operation) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    run(() => operation(data, form));
  }

  async function save(kind, values) {
    const signature = JSON.stringify({ ...values, date });
    if (pending.current[kind]?.signature !== signature) {
      pending.current[kind] = { signature, id: crypto.randomUUID() };
    }
    await create(api + "/" + kind, { ...values, date, id: pending.current[kind].id });
    delete pending.current[kind];
    setRefresh((count) => count + 1);
  }

  function remove(kind, id) {
    run(async () => {
      await write(api + "/" + kind + "/" + id, { method: "DELETE" });
      setRefresh((count) => count + 1);
    });
  }

  const displayed = logs?.date === date ? logs : null;
  const total = displayed?.meals.reduce((sum, meal) => sum + Math.round(meal.kcal * 100), 0) ?? 0;
  return <main>
    <header><h1>NutriTrack AI</h1>{signedIn &&
      <button className="secondary" disabled={busy} onClick={() => run(async () => {
        await write("/logout");
        clearPrivateData();
        setSignedIn(false);
      })}>Sign out</button>}</header>
    {error && <p role="alert" className="notice">{error}</p>}
    {notice && <p role="status" className="notice">{notice}</p>}
    {signedIn === null && <button className="secondary" onClick={() => setRefresh((count) => count + 1)}>Reload logs</button>}
    {signedIn === false && <section className="card sign-in"><h2>{registering ? "Create pilot account" : "Pilot sign-in"}</h2>
      {registering ? <form onSubmit={(event) => submit(event, async (data) => {
        try {
          await create(api + "/auth/register", Object.fromEntries(data));
        } catch (failure) {
          if (failure.status === 400) throw new Error("Check the invitation code and password requirements.");
          if (failure.status === 409) throw new Error("This email already has a pilot account.");
          throw failure;
        }
        setRegistering(false);
        setNotice("Account created. Sign in with your email and password.");
      })}>
        <label>Email<input name="email" type="email" autoComplete="email" maxLength={254} required /></label>
        <label>Invitation code<input name="code" autoComplete="off" maxLength={64} required /></label>
        <label>Password<input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={72} required /></label>
        <button disabled={busy}>Create account</button>
      </form> : <form onSubmit={(event) => submit(event, async (data, form) => {
        form.reset();
        await write("/login", { body: new URLSearchParams(data) });
        setSignedIn(true);
      })}>
        <label>Username<input name="username" autoComplete="username" required /></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
        <button disabled={busy}>Sign in</button>
      </form>}
      <button className="secondary entry-toggle" disabled={busy} onClick={() => {
        setError("");
        setNotice("");
        setRegistering(!registering);
      }}>{registering ? "Back to sign-in" : "Sign up with invitation"}</button>
    </section>}
    {signedIn && <>
      {profile && <details className="card profile-card" open={!profile.displayName}>
        <summary>Profile and daily calorie target</summary>
        <form className="entry" onSubmit={(event) => submit(event, async (data) => {
          const target = String(data.get("dailyKcal"));
          const saved = await write(api + "/profile", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ displayName: data.get("displayName"), timeZone: data.get("timeZone"),
              dailyKcal: target ? Number(target) : null }),
          });
          setProfile(saved);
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
            setInvite((await write(api + "/invites")).code);
          })}>Generate one-time signup code</button>
          {invite && <label>Invitation code (expires in 24 hours)<input value={invite} readOnly /></label>}
        </div>}
      </details>}
      <label className="date">Log date<input type="date" value={date} required disabled={busy}
        onChange={(event) => setDate(event.target.value)} /></label>
      <div className="grid">
        <section className="card">
          <h2>Meals</h2>
          {displayed && <p className="metric">{new Intl.NumberFormat().format(total / 100)} kcal logged</p>}
          {displayed && profile?.dailyKcal && <p>{new Intl.NumberFormat().format(profile.dailyKcal - total / 100)} kcal remaining of {profile.dailyKcal}</p>}
          <form onSubmit={(event) => submit(event, async (data) => {
            const input = new FormData();
            const description = String(data.get("description")).trim();
            const photo = data.get("photo");
            if (!description && !photo?.size) throw new Error("Enter a meal description or choose a photo.");
            if (photo?.size > 8 * 1024 * 1024) throw new Error("Choose a photo smaller than 8 MB.");
            if (description) input.append("description", description);
            if (photo?.size) input.append("photo", photo);
            const result = await write(api + "/analyses", { body: input });
            setDraft(result);
            setName(result.name);
            setKcal(result.kcal ?? "");
          })}>
            <label>Describe a meal<textarea name="description" maxLength={500} rows={2} /></label>
            <label>Photo input<select value={captureType} onChange={(event) => setCaptureType(event.target.value)}>
              <option value="file">Choose photo</option><option value="camera">Use camera</option>
            </select></label>
            <label>Meal photo<input key={captureType} name="photo" type="file" accept="image/jpeg,image/png"
              capture={captureType === "camera" ? "environment" : undefined} /></label>
            <button className="secondary" disabled={busy}>Estimate meal</button>
          </form>
          {draft && <p className="notice" role="status">{draft.source === "mock" ? "Demo draft. Enter your own calorie estimate." :
            "AI estimate. Check the food and portion before saving."} {draft.notes}</p>}
          <form className="entry" onSubmit={(event) => submit(event, async () => {
            if (!name.trim()) throw new Error("Enter a food name.");
            await save("meals", { name, kcal: Number(kcal) });
            setName(""); setKcal(""); setDraft(null);
          })}>
            <label>Food<input required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} /></label>
            <label>Calories (kcal)<input required type="number" min="0" max="99999.99" step="0.01" value={kcal}
              onChange={(event) => setKcal(event.target.value)} /></label>
            <button disabled={busy || !date}>{draft ? "Confirm meal" : "Add meal"}</button>
          </form>
          <LogList records={displayed?.meals} kind="meals" busy={busy} remove={remove}
            describe={(meal) => meal.name + " · " + meal.kcal + " kcal"} />
        </section>
        <section className="card">
          <h2>Fitness</h2>
          <form onSubmit={(event) => submit(event, async (data, form) => {
            const activity = String(data.get("activity")).trim();
            if (!activity) throw new Error("Enter an activity name.");
            await save("workouts", { activity, minutes: Number(data.get("minutes")) });
            form.reset();
          })}>
            <label>Activity<input name="activity" required maxLength={100} /></label>
            <label>Duration (minutes)<input name="minutes" required type="number" min="1" max="1440" /></label>
            <button disabled={busy || !date}>Log workout</button>
          </form>
          <LogList records={displayed?.workouts} kind="workouts" busy={busy} remove={remove}
            describe={(workout) => workout.activity + " · " + workout.minutes + " min"} />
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
        </section>
      </div>
    </>}
  </main>;
}

function WeightTrend({ points }) {
  if (!points?.length) return null;
  const latest = points.at(-1);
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

function LogList({ records, kind, busy, remove, describe }) {
  if (!records?.length) return null;
  return <ul>{records.map((record) => <li key={record.id}>
    {describe(record)}
    <button className="secondary" aria-label={"Remove " + describe(record)} disabled={busy}
      onClick={() => remove(kind, record.id)}>Remove</button>
  </li>)}</ul>;
}

createRoot(document.getElementById("root")).render(<App />);
if ("serviceWorker" in navigator && window.isSecureContext) {
  navigator.serviceWorker.register("/sw.js").catch(() => {});
}
