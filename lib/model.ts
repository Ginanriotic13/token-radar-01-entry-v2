// Deterministic radar model for the sealed DefiLlama snapshot.

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface ModelConstants {
  base_multiple: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
}

export const MODEL: ModelConstants = {
  base_multiple: 0.25,
  growth_weight: 0.25,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.65,
  maturity_range: 0.35,
  maturity_days: 730,
  unknown_age_days: 365,
};

export const MODEL_VERSION = 'radar-2';

export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'no-token-data-recorded';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    base_multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  farm_steps: string[];
}

export interface RecordedTokenRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  protocol_count: number;
  watchlist_size: number;
  watchlist_slugs: string[];
  board_size: number;
  early_size: number;
  token_recorded_size: number;
  rows: RadarRow[];
  recorded_tokens: RecordedTokenRow[];
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const MAX_IMPLIED_VALUE_USD = 100_000_000_000_000;
const VERSIONED = /\s(?:V\d+(?:\.\d+)?|v\d+(?:\.\d+)?|\d+\.\d+)$/;
const WRAPPED_OR_STAKED = /\b(?:wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIX = /^(?:Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)(?:\b|[-\s])/i;
const EXCLUDED_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

export const MODEL_FORMULA =
  'round(TVL x 0.25 x (1 + clamp(7d change, -60%, 120%) / 100 x 0.25) x (0.65 + min(age, 730d) / 730d x 0.35))';

function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value;
}

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (!isValidDate(asOf) || listedAt === null || !isValidDate(listedAt)) return null;
  const age = Math.floor((Date.parse(`${asOf}T00:00:00Z`) - Date.parse(`${listedAt}T00:00:00Z`)) / DAY_MS);
  return Math.max(0, age);
}

export function isPreToken(protocol: SnapshotProtocol): boolean {
  return protocol.mcap_usd === null && protocol.gecko_id === null && protocol.symbol === null;
}

export function isRankable(protocol: SnapshotProtocol): boolean {
  return (
    isPreToken(protocol) &&
    !EXCLUDED_CATEGORIES.has(protocol.category ?? '') &&
    !VERSIONED.test(protocol.name) &&
    !WRAPPED_OR_STAKED.test(protocol.name) &&
    !EXCHANGE_PREFIX.test(protocol.name)
  );
}

export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  model: ModelConstants = MODEL,
): { implied: number; growthPct: number; growthMult: number; maturityMult: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = protocol.change_7d ?? 0;
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult =
    model.maturity_floor +
    (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const estimate = protocol.tvl_usd * model.base_multiple * growthMult * maturityMult;
  const implied = Math.min(MAX_IMPLIED_VALUE_USD, Math.max(1, Math.round(estimate)));
  return { implied, growthPct, growthMult, maturityMult, age };
}

function chainOf(protocol: SnapshotProtocol): string {
  return protocol.chains[0] ?? 'the listed chain';
}

function activityFor(protocol: SnapshotProtocol): string {
  const category = (protocol.category ?? '').toLowerCase();
  if (category.includes('lend') || category.includes('cdp') || category.includes('collateral')) {
    return 'a supported supply or lending action';
  }
  if (category.includes('dex') || category.includes('yield') || category.includes('farm')) {
    return 'a normal swap or small liquidity position';
  }
  if (category.includes('bridge')) return 'a small transfer with an explicitly supported asset';
  if (category.includes('restak') || category.includes('staking')) return 'a supported staking action';
  if (category.includes('derivative') || category.includes('perpetual')) {
    return 'a small, fully understood derivatives position';
  }
  if (category.includes('prediction')) return 'a small position in a market you understand';
  if (category.includes('curator') || category.includes('allocator')) return 'a supported vault deposit';
  if (category.includes('stable')) return 'a documented stable-asset action';
  if (category.includes('rwa')) return 'a documented asset action after checking eligibility';
  if (category.includes('insurance')) return 'a documented coverage quote, without buying unnecessary cover';
  return 'one ordinary feature documented by the protocol';
}

export function farmSteps(protocol: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(protocol);
  const category = protocol.category ?? 'unclassified';
  const activity = activityFor(protocol);
  const reviewDays = age !== null && age < 180 ? 14 : 30;
  return [
    {
      text: `Find ${protocol.name}'s canonical documentation and confirm that ${chain} is a supported network; the index label is a lead, not verification.`,
      cost: 'No wallet connection or transaction required.',
      time: '5 minutes',
    },
    {
      text: `Check the current ${category} documentation and public campaign terms; this snapshot contains no points, eligibility or launch announcement.`,
      cost: '$0 to review; do not pay for access to a campaign.',
      time: '5 minutes',
    },
    {
      text: `For the listed ${category} category, look for ${activity} and use it only if the official docs confirm the feature and its risks.`,
      cost: 'No cost to compare options; note any displayed protocol fee.',
      time: '5-10 minutes',
    },
    {
      text: `If you proceed, test one genuine low-value action; verify the asset, network, recipient and transaction fee in your wallet before signing.`,
      cost: 'Optional pilot up to $25 exposure, plus the exact fee shown at signing; funds can be lost.',
      time: '10-15 minutes',
    },
    {
      text: 'Record the transaction ID, date, asset, fee and exposure; avoid wash volume, duplicate wallets or activity done only to inflate a score.',
      cost: '$0 for a manual log; transaction fees vary by network.',
      time: '3 minutes after each action',
    },
    {
      text: `Review the position after ${reviewDays} days and continue only if it still suits your risk limits; claim only rewards announced in official documentation.`,
      cost: 'Capital remains at risk; any claim fee must be checked before approval.',
      time: `${reviewDays} days to the review; about 5 minutes to check`,
    },
  ];
}

export function stepText(step: FarmStep): string {
  let text = `${step.text} Cost: ${step.cost} Time: ${step.time}.`;
  if (text.length > 600) text = `${text.slice(0, 596)}...`;
  if (text.trim().length < 20) text = `${text} Check the current official documentation before acting.`;
  return text;
}

function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((protocol) => [protocol.slug, protocol]));
}

