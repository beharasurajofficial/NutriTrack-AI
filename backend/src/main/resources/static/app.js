const byId = (id) => document.getElementById(id);
const date = byId("date");
const status = byId("status");
const login = byId("login");
const tracker = byId("tracker");
let pendingMeal;
let loadSequence = 0;
const today = new Date();
date.value = new Date(today.getTime() - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10);

async function request(path, options = {}) {
  const response = await fetch(path, { cache: "no-store", ...options });
  if (!response.ok) {
    const message = response.status === 401 ? "Sign in to continue." : "The request could not be completed.";
    throw Object.assign(new Error(message), { status: response.status });
  }
  return response.status === 204 ? undefined : response.json();
}

async function write(path, options) {
  const token = await request("/api/v1/csrf");
  return request(path, {
    ...options,
    headers: { ...options.headers, [token.headerName]: token.token },
  });
}

function signedIn(active) {
  tracker.hidden = !active;
  login.hidden = active;
  if (!active) {
    byId("meals").replaceChildren();
    byId("total").textContent = "";
  }
}

async function loadMeals() {
  if (!date.value) return;
  const sequence = ++loadSequence;
  try {
    const meals = await request("/api/v1/meals?" + new URLSearchParams({ date: date.value }));
    if (sequence !== loadSequence) return;
    signedIn(true);
    const total = meals.reduce((sum, meal) => sum + Number(meal.kcal), 0);
    byId("total").textContent = new Intl.NumberFormat().format(total) + " kcal logged";
    const rows = meals.map((meal) => {
      const item = document.createElement("li");
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "Remove";
      remove.setAttribute("aria-label", "Remove " + meal.name);
      remove.onclick = () => run(remove, async () => {
        await write("/api/v1/meals/" + meal.id, { method: "DELETE" });
        await loadMeals();
      });
      item.append(meal.name + " · " + meal.kcal + " kcal", remove);
      return item;
    });
    byId("meals").replaceChildren(...rows);
  } catch (error) {
    if (sequence !== loadSequence) return;
    if (error.status === 401) signedIn(false);
    else status.textContent = error.message;
  }
}

async function run(button, operation) {
  button.disabled = true;
  status.textContent = "";
  try {
    await operation();
  } catch (error) {
    status.textContent = error.message;
    if (error.status === 401) signedIn(false);
  } finally {
    button.disabled = false;
  }
}

login.onsubmit = (event) => {
  event.preventDefault();
  run(event.submitter, async () => {
    const body = new URLSearchParams(new FormData(login));
    login.elements.password.value = "";
    await write("/login", { method: "POST", body });
    await loadMeals();
  });
};

byId("meal").onsubmit = (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  run(event.submitter, async () => {
    const values = new FormData(form);
    const draft = JSON.stringify({ date: date.value, name: values.get("name"), kcal: Number(values.get("kcal")) });
    if (pendingMeal?.draft !== draft) pendingMeal = { draft, id: crypto.randomUUID() };
    await write("/api/v1/meals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...JSON.parse(draft), id: pendingMeal.id }),
    });
    pendingMeal = undefined;
    form.reset();
    await loadMeals();
  });
};

byId("logout").onclick = (event) => run(event.currentTarget, async () => {
  await write("/logout", { method: "POST" });
  loadSequence++;
  pendingMeal = undefined;
  byId("meal").reset();
  signedIn(false);
});

date.onchange = loadMeals;
loadMeals();
