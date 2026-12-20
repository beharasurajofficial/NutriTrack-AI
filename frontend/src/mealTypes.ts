import type { Food } from "./FoodCatalog";
export type MacroKey = "proteinG" | "carbsG" | "fatG";
type Source = "manual" | "mock" | "bedrock" | "barcode" | "catalog";
export interface Provenance {
  sourceKind?: Source; sourceRef?: string; portionGrams?: number;
}
export interface MealItem extends Partial<Record<MacroKey, string | number | null>> {
  name: string; kcal: string | number; grams?: string | number | null; sourceKind?: Source; sourceRef?: string;
}
export interface MealDraft extends Provenance, Partial<Record<MacroKey, number | null>> {
  name: string; kcal?: number | null; source?: Source; notes?: string;
  items?: MealItem[]; modelId?: string; promptVersion?: string; gramsMin?: number | null; gramsMax?: number | null;
  mealType?: string; mealTime?: string; analysisJobId?: string; photoAvailable?: boolean;
  ingredients?: string[]; cookingMethod?: string; catalogMatch?: Food;
}
export interface MealRecord extends MealDraft { id: string; date: string; kcal: number; }