export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const selected = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const protocol = index.get(slug);
    if (protocol) selected.set(slug, protocol);
  }

  for (const protocol of snapshot.protocols) {
    if (protocol.tvl_usd < snapshot.floor_usd && isRankable(protocol)) {
      selected.set(protocol.slug, protocol);
    }
  }

  const scored = [...selected.values()].map((protocol) => {
    const values = impliedValue(protocol, snapshot.as_of, model);
    return { protocol, ...values };
  });
  scored.sort(
    (a, b) =>
      b.implied - a.implied ||
      b.protocol.tvl_usd - a.protocol.tvl_usd ||
      (a.protocol.slug < b.protocol.slug ? -1 : a.protocol.slug > b.protocol.slug ? 1 : 0),
  );

  return scored.map(({ protocol, implied, growthPct, growthMult, maturityMult, age }, index) => ({
    rank: index + 1,
    slug: protocol.slug,
    name: protocol.name,
    category: protocol.category,
    chains: protocol.chains,
    tvl_usd: protocol.tvl_usd,
    change_7d: protocol.change_7d,
    mcap_usd: protocol.mcap_usd,
    listed_at: protocol.listed_at,
    gecko_id: protocol.gecko_id,
    symbol: protocol.symbol,
    token_status: 'no-token-data-recorded',
    age_days: age,
    implied_value_usd: implied,
    model: {
      base_multiple: model.base_multiple,
      growth_pct: growthPct,
      growth_multiplier: round4(growthMult),
      maturity_multiplier: round4(maturityMult),
      age_days: age,
    },
    farm_steps: farmSteps(protocol, age).map(stepText),
  }));
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

export function recordedTokenRows(snapshot: Snapshot): RecordedTokenRow[] {
  return snapshot.protocols
    .filter((protocol) => !isPreToken(protocol))
    .sort(
      (a, b) =>
        (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) ||
        b.tvl_usd - a.tvl_usd ||
        (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0),
    )
    .map((protocol) => ({
      slug: protocol.slug,
      name: protocol.name,
      category: protocol.category,
      chains: protocol.chains,
      tvl_usd: protocol.tvl_usd,
      mcap_usd: protocol.mcap_usd,
      change_7d: protocol.change_7d,
      listed_at: protocol.listed_at,
      age_days: ageDays(snapshot.as_of, protocol.listed_at),
      gecko_id: protocol.gecko_id,
      symbol: protocol.symbol,
    }));
}

function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    farm_steps: row.farm_steps,
  };
}

export function buildRadar(
  snapshot: Snapshot,
  model: ModelConstants = MODEL,
): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const recordedTokens = recordedTokenRows(snapshot);
  const watchlist = new Set(snapshot.watchlist);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    protocol_count: snapshot.protocols.length,
    watchlist_size: snapshot.watchlist.length,
    watchlist_slugs: snapshot.watchlist.slice(),
    board_size: board.length,
    early_size: board.filter((row) => !watchlist.has(row.slug)).length,
    token_recorded_size: recordedTokens.length,
    rows: board.map(radarRow),
    recorded_tokens: recordedTokens,
  };
  return { board, radar };
}

function finiteOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new SnapshotError('snapshot.json is not a JSON object');
  }
  const object = raw as Record<string, unknown>;
  if (typeof object.as_of !== 'string' || !isValidDate(object.as_of)) {
    throw new SnapshotError('snapshot.json has no valid as_of date');
  }
  if (typeof object.source !== 'string' || object.source.length === 0) {
    throw new SnapshotError('snapshot.json has no source');
  }
  if (
    typeof object.floor_usd !== 'number' ||
    !Number.isSafeInteger(object.floor_usd) ||
    object.floor_usd <= 0
  ) {
    throw new SnapshotError('snapshot.json has no valid floor_usd');
  }
  if (!Array.isArray(object.protocols)) {
    throw new SnapshotError('snapshot.json has no protocols array');
  }
  if (!Array.isArray(object.watchlist) || object.watchlist.some((slug) => typeof slug !== 'string')) {
    throw new SnapshotError('snapshot.json has no watchlist of slugs');
  }

  const protocols = object.protocols.map((entry, index): SnapshotProtocol => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      throw new SnapshotError(`snapshot.json protocol ${index} is not an object`);
    }
    const protocol = entry as Record<string, unknown>;
    if (
      typeof protocol.slug !== 'string' ||
      protocol.slug.length === 0 ||
      /\s/.test(protocol.slug) ||
      typeof protocol.name !== 'string' ||
      protocol.name.trim().length === 0 ||
      typeof protocol.tvl_usd !== 'number' ||
      !Number.isSafeInteger(protocol.tvl_usd) ||
      protocol.tvl_usd <= 0
    ) {
      throw new SnapshotError(`snapshot.json protocol ${index} lacks a valid slug, name or TVL`);
    }
    if (protocol.listed_at !== null && (typeof protocol.listed_at !== 'string' || !isValidDate(protocol.listed_at))) {
      throw new SnapshotError(`snapshot.json protocol ${index} has an invalid listed_at date`);
    }
    return {
      slug: protocol.slug,
      name: protocol.name,
      category: typeof protocol.category === 'string' ? protocol.category : null,
      chains: Array.isArray(protocol.chains)
        ? protocol.chains.filter((chain): chain is string => typeof chain === 'string')
        : [],
      tvl_usd: protocol.tvl_usd,
      change_7d: finiteOrNull(protocol.change_7d),
      mcap_usd: finiteOrNull(protocol.mcap_usd),
      listed_at: typeof protocol.listed_at === 'string' ? protocol.listed_at : null,
      gecko_id: typeof protocol.gecko_id === 'string' ? protocol.gecko_id : null,
      symbol: typeof protocol.symbol === 'string' ? protocol.symbol : null,
    };
  });
  const slugs = new Set<string>();
  for (const protocol of protocols) {
    if (slugs.has(protocol.slug)) throw new SnapshotError(`snapshot.json repeats protocol slug ${protocol.slug}`);
    slugs.add(protocol.slug);
  }
  const watchlist = object.watchlist as string[];
  const missing = watchlist.filter((slug) => !slugs.has(slug));
  if (missing.length > 0) throw new SnapshotError(`watchlist names unknown protocol ${missing[0]}`);
  return {
    as_of: object.as_of,
    source: object.source,
    floor_usd: object.floor_usd,
    protocols,
    watchlist,
  };
}

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4_000) return `board has ${board.length} rows; expected 100 to 4,000`;
  const slugs = new Set<string>();
  const ranks = new Set<number>();
  for (const row of board) {
    if (slugs.has(row.slug)) return `board repeats slug ${row.slug}`;
    slugs.add(row.slug);
    if (
      !snapshot.protocols.some((protocol) => protocol.slug === row.slug) ||
      row.name.trim().length === 0 ||
      !Number.isSafeInteger(row.rank) ||
      row.rank <= 0 ||
      !Number.isSafeInteger(row.implied_value_usd) ||
      row.implied_value_usd <= 0 ||
      row.implied_value_usd > MAX_IMPLIED_VALUE_USD
    ) {
      return `${row.slug} has an invalid board row`;
    }
    if (ranks.has(row.rank)) return `rank ${row.rank} is repeated`;
    ranks.add(row.rank);
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) {
      return `${row.slug} has ${row.farm_steps.length} farm steps`;
    }
    for (const step of row.farm_steps) {
      if (step.trim().length < 20 || step.trim().length > 600) {
        return `${row.slug} has a farm step of ${step.trim().length} characters`;
      }
    }
  }
  for (let rank = 1; rank <= board.length; rank++) {
    if (!ranks.has(rank)) return `rank ${rank} is missing`;
  }
  const ordered = board.slice().sort((a, b) => a.rank - b.rank);
  for (let index = 1; index < ordered.length; index++) {
    if (ordered[index]!.implied_value_usd > ordered[index - 1]!.implied_value_usd) {
      return `rank ${index + 1} rises in implied value`;
    }
  }
  if (ordered.length > 1 && ordered[0]!.implied_value_usd === ordered[ordered.length - 1]!.implied_value_usd) {
    return 'all rows have the same implied value';
  }
  const missing = snapshot.watchlist.filter((slug) => !slugs.has(slug));
  if (missing.length > 0) return `board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  return null;
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
