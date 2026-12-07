import type { HouseholdProfile } from '../types/profiles';
import type { ChoreEngineSnapshot } from '../types/chores';
import type { MealPlannerSnapshot } from '../types/meals';
import type { KanbanEngineSnapshot } from '../types/kanban';
import type { RoutinesSnapshot } from '../types/phase2Widgets';
import { sanitizeExternalHttpUrl } from './urlSecurity';
import { isSafeVaultMediaDataUrl } from './localMediaVault';
import { resolveRoutineItems } from './routinesEngine';

function isRecord(value: unknown): value is Record<string, any> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function hasStringKey(value: unknown, key = 'id'): value is Record<string, any> {
  return isRecord(value) && typeof value[key] === 'string' && value[key].trim().length > 0;
}

/**
 * Allows only `https://`, `http://`, or bounded raster `data:image/*` URLs (rejecting SVG/HTML/JS
 * data URLs and oversized blobs) for untrusted user-supplied avatars, recipes, rewards, and trophies.
 */
export function sanitizeSnapshotImageUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (/^data:/i.test(trimmed)) {
    return isSafeVaultMediaDataUrl(trimmed) ? trimmed : undefined;
  }
  return sanitizeExternalHttpUrl(trimmed) ?? undefined;
}

export function sanitizeHouseholdProfilesSnapshot(raw: unknown): HouseholdProfile[] {
  if (!Array.isArray(raw)) return [];
  const out: HouseholdProfile[] = [];
  for (const entry of raw) {
    if (!hasStringKey(entry, 'id')) continue;
    const name = typeof entry.name === 'string' && entry.name.trim() ? entry.name.trim() : 'Member';
    const role = entry.role === 'parent' ? 'parent' : 'kid';
    const avatarDataUrl = sanitizeSnapshotImageUrl(entry.avatarDataUrl);
    const cleaned: HouseholdProfile = {
      ...(entry as HouseholdProfile),
      id: entry.id.trim(),
      name,
      role,
      color: typeof entry.color === 'string' && entry.color.trim() ? entry.color.trim() : '#6B8E7B',
      ...(avatarDataUrl ? { avatarDataUrl } : { avatarDataUrl: undefined }),
    };
    out.push(cleaned);
  }
  return out;
}

export function sanitizeChoreEngineSnapshot(raw: unknown): ChoreEngineSnapshot | null {
  if (!isRecord(raw) || raw.id !== 'household_chores') return null;
  const rawRewards = Array.isArray(raw.rewards) ? raw.rewards : [];
  const rawTrophies = Array.isArray(raw.trophies) ? raw.trophies : [];
  return {
    ...(raw as ChoreEngineSnapshot),
    id: 'household_chores',
    profiles: Array.isArray(raw.profiles)
      ? (raw.profiles.filter((p) => hasStringKey(p, 'id')) as ChoreEngineSnapshot['profiles'])
      : [],
    templates: Array.isArray(raw.templates)
      ? (raw.templates.filter((t) => hasStringKey(t, 'id')) as ChoreEngineSnapshot['templates'])
      : [],
    instances: Array.isArray(raw.instances)
      ? (raw.instances.filter((i) => hasStringKey(i, 'instanceId')) as ChoreEngineSnapshot['instances'])
      : [],
    rewards: rawRewards
      .filter((r) => hasStringKey(r, 'id'))
      .map((r: any) => ({
        ...r,
        imageUrl: sanitizeSnapshotImageUrl(r.imageUrl),
        url: typeof r.url === 'string' ? sanitizeExternalHttpUrl(r.url) ?? undefined : undefined,
      })) as ChoreEngineSnapshot['rewards'],
    trophies: rawTrophies
      .filter((t) => hasStringKey(t, 'id'))
      .map((t: any) => ({
        ...t,
        imageUrl: sanitizeSnapshotImageUrl(t.imageUrl),
      })) as ChoreEngineSnapshot['trophies'],
    ledger: Array.isArray(raw.ledger)
      ? (raw.ledger.filter((l) => hasStringKey(l, 'id')) as ChoreEngineSnapshot['ledger'])
      : [],
    householdSettings: isRecord(raw.householdSettings)
      ? (raw.householdSettings as ChoreEngineSnapshot['householdSettings'])
      : ({} as ChoreEngineSnapshot['householdSettings']),
    updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : new Date().toISOString(),
  };
}

export function sanitizeMealPlannerSnapshot(raw: unknown): MealPlannerSnapshot | null {
  if (!isRecord(raw) || raw.id !== 'household_meals') return null;
  const rawRecipes = Array.isArray(raw.recipes) ? raw.recipes : [];
  return {
    ...(raw as MealPlannerSnapshot),
    id: 'household_meals',
    recipes: rawRecipes
      .filter((r) => hasStringKey(r, 'id'))
      .map((recipe: any) => ({
        ...recipe,
        imageUrl: sanitizeSnapshotImageUrl(recipe.imageUrl),
        sourceUrl:
          typeof recipe.sourceUrl === 'string'
            ? sanitizeExternalHttpUrl(recipe.sourceUrl) ?? undefined
            : undefined,
      })) as MealPlannerSnapshot['recipes'],
    scheduledMeals: Array.isArray(raw.scheduledMeals)
      ? (raw.scheduledMeals.filter((m) => hasStringKey(m, 'id')) as MealPlannerSnapshot['scheduledMeals'])
      : [],
    shoppingItems: Array.isArray(raw.shoppingItems)
      ? (raw.shoppingItems.filter((i) => hasStringKey(i, 'id')) as MealPlannerSnapshot['shoppingItems'])
      : [],
    staples: Array.isArray(raw.staples)
      ? (raw.staples.filter((s) => hasStringKey(s, 'id')) as MealPlannerSnapshot['staples'])
      : [],
    updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : new Date().toISOString(),
  };
}

export function sanitizeKanbanEngineSnapshot(raw: unknown): KanbanEngineSnapshot | null {
  if (!isRecord(raw) || raw.id !== 'household_kanban') return null;
  return {
    ...(raw as KanbanEngineSnapshot),
    id: 'household_kanban',
    boards: Array.isArray(raw.boards)
      ? (raw.boards.filter((b) => hasStringKey(b, 'id')) as KanbanEngineSnapshot['boards'])
      : [],
    cards: Array.isArray(raw.cards)
      ? (raw.cards.filter((c) => hasStringKey(c, 'id')) as KanbanEngineSnapshot['cards'])
      : [],
    updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : new Date().toISOString(),
  };
}

export function sanitizeRoutinesSnapshot(raw: unknown): RoutinesSnapshot | null {
  if (!isRecord(raw) || raw.id !== 'household_routines') return null;
  return {
    ...(raw as RoutinesSnapshot),
    id: 'household_routines',
    items: resolveRoutineItems(Array.isArray(raw.items) ? raw.items : []),
    deletedRoutineIds: Array.isArray(raw.deletedRoutineIds)
      ? raw.deletedRoutineIds.filter((id: unknown): id is string => typeof id === 'string')
      : [],
    updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : new Date().toISOString(),
  };
}
