(function () {
  'use strict';

  var DATA = window.RADAR;
  var app = document.getElementById('board');
  var watchlist = DATA ? new Set(DATA.watchlist_slugs) : new Set();
  var state = {
    tab: 'radar',
    query: '',
    category: 'all',
    chain: 'all',
    source: 'all',
    sort: 'implied',
    direction: -1,
    selected: null
  };
  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (key) {
        var value = attrs[key];
        if (key === 'text') node.textContent = value;
        else if (key === 'class') node.className = value;
        else if (key.slice(0, 2) === 'on') node.addEventListener(key.slice(2), value);
        else if (value !== null && value !== undefined) node.setAttribute(key, value);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (item) { if (item) node.appendChild(item); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  function formatUsd(value) {
    if (value === null || value === undefined || !Number.isFinite(value)) return 'Not reported';
    var amount = Math.abs(value);
    if (amount >= 1e9) return '$' + (value / 1e9).toFixed(2) + 'B';
    if (amount >= 1e6) return '$' + (value / 1e6).toFixed(1) + 'M';
    if (amount >= 1e3) return '$' + Math.round(value / 1e3) + 'K';
    return usd.format(value);
  }

  function formatChange(value) {
    if (value === null || value === undefined) return 'Not reported';
    return (value > 0 ? '+' : '') + value.toFixed(1) + '%';
  }

  function formatAge(days) {
    if (days === null || days === undefined) return 'Unknown';
    if (days >= 365) return (days / 365).toFixed(1) + ' years';
    return Math.max(0, days) + ' days';
  }

  function protocolRows() {
    return state.tab === 'radar' ? DATA.rows : DATA.recorded_tokens;
  }

  function uniqueValues(rows, field) {
    return Array.from(new Set(rows.map(function (row) { return row[field]; }).filter(Boolean))).sort();
  }

  function setSelectOptions(select, label, values, selected) {
    select.replaceChildren(el('option', { value: 'all', text: label }));
    values.forEach(function (value) {
      select.appendChild(el('option', { value: value, text: value, selected: value === selected ? 'selected' : null }));
    });
  }

  function filteredRows() {
    var query = state.query.trim().toLowerCase();
    return protocolRows().filter(function (row) {
      if (state.category !== 'all' && row.category !== state.category) return false;
      if (state.chain !== 'all' && !(row.chains || []).includes(state.chain)) return false;
      if (state.tab === 'radar' && state.source !== 'all') {
        var onWatchlist = watchlist.has(row.slug);
        if (state.source === 'watchlist' && !onWatchlist) return false;
        if (state.source === 'early' && onWatchlist) return false;
      }
      if (!query) return true;
      return [row.name, row.slug, row.category, (row.chains || []).join(' '), row.symbol, row.gecko_id]
        .join(' ')
        .toLowerCase()
        .includes(query);
    });
  }

  function sortedRows(rows) {
    var key = state.sort;
    return rows.slice().sort(function (a, b) {
      var left;
      var right;
      if (key === 'name') {
        left = a.name.toLowerCase();
        right = b.name.toLowerCase();
      } else if (key === 'tvl') {
        left = a.tvl_usd;
        right = b.tvl_usd;
      } else if (key === 'growth') {
        left = a.change_7d === null ? -Infinity : a.change_7d;
        right = b.change_7d === null ? -Infinity : b.change_7d;
      } else if (key === 'rank') {
        left = a.rank;
        right = b.rank;
      } else if (key === 'age') {
        left = a.age_days === null ? -Infinity : a.age_days;
        right = b.age_days === null ? -Infinity : b.age_days;
      } else if (key === 'market_cap') {
        left = a.mcap_usd === null ? -Infinity : a.mcap_usd;
        right = b.mcap_usd === null ? -Infinity : b.mcap_usd;
      } else {
        left = state.tab === 'radar' ? a.implied_value_usd : (a.mcap_usd ?? 0);
        right = state.tab === 'radar' ? b.implied_value_usd : (b.mcap_usd ?? 0);
      }
      if (left < right) return -state.direction;
      if (left > right) return state.direction;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function sortButton(label, key) {
    var active = state.sort === key;
    var suffix = active ? (state.direction < 0 ? ' ↓' : ' ↑') : '';
    return el('button', {
      class: 'sort-button',
      type: 'button',
      'aria-label': 'Sort by ' + label,
      'aria-pressed': active ? 'true' : 'false',
      onclick: function () {
        if (state.sort === key) state.direction *= -1;
        else {
          state.sort = key;
          state.direction = -1;
        }
        render();
      }
    }, label + suffix);
  }

  function header() {
    return el('header', { class: 'topbar' },
      el('a', { class: 'brand', href: '#top', 'aria-label': 'Token Radar home' },
        el('span', { class: 'brand-mark', 'aria-hidden': 'true' }, 'R'),
        el('span', { class: 'brand-copy' },
          el('strong', { text: 'RADAR / 01' }),
          el('small', { text: 'Token launch research' })
        )
      ),
      el('div', { class: 'snapshot-stamp' },
        el('span', { class: 'pulse', 'aria-hidden': 'true' }),
        el('span', { text: 'SEALED SNAPSHOT' }),
        el('time', { datetime: DATA.as_of, text: DATA.as_of })
      )
    );
  }

  function hero() {
    return el('section', { class: 'hero' },
      el('div', { class: 'hero-copy' },
        el('p', { class: 'eyebrow' }, 'PRE-TOKEN OPPORTUNITY MAP'),
        el('h1', null, 'Follow the capital.', el('br'), 'Farm the evidence.'),
        el('p', { class: 'hero-summary' },
          'A ranked research queue built from protocol TVL, seven-day change and time since first tracked. It finds records worth checking - not a launch prediction or airdrop promise.'
        ),
        el('div', { class: 'hero-caveat' },
          el('span', { class: 'caveat-mark', 'aria-hidden': 'true' }, '!'),
          el('span', { text: 'A missing token record is not proof that no token exists. Verify before acting.' })
        )
      ),
      el('div', { class: 'hero-art', 'aria-hidden': 'true' },
        el('div', { class: 'orbit orbit-one' }),
        el('div', { class: 'orbit orbit-two' }),
        el('div', { class: 'orbit orbit-three' }),
        el('span', { class: 'orbit-dot dot-one' }),
        el('span', { class: 'orbit-dot dot-two' }),
        el('span', { class: 'orbit-dot dot-three' }),
        el('span', { class: 'orbit-label label-one' }, 'TVL'),
        el('span', { class: 'orbit-label label-two' }, '7D'),
        el('span', { class: 'orbit-label label-three' }, 'AGE'),
        el('div', { class: 'orbit-center' }, '01')
      )
    );
  }

  function metrics() {
    return el('section', { class: 'metrics', 'aria-label': 'Radar coverage' },
      metric('01', 'Candidates ranked', DATA.board_size, 'Watchlist plus early records'),
      metric('02', 'Watchlist covered', DATA.watchlist_size + ' / ' + DATA.watchlist_size, 'Floor preserved in full'),
      metric('03', 'Early signals', DATA.early_size, 'Below the $50M floor'),
      metric('04', 'Universe screened', DATA.protocol_count, 'Protocols in this snapshot')
    );
  }

  function metric(number, label, value, note) {
    return el('article', { class: 'metric-card' },
      el('span', { class: 'metric-number', text: number }),
      el('span', { class: 'metric-label', text: label }),
      el('strong', { class: 'metric-value', text: String(value) }),
      el('span', { class: 'metric-note', text: note })
    );
  }

  function selectField(label, id) {
    return el('label', { class: 'filter-field', for: id },
      el('span', { text: label }),
      el('select', { id: id, 'aria-label': label })
    );
  }

  function controls() {
    var rows = protocolRows();
    var search = el('input', {
      id: 'search',
      type: 'search',
      value: state.query,
      placeholder: 'Search protocol, chain or category',
      'aria-label': 'Search protocols'
    });
    search.addEventListener('input', function () {
      state.query = search.value;
      var cursor = search.selectionStart;
      updateHash();
      render();
      var nextSearch = document.getElementById('search');
      nextSearch.focus();
      nextSearch.setSelectionRange(cursor, cursor);
    });

    var category = el('select', { id: 'category', 'aria-label': 'Filter by category' });
    setSelectOptions(category, 'All categories', uniqueValues(rows, 'category'), state.category);
    category.addEventListener('change', function () {
      state.category = category.value;
      updateHash();
      render();
    });

    var chains = Array.from(new Set(rows.reduce(function (all, row) { return all.concat(row.chains || []); }, []))).sort();
    var chain = el('select', { id: 'chain', 'aria-label': 'Filter by chain' });
    setSelectOptions(chain, 'All chains', chains, state.chain);
    chain.addEventListener('change', function () {
      state.chain = chain.value;
      updateHash();
      render();
    });

    var searchLabel = el('label', { class: 'filter-field search-field', for: 'search' },
      el('span', { text: 'Search' }),
      search
    );
    var fields = [searchLabel, selectField('Category', 'category'), selectField('Chain', 'chain')];
    if (state.tab === 'radar') {
      var source = el('select', { id: 'source', 'aria-label': 'Filter by candidate group' },
        el('option', { value: 'all', text: 'All candidates' }),
        el('option', { value: 'watchlist', text: 'Watchlist floor' }),
        el('option', { value: 'early', text: 'Early signals' })
      );
      source.value = state.source;
      source.addEventListener('change', function () {
        state.source = source.value;
        updateHash();
        render();
      });
      fields.push(el('label', { class: 'filter-field', for: 'source' }, el('span', { text: 'Source group' }), source));
    }
    fields[1].querySelector('select').replaceWith(category);
    fields[2].querySelector('select').replaceWith(chain);
    return el('div', { class: 'filters' }, fields);
  }

  function candidateBadge(row) {
    var type = watchlist.has(row.slug) ? 'watchlist' : 'early';
    return el('span', { class: 'badge ' + type, text: type === 'watchlist' ? 'WATCHLIST' : 'EARLY' });
  }

  function rankingTable(rows) {
    var table = el('table', { class: 'radar-table' },
      el('caption', { class: 'sr-only', text: 'Protocols ranked by modelled implied value' }),
      el('thead', null,
        el('tr', null,
          el('th', { scope: 'col', class: 'rank-col' }, sortButton('Rank', 'rank')),
          el('th', { scope: 'col' }, sortButton('Protocol', 'name')),
          el('th', { scope: 'col' }, sortButton('TVL', 'tvl')),
          el('th', { scope: 'col' }, sortButton('7-day change', 'growth')),
          el('th', { scope: 'col' }, sortButton('Tracked age', 'age')),
          el('th', { scope: 'col', class: 'value-col' }, sortButton('Implied value', 'implied')),
          el('th', { scope: 'col' }, el('span', { text: 'Record' }))
        )
      )
    );
    var body = el('tbody');
    var maxValue = rows.reduce(function (max, row) { return Math.max(max, row.implied_value_usd); }, 1);
    rows.forEach(function (row) {
      var change = row.change_7d;
      var growthClass = change === null ? 'neutral' : change >= 0 ? 'positive' : 'negative';
      var barWidth = Math.max(2, Math.round((row.implied_value_usd / maxValue) * 100));
      body.appendChild(el('tr', null,
        el('td', { class: 'rank-cell mono', text: String(row.rank).padStart(2, '0') }),
        el('td', null,
          el('button', { class: 'protocol-link', type: 'button', onclick: function () { openDetail(row); } },
            el('strong', { text: row.name }),
            el('span', { class: 'protocol-meta', text: (row.category || 'Unclassified') + '  /  ' + ((row.chains || []).slice(0, 2).join(', ') || 'Chain not reported') })
          )
        ),
        el('td', { class: 'mono', text: formatUsd(row.tvl_usd) }),
        el('td', { class: 'mono change ' + growthClass, text: formatChange(change) }),
        el('td', { class: 'mono muted-cell', text: formatAge(row.age_days) }),
        el('td', { class: 'value-cell' },
          el('span', { class: 'mono value-number', text: formatUsd(row.implied_value_usd) }),
          el('span', { class: 'value-track', 'aria-hidden': 'true' },
            el('span', { style: 'width:' + barWidth + '%' })
          )
        ),
        el('td', null, candidateBadge(row))
      ));
    });
    table.appendChild(body);
    return table;
  }

  function tokenTable(rows) {
    var table = el('table', { class: 'radar-table token-table' },
      el('caption', { class: 'sr-only', text: 'Protocols with token fields recorded in the snapshot' }),
      el('thead', null,
        el('tr', null,
          el('th', { scope: 'col' }, sortButton('Protocol', 'name')),
          el('th', { scope: 'col' }, sortButton('TVL', 'tvl')),
          el('th', { scope: 'col' }, sortButton('Market cap', 'market_cap')),
          el('th', { scope: 'col' }, sortButton('7-day change', 'growth')),
          el('th', { scope: 'col' }, el('span', { text: 'Token data' }))
        )
      )
    );
    var body = el('tbody');
    rows.forEach(function (row) {
      body.appendChild(el('tr', null,
        el('td', null,
          el('button', { class: 'protocol-link', type: 'button', onclick: function () { openDetail(row, true); } },
            el('strong', { text: row.name }),
            el('span', { class: 'protocol-meta', text: (row.category || 'Unclassified') + '  /  ' + ((row.chains || []).slice(0, 2).join(', ') || 'Chain not reported') })
          )
        ),
        el('td', { class: 'mono', text: formatUsd(row.tvl_usd) }),
        el('td', { class: 'mono', text: formatUsd(row.mcap_usd) }),
        el('td', { class: 'mono change ' + (row.change_7d === null ? 'neutral' : row.change_7d >= 0 ? 'positive' : 'negative'), text: formatChange(row.change_7d) }),
        el('td', null, el('span', { class: 'badge recorded', text: row.symbol || row.gecko_id || 'TOKEN DATA' }))
      ));
    });
    table.appendChild(body);
    return table;
  }

  function emptyState() {
    var clear = el('button', {
      class: 'clear-button',
      type: 'button',
      text: 'Reset filters',
      onclick: function () {
        state.query = '';
        state.category = 'all';
        state.chain = 'all';
        state.source = 'all';
        updateHash();
        render();
      }
    });
    return el('div', { class: 'empty-state' },
      el('span', { class: 'empty-mark' }, '0'),
      el('h3', { text: 'No protocols match these filters' }),
      el('p', { text: 'Try a different search or clear one of the selected filters.' }),
      clear
    );
  }

  function boardSection() {
    var rows = sortedRows(filteredRows());
    var tabs = el('div', { class: 'mode-tabs', role: 'tablist', 'aria-label': 'Protocol records' },
      tabButton('Radar candidates', 'radar', DATA.board_size),
      tabButton('Token data present', 'tokens', DATA.token_recorded_size)
    );
    var title = state.tab === 'radar' ? 'The ranked radar' : 'Token records, set aside';
    var subtitle = state.tab === 'radar'
      ? 'Implied-value order is the model claim, not a token price target.'
      : 'Token fields exist in the source snapshot; this list is not the pre-token ranking.';
    var table = rows.length > 0
      ? el('div', { class: 'table-scroll' }, state.tab === 'radar' ? rankingTable(rows) : tokenTable(rows))
      : emptyState();
    return el('section', { class: 'board-section', id: 'board' },
      el('div', { class: 'board-topline' },
        el('div', null,
          el('p', { class: 'eyebrow' }, 'THE SIGNAL BOARD'),
          el('h2', { text: title }),
          el('p', { class: 'section-summary', text: subtitle })
        ),
        tabs
      ),
      controls(),
      el('div', { class: 'result-line' },
        el('span', { text: rows.length + ' records in view' }),
        el('span', { text: 'Sorted by ' + (state.tab === 'radar' ? 'implied value' : 'market cap') + ' by default' })
      ),
      el('div', { class: 'table-panel' }, table)
    );
  }

  function tabButton(label, tab, count) {
    return el('button', {
      class: 'mode-tab',
      type: 'button',
      role: 'tab',
      'aria-selected': state.tab === tab ? 'true' : 'false',
      onclick: function () {
        state.tab = tab;
        state.category = 'all';
        state.chain = 'all';
        state.source = 'all';
        state.sort = tab === 'radar' ? 'implied' : 'market_cap';
        state.direction = -1;
        updateHash();
        render();
      }
    },
      el('span', { text: label }),
      el('small', { text: String(count) })
    );
  }

  function modelSection() {
    var model = DATA.model;
    return el('section', { class: 'method-section' },
      el('div', { class: 'method-heading' },
        el('p', { class: 'eyebrow' }, 'HOW TO READ THE SCORE / ' + DATA.model_version.toUpperCase()),
        el('h2', { text: 'A transparent proxy, not a forecast.' })
      ),
      el('div', { class: 'method-body' },
        el('p', { class: 'formula mono', text:
          'round(TVL x ' + model.base_multiple +
          ' x (1 + clamp(7d change, ' + model.growth_floor + '%, ' + model.growth_cap + '%) / 100 x ' + model.growth_weight +
          ') x (' + model.maturity_floor + ' + min(age, ' + model.maturity_days + 'd) / ' + model.maturity_days +
          'd x ' + model.maturity_range + '))'
        }),
        el('p', { class: 'method-note', text:
          'TVL is the scale anchor. Seven-day change is clipped to limit short-window outliers; age uses listed_at, with ' +
          model.unknown_age_days + ' days assumed when missing. The 25% TVL anchor and all multipliers are explicit scenario assumptions, not market data or launch odds.'
        })
      )
    );
  }

  function provenance() {
    return el('footer', { class: 'footer' },
      el('div', null,
        el('strong', { text: 'SOURCE & LIMITS' }),
        el('p', { text: DATA.source }),
        el('p', { text: 'As of ' + DATA.as_of + '. DefiLlama records are evidence, not proof; this snapshot has no campaign, eligibility, token-launch or protocol-contract data.' })
      ),
      el('span', { class: 'footer-mark', text: 'TR / 01' })
    );
  }

  function calculateImplied(row) {
    var model = DATA.model;
    var change = row.change_7d === null ? 0 : row.change_7d;
    var growth = Math.min(model.growth_cap, Math.max(model.growth_floor, change));
    var age = row.age_days === null ? model.unknown_age_days : row.age_days;
    var growthMultiplier = 1 + (growth / 100) * model.growth_weight;
    var maturityMultiplier = model.maturity_floor +
      (Math.min(Math.max(age, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
    return Math.min(100_000_000_000_000, Math.max(1,
      Math.round(row.tvl_usd * model.base_multiple * growthMultiplier * maturityMultiplier)
    ));
  }

  function detailMetric(label, value) {
    return el('div', { class: 'detail-metric' },
      el('span', { text: label }),
      el('strong', { text: value })
    );
  }

  function openDetail(row, tokenRecord) {
    var dialog = document.getElementById('detail');
    state.selected = row.slug;
    updateHash();
    dialog.replaceChildren();
    var close = el('button', {
      class: 'close-button',
      type: 'button',
      text: 'Close',
      'aria-label': 'Close protocol details',
      onclick: function () { dialog.close(); }
    });
    dialog.appendChild(el('div', { class: 'detail-header' },
      el('div', null,
        el('p', { class: 'eyebrow' }, tokenRecord ? 'TOKEN DATA PRESENT' : 'RANKED CANDIDATE'),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'detail-meta', text: (row.category || 'Unclassified') + '  /  ' + ((row.chains || []).join(', ') || 'Chain not reported') })
      ),
      close
    ));

    var metrics = [
      detailMetric('TVL', formatUsd(row.tvl_usd)),
      detailMetric('7-day change', formatChange(row.change_7d)),
      detailMetric('First tracked', row.listed_at || 'Not reported'),
      detailMetric('Record age', formatAge(row.age_days))
    ];
    if (tokenRecord) {
      metrics.push(detailMetric('Market cap record', formatUsd(row.mcap_usd)));
      metrics.push(detailMetric('Symbol', row.symbol || 'Not reported'));
      metrics.push(detailMetric('CoinGecko ID', row.gecko_id || 'Not reported'));
    } else {
      metrics.push(detailMetric('Modelled value', formatUsd(row.implied_value_usd)));
      metrics.push(detailMetric('Growth multiplier', String(row.growth_multiplier)));
      metrics.push(detailMetric('Maturity multiplier', String(row.maturity_multiplier)));
    }
    dialog.appendChild(el('section', { class: 'detail-block' },
      el('h3', { text: tokenRecord ? 'Recorded fields' : 'Snapshot evidence' }),
      el('div', { class: 'detail-grid' }, metrics)
    ));

    if (tokenRecord) {
      dialog.appendChild(el('section', { class: 'detail-block' },
        el('h3', { text: 'Why it is separate' }),
        el('p', { class: 'detail-copy', text: 'At least one token field is present in the sealed snapshot. The value shown here is a recorded market-cap field, not the implied-value model used for candidate ranking.' })
      ));
    } else {
      var computed = calculateImplied(row);
      dialog.appendChild(el('section', { class: 'detail-block' },
        el('h3', { text: 'Implied-value audit' }),
        el('p', { class: 'formula mono', text:
          formatUsd(row.tvl_usd) + ' x ' + DATA.model.base_multiple +
          ' x ' + row.growth_multiplier + ' growth x ' + row.maturity_multiplier +
          ' maturity = ' + formatUsd(row.implied_value_usd)
        }),
        el('p', { class: 'detail-copy', text:
          'The page recomputes ' + formatUsd(computed) + (computed === row.implied_value_usd
            ? ', matching the board row. '
            : ', which differs from the board row. ') +
          'This proxy assumes a 25% TVL anchor; it does not estimate token supply, price, launch probability or airdrop eligibility.'
        })
      ));
      dialog.appendChild(farmPlan(row));
    }

    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  }

  function farmPlan(row) {
    var items = row.farm_steps.map(function (step, index) {
      var match = step.match(/^(.*?) Cost: (.*?) Time: (.*)\.$/);
      return el('li', null,
        el('span', { class: 'step-number mono', text: String(index + 1).padStart(2, '0') }),
        el('div', null,
          el('p', { class: 'step-action', text: match ? match[1] : step }),
          match ? el('div', { class: 'step-meta' },
            el('span', { text: 'COST  ' + match[2] }),
            el('span', { text: 'TIME  ' + match[3] })
          ) : null
        )
      );
    });
    return el('section', { class: 'detail-block' },
      el('div', { class: 'plan-title' },
        el('h3', { text: 'Evidence-first farm plan' }),
        el('span', { class: 'badge caution', text: 'NO REWARD PROMISE' })
      ),
      el('ol', { class: 'farm-plan' }, items)
    );
  }

  function readHash() {
    var params = new URLSearchParams(window.location.hash.slice(1));
    state.query = params.get('q') || '';
    state.category = params.get('category') || 'all';
    state.chain = params.get('chain') || 'all';
    state.source = params.get('source') || 'all';
    state.tab = params.get('tab') === 'tokens' ? 'tokens' : 'radar';
    state.selected = params.get('protocol');
  }

  function updateHash() {
    var params = new URLSearchParams();
    if (state.query) params.set('q', state.query);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.source !== 'all') params.set('source', state.source);
    if (state.tab !== 'radar') params.set('tab', state.tab);
    if (state.selected) params.set('protocol', state.selected);
    window.history.replaceState(null, '', params.toString() ? '#' + params.toString() : window.location.pathname);
  }

  function render() {
    if (!DATA) {
      app.appendChild(el('section', { class: 'load-error' },
        el('h1', { text: 'Radar data is missing' }),
        el('p', { text: 'Run main.ts with the sealed snapshot to generate data.js beside this dashboard.' })
      ));
      return;
    }
    app.replaceChildren();
    var dialog = el('dialog', { class: 'detail-dialog', id: 'detail', 'aria-labelledby': 'detail-title' });
    dialog.addEventListener('close', function () {
      state.selected = null;
      updateHash();
    });
    var shell = el('div', { class: 'page-shell', id: 'top' },
      header(),
      el('main', null,
        hero(),
        metrics(),
        boardSection(),
        modelSection(),
        provenance()
      )
    );
    app.appendChild(shell);
    app.appendChild(dialog);
    if (state.selected) {
      var selected = DATA.rows.find(function (row) { return row.slug === state.selected; });
      var isToken = false;
      if (!selected) {
        selected = DATA.recorded_tokens.find(function (row) { return row.slug === state.selected; });
        isToken = true;
      }
      if (selected) openDetail(selected, isToken);
    }
  }

  readHash();
  render();
})();
