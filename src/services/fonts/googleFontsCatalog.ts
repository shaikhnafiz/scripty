export interface GoogleFontCatalogEntry {
  family: string;
  category: string;
  subsets: string[];
}

let catalogPromise: Promise<GoogleFontCatalogEntry[]> | null = null;
let cachedCatalog: GoogleFontCatalogEntry[] | null = null;

/** Lazily loads the bundled Google Fonts metadata catalog once and memoizes it. */
export async function loadGoogleFontsCatalog(): Promise<GoogleFontCatalogEntry[]> {
  if (cachedCatalog) return cachedCatalog;
  if (!catalogPromise) {
    catalogPromise = import('../../data/googleFontsCatalog.json').then((mod) => {
      const raw = (mod.default ?? mod) as GoogleFontCatalogEntry[];
      cachedCatalog = raw;
      return raw;
    });
  }
  return catalogPromise;
}

const SUBSET_LABELS: Record<string, string> = {
  bengali: 'Bengali',
  latin: 'Latin',
  'latin-ext': 'Latin Ext',
  devanagari: 'Devanagari',
  arabic: 'Arabic',
  cyrillic: 'Cyrillic',
  greek: 'Greek',
  hebrew: 'Hebrew',
  japanese: 'Japanese',
  korean: 'Korean',
  'chinese-simplified': 'Chinese',
  tamil: 'Tamil',
  telugu: 'Telugu',
  thai: 'Thai',
  vietnamese: 'Vietnamese',
};

export function formatFontSubsetsHint(subsets: string[] | undefined): string {
  if (!subsets || subsets.length === 0) return 'Google Font';
  const prioritized = ['bengali', 'latin', ...subsets.filter((s) => s !== 'bengali' && s !== 'latin')];
  const unique: string[] = [];
  for (const sub of prioritized) {
    if (!subsets.includes(sub)) continue;
    if (!unique.includes(sub)) unique.push(sub);
    if (unique.length >= 2) break;
  }
  const labels = unique.map((s) => SUBSET_LABELS[s] || s);
  if (subsets.length > unique.length) {
    labels.push(`+${subsets.length - unique.length}`);
  }
  return labels.join(' · ');
}
