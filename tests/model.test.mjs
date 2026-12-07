import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ageDays,
  boardIssue,
  buildRadar,
  farmSteps,
  impliedValue,
  isRankable,
  parseSnapshot,
  stepText,
} from '../lib/model.ts';

function protocol(index, tvl, category = 'Lending') {
  return {
    slug: `protocol-${index}`,
    name: `Protocol ${index}`,
    category,
    chains: ['Ethereum'],
    tvl_usd: tvl,
    change_7d: index % 2 === 0 ? 8 : -4,
    mcap_usd: null,
    listed_at: '2025-01-01',
    gecko_id: null,
    symbol: null,
  };
}

function snapshotFixture() {
  const protocols = [];
  for (let index = 0; index < 40; index++) {
    protocols.push(protocol(index, 60_000_000 + index * 1_000_000));
  }
  for (let index = 40; index < 110; index++) {
    protocols.push(protocol(index, 10_000_000 + index * 100_000));
  }
  protocols[109] = { ...protocols[109], mcap_usd: 2_000_000, gecko_id: 'test-token', symbol: 'TST' };
  return {
    as_of: '2026-11-14',
    source: 'fixture',
    floor_usd: 50_000_000,
    protocols,
    watchlist: protocols.slice(0, 40).map((entry) => entry.slug),
  };
}

test('age and implied value use the snapshot dates, growth and TVL', () => {
  assert.equal(ageDays('2026-01-11', '2026-01-01'), 10);
  assert.equal(ageDays('2026-01-01', '2026-01-11'), 0);
  assert.equal(ageDays('2026-01-01', null), null);

  const base = protocol(1, 100_000_000);
  const neutral = impliedValue({ ...base, change_7d: null }, '2026-01-01');
  const growing = impliedValue({ ...base, change_7d: 40 }, '2026-01-01');
  const established = impliedValue({ ...base, listed_at: '2022-01-01' }, '2026-01-01');
  assert.equal(neutral.growthPct, 0);
  assert.ok(growing.implied > neutral.implied);
  assert.equal(established.maturityMult, 1);
});

test('early selection excludes token records and known wrapped, staked and bridge products', () => {
  const base = protocol(1, 10_000_000);
  assert.equal(isRankable(base), true);
  assert.equal(isRankable({ ...base, symbol: 'ABC' }), false);
  assert.equal(isRankable({ ...base, name: 'Wrapped Protocol' }), false);
  assert.equal(isRankable({ ...base, category: 'Canonical Bridge' }), false);
  assert.equal(isRankable({ ...base, name: 'Protocol V2' }), false);
});

test('board ranks every selected candidate, covers watchlist and gives each a usable plan', () => {
  const snapshot = snapshotFixture();
  const { board, radar } = buildRadar(snapshot);
  assert.equal(board.length, 109);
  assert.equal(boardIssue(board, snapshot), null);
  assert.equal(radar.recorded_tokens.length, 1);
  assert.equal(radar.watchlist_slugs.length, snapshot.watchlist.length);
  assert.ok(radar.watchlist_slugs.every((slug) => board.some((row) => row.slug === slug)));
  assert.deepEqual(
    board.map((row) => row.rank),
    Array.from({ length: board.length }, (_, index) => index + 1),
  );
  assert.ok(board.every((row) => row.farm_steps.length === 6));
  assert.ok(board.every((row) => row.farm_steps.every((step) => step.trim().length >= 20 && step.trim().length <= 600)));
  assert.ok(board.every((row) => row.farm_steps.every((step) => step.includes('Cost:') && step.includes('Time:'))));
  assert.ok(board.every((row, index) => index === 0 || row.implied_value_usd <= board[index - 1].implied_value_usd));
});

test('farm plan wording remains conditional and avoids promising a token reward', () => {
  const plan = farmSteps(protocol(1, 25_000_000), 90).map(stepText).join(' ');
  assert.match(plan, /only if the official docs confirm/i);
  assert.match(plan, /up to \$25 exposure/i);
  assert.match(plan, /no points, eligibility or launch announcement/i);
  assert.doesNotMatch(plan, /guaranteed airdrop/i);
});

test('snapshot parser rejects duplicate slugs', () => {
  const data = snapshotFixture();
  data.protocols[1] = { ...data.protocols[1], slug: data.protocols[0].slug };
  assert.throws(() => parseSnapshot(JSON.stringify(data)), /repeats protocol slug/);
});
