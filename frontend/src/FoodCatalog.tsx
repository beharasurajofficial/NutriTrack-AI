import React, { useState } from "react";
import { request } from "./api";

export interface Food {
  fdcId: number; name: string; preparation: string; sourceRevision: string;
  kcalPer100: number | null; proteinPer100: number | null; carbsPer100: number | null; fatPer100: number | null;
}
interface CatalogResult { foods: Food[]; liveAvailable: boolean }
interface CatalogDraft {
  name: string; kcal: number | null; proteinG: number | null; carbsG: number | null; fatG: number | null;
  source: "catalog"; sourceRef: string; portionGrams: number; notes: string;
}
export function FoodCatalog({ disabled, onDraft, onSessionExpired }: {
  disabled: boolean; onDraft: (draft: CatalogDraft) => void; onSessionExpired: (message: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [live, setLive] = useState(false);
  const [result, setResult] = useState<CatalogResult | null>(null);
  const [selected, setSelected] = useState<Food | null>(null);
  const [grams, setGrams] = useState("100");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function search(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setSelected(null);
    try {
      const next = await request<CatalogResult>("/api/v1/foods/catalog?" + new URLSearchParams({ q: query, live: String(live) }));
      setResult(next);
    } catch (failure) {
      if (failure instanceof Error && 'status' in failure && failure.status === 401) onSessionExpired(failure.message);
      else setError("Food search unavailable. Try the local catalog or enter your meal manually.");
    } finally {
      setBusy(false);
    }
  }

  function useSelection(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const portion = (value: number | null) => value == null ? null : Number((value * Number(grams) / 100).toFixed(2));
    onDraft({
      name: selected.name.slice(0, 120), kcal: portion(selected.kcalPer100),
      proteinG: portion(selected.proteinPer100), carbsG: portion(selected.carbsPer100),
      fatG: portion(selected.fatPer100), source: "catalog", sourceRef: "USDA FDC " + selected.fdcId, portionGrams: Number(grams),
      notes: selected.preparation + ". Check your recipe and confirm the portion.",
    });
  }

  return <details className="entry">
    <summary>Search nutrition catalog</summary>
    <form className="entry" onSubmit={search}>
      <label>Food name<input maxLength={80} value={query} onChange={event => setQuery(event.target.value)} /></label>
      <label>Catalog<select value={live ? "usda" : "local"} onChange={event => setLive(event.target.value === "usda")}>
        <option value="local">Indian staples and reference foods</option>
        {result?.liveAvailable && <option value="usda">USDA FoodData Central</option>}
      </select></label>
      <button className="secondary" disabled={busy || disabled}>Search food catalog</button>
    </form>
    {error && <p role="alert">{error}</p>}
    {result && <>
      {!result.foods.length && <p>No matching foods.</p>}
      {result.foods.map(food => <button key={food.fdcId} type="button" className="secondary"
        disabled={busy || disabled} onClick={() => setSelected(food)}>{food.name} · {food.preparation}</button>)}
    </>}
    {selected && <form className="entry" onSubmit={useSelection}>
      <strong>{selected.name}</strong>
      <p>Per 100 g: {selected.kcalPer100 ?? "—"} kcal, {selected.proteinPer100 ?? "—"} g protein,
        {" "}{selected.carbsPer100 ?? "—"} g carbs, {selected.fatPer100 ?? "—"} g fat.</p>
      <p><a href={"https://fdc.nal.usda.gov/food-details/" + selected.fdcId + "/nutrients"}>{selected.sourceRevision}</a></p>
      <label>Portion (g)<input type="number" min="0.01" max="9999" step="0.01" required
        value={grams} onChange={event => setGrams(event.target.value)} /></label>
      <button disabled={disabled}>Use catalog food in meal draft</button>
    </form>}
  </details>;
}
