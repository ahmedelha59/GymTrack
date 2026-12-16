// GymTrack: meal ideas from the knowledge base (knowledge/05-nutrition.md: the Programme Expert's
// day of eating and the cutting recipes of Tarzan's ebook), described in our own words with
// rounded numbers. One tap logs one as a meal (lib/nutrition.ts); the numbers are a starting
// point to correct, not a label.
import type { Phase } from './nutrition.ts'

export type Slot = 'breakfast' | 'meal' | 'snack'
export interface MealIdea { id: string; fr: string; en: string; kcal: number; p: number; slot: Slot; for: Phase[] }

const ALL: Phase[] = ['bulk', 'cut', 'maintain']
const LEAN: Phase[] = ['cut', 'maintain']
const BIG: Phase[] = ['bulk', 'maintain']

export const MEAL_IDEAS: MealIdea[] = [
  { id: 'porridge-whey', fr: 'Porridge avoine, lait d’amande, whey, fraises', en: 'Oat porridge, almond milk, whey, strawberries', kcal: 530, p: 42, slot: 'breakfast', for: ALL },
  { id: 'pancakes-prot', fr: 'Pancakes avoine, banane, œufs et whey', en: 'Oat pancakes, banana, eggs and whey', kcal: 550, p: 40, slot: 'breakfast', for: ALL },
  { id: 'french-toast', fr: 'Pain perdu complet, blancs d’œufs, fruits rouges, skyr', en: 'Wholemeal French toast, egg whites, berries, skyr', kcal: 600, p: 45, slot: 'breakfast', for: ALL },
  { id: 'fromage-blanc-bowl', fr: 'Fromage blanc, whey, flocons d’avoine, amandes', en: 'Quark, whey, oats, almonds', kcal: 520, p: 50, slot: 'breakfast', for: ALL },
  { id: 'mass-shake', fr: 'Shake lait, whey, banane, avoine, beurre de cacahuète', en: 'Milk shake, whey, banana, oats, peanut butter', kcal: 850, p: 50, slot: 'breakfast', for: BIG },
  { id: 'rice-chicken', fr: 'Riz (150 g cru), 200 g de poulet, légumes verts, huile d’olive', en: 'Rice (150 g raw), 200 g chicken, greens, olive oil', kcal: 850, p: 60, slot: 'meal', for: BIG },
  { id: 'pasta-beef', fr: 'Pâtes (150 g crues), steak haché 5 %, sauce tomate', en: 'Pasta (150 g raw), 5% ground beef, tomato sauce', kcal: 900, p: 55, slot: 'meal', for: BIG },
  { id: 'salmon-potato', fr: 'Saumon, patate douce, brocolis', en: 'Salmon, sweet potato, broccoli', kcal: 650, p: 40, slot: 'meal', for: ALL },
  { id: 'chicken-wrap', fr: 'Wrap complet poulet, fromage frais allégé, avocat, épinards', en: 'Wholemeal wrap, chicken, light cream cheese, avocado, spinach', kcal: 480, p: 38, slot: 'meal', for: ALL },
  { id: 'tuna-wrap', fr: 'Wrap complet au thon et crudités', en: 'Wholemeal tuna wrap with raw veg', kcal: 400, p: 32, slot: 'meal', for: LEAN },
  { id: 'home-burger', fr: 'Burger maison pain complet, steak 5 %, fromage, ketchup allégé', en: 'Home burger, wholemeal bun, 5% beef, cheese, light ketchup', kcal: 500, p: 38, slot: 'meal', for: ALL },
  { id: 'cornflake-tenders', fr: 'Tenders de poulet panés aux corn flakes, au four', en: 'Oven chicken tenders in cornflake crumbs', kcal: 470, p: 54, slot: 'meal', for: ALL },
  { id: 'egg-omelette', fr: 'Omelette œufs et blancs, champignons, mozzarella', en: 'Egg and egg-white omelette, mushrooms, mozzarella', kcal: 340, p: 34, slot: 'meal', for: LEAN },
  { id: 'egg-muffins', fr: 'Muffins de blancs d’œufs, poivrons, épinards', en: 'Egg-white muffins, peppers, spinach', kcal: 270, p: 45, slot: 'meal', for: LEAN },
  { id: 'salmon-salad', fr: 'Salade mâche, saumon, champignons, feta', en: 'Lamb’s lettuce, salmon, mushrooms, feta salad', kcal: 490, p: 55, slot: 'meal', for: LEAN },
  { id: 'skyr-whey', fr: 'Skyr 0 %, whey, fruits rouges', en: 'Skyr, whey, berries', kcal: 360, p: 50, slot: 'snack', for: ALL },
  { id: 'protein-ice', fr: 'Glace protéinée : fruits surgelés, whey, lait d’amande', en: 'Protein ice cream: frozen fruit, whey, almond milk', kcal: 300, p: 32, slot: 'snack', for: LEAN },
  { id: 'iced-coffee', fr: 'Café glacé lait d’amande et whey', en: 'Iced coffee, almond milk and whey', kcal: 160, p: 26, slot: 'snack', for: LEAN },
  { id: 'green-smoothie', fr: 'Smoothie épinards, banane, whey', en: 'Spinach, banana and whey smoothie', kcal: 290, p: 27, slot: 'snack', for: ALL },
  { id: 'frozen-quark', fr: '« Chips » glacées de fromage blanc et fruits rouges', en: 'Frozen quark and berry bites', kcal: 270, p: 34, slot: 'snack', for: LEAN },
  { id: 'pb-toast', fr: 'Pain complet, beurre de cacahuète, banane', en: 'Wholemeal toast, peanut butter, banana', kcal: 450, p: 15, slot: 'snack', for: BIG },
]

/** The ideas for a phase, the ones that fit what is left of today's protein first. */
export function ideasFor(phase: Phase, proteinLeft: number | null = null): MealIdea[] {
  const list = MEAL_IDEAS.filter(m => m.for.includes(phase))
  if (proteinLeft == null || !(proteinLeft > 0)) return list
  // Protein per 100 kcal, highest first, when protein is what is short.
  return [...list].sort((a, b) => b.p / b.kcal - a.p / a.kcal)
}

export const ideaName = (m: MealIdea, lang = 'fr'): string => (String(lang).toLowerCase().startsWith('fr') ? m.fr : m.en)
