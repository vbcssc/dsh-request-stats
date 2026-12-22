/**
 * Class names and the injected stylesheet.
 *
 * A standalone plugin cannot use the shell's CSS Modules build, so the sheet
 * travels as text and the plugin body injects it once. Every color, radius, and
 * font size comes from a shell token, so the page follows the active theme.
 */

/** Class names the page applies, keyed by the role each one plays. */
export const css = {
  page: 'dsh-rs-page',
  head: 'dsh-rs-head',
  rangeControl: 'dsh-rs-range-control',
  rangeSelect: 'dsh-rs-range-select',
  rangeCustom: 'dsh-rs-range-custom',
  rangeInput: 'dsh-rs-range-input',
  description: 'dsh-rs-description',
  toolbar: 'dsh-rs-toolbar',
  toolbarSpacer: 'dsh-rs-toolbar-spacer',
  filter: 'dsh-rs-filter',
  filterLabel: 'dsh-rs-filter-label',
  select: 'dsh-rs-select',
  stats: 'dsh-rs-stats',
  stat: 'dsh-rs-stat',
  statLabel: 'dsh-rs-stat-label',
  statValue: 'dsh-rs-stat-value',
  statNote: 'dsh-rs-stat-note',
  tableWrap: 'dsh-rs-table-wrap',
  table: 'dsh-rs-table',
  row: 'dsh-rs-row',
  rowSelected: 'dsh-rs-row-selected',
  model: 'dsh-rs-model',
  modelName: 'dsh-rs-model-name',
  modelRoute: 'dsh-rs-model-route',
  tokens: 'dsh-rs-tokens',
  tokenLine: 'dsh-rs-token-line',
  tokenLabel: 'dsh-rs-token-label',
  tokenValue: 'dsh-rs-token-value',
  tokenTotal: 'dsh-rs-token-total',
  tokenShare: 'dsh-rs-token-share',
  cost: 'dsh-rs-cost',
  latency: 'dsh-rs-latency',
  latencyLine: 'dsh-rs-latency-line',
  latencyMark: 'dsh-rs-latency-mark',
  latencyValue: 'dsh-rs-latency-value',
  latencyNote: 'dsh-rs-latency-note',
  time: 'dsh-rs-time',
  timeLine: 'dsh-rs-time-line',
  muted: 'dsh-rs-muted',
  warn: 'dsh-rs-warn',
  error: 'dsh-rs-error',
  pager: 'dsh-rs-pager',
  pagerButton: 'dsh-rs-pager-button',
  pagerLabel: 'dsh-rs-pager-label',
  prices: 'dsh-rs-prices',
  pricingPage: 'dsh-rs-pricing-page',
  providerGroup: 'dsh-rs-provider-group',
  providerSummary: 'dsh-rs-provider-summary',
  providerName: 'dsh-rs-provider-name',
  providerCount: 'dsh-rs-provider-count',
  providerBody: 'dsh-rs-provider-body',
  pricesSaved: 'dsh-rs-prices-saved',
  priceRow: 'dsh-rs-price-row',
  priceFields: 'dsh-rs-price-fields',
  priceRoute: 'dsh-rs-price-route',
  priceField: 'dsh-rs-price-field',
  priceLabel: 'dsh-rs-price-label',
  priceInput: 'dsh-rs-price-input',
  empty: 'dsh-rs-empty',
  button: 'dsh-rs-button',
} as const

/**
 * Build the page stylesheet.
 * @returns the CSS text the plugin injects once.
 */
export function stylesheet(): string {
  return `
.${css.page} {
  display: flex;
  flex-direction: column;
  gap: 16px;
  /* The page is a Conversation View tab, so it owns its scroll: the tab area
     clips, and a table longer than the viewport would otherwise be unreachable. */
  overflow-y: auto;
  height: 100%;
  /* A wide window stretched the controls to the full tab width, which read as
     sparse rather than roomy: the gap between columns grew while the text stayed
     the same size. The reading column is capped and centred instead, so extra
     width becomes margin once the layout is comfortably wide. */
  padding: 4px 16px 24px;
  max-width: 1180px;
  margin: 0 auto;
  width: 100%;
  box-sizing: border-box;
  color: var(--dsw-alias-label-primary, inherit);
  font-size: var(--dsh-content-font-size-secondary, 13px);
}
/* Description and range control share one line where there is room; the control
   wraps below the text rather than squeezing it on a narrow window. */
.${css.head} {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px 16px;
}
.${css.rangeControl} {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 6px 12px;
  flex: none;
  max-width: 100%;
}
.${css.rangeSelect} {
  display: flex;
  align-items: center;
  gap: 6px;
}
.${css.rangeCustom} {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 6px 10px;
  max-width: 100%;
}
.${css.description} {
  margin: 0;
  color: var(--dsw-alias-label-secondary, rgba(128, 128, 128, 0.9));
  line-height: 1.5;
}
.${css.toolbar} { display: flex; align-items: center; gap: 8px; }
.${css.toolbarSpacer} { flex: 1; }
.${css.filter} { display: flex; align-items: center; gap: 6px; }
.${css.filterLabel} {
  color: var(--dsw-alias-label-secondary, rgba(128, 128, 128, 0.9));
  font-size: var(--dsh-content-font-size-secondary, 12px);
  white-space: nowrap;
}
.${css.select} {
  max-width: 200px;
  padding: 3px 6px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.3));
  border-radius: var(--dsw-radius-sm, 6px);
  /* An explicit pair, not "transparent" plus "inherit": the open option list is
     drawn by the browser on its own white popup surface, so inheriting the dark
     theme's text colour rendered white on white. */
  background: var(--dsw-alias-bg-layer-2, #ffffff);
  color: var(--dsw-alias-label-primary, #1a1a1a);
  font: inherit;
  font-size: var(--dsh-content-font-size-secondary, 12px);
  cursor: pointer;
}
.${css.select} option {
  background: var(--dsw-alias-bg-layer-2, #ffffff);
  color: var(--dsw-alias-label-primary, #1a1a1a);
}
.${css.rangeInput} {
  max-width: 210px;
  min-width: 0;
  padding: 3px 6px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.3));
  border-radius: var(--dsw-radius-sm, 6px);
  /* The native picker popup follows the page's colour scheme; this field keeps
     the same explicit white surface as the select so both popups match the
     theme's text colour instead of inheriting white on white. */
  background: var(--dsw-alias-bg-layer-2, #ffffff);
  color: var(--dsw-alias-label-primary, #1a1a1a);
  color-scheme: light;
  font: inherit;
  font-size: var(--dsh-content-font-size-secondary, 12px);
  font-variant-numeric: tabular-nums;
}
.${css.rangeInput}:focus {
  outline: none;
  border-color: var(--dsw-alias-brand-primary, #4c8bf5);
}
.${css.stats} {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 10px;
}
.${css.stat} {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px 12px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.22));
  border-radius: var(--dsw-radius-md, 8px);
  background: var(--dsw-alias-bg-layer-2, rgba(128, 128, 128, 0.06));
}
.${css.statLabel} {
  color: var(--dsw-alias-label-secondary, rgba(128, 128, 128, 0.9));
  font-size: var(--dsh-content-font-size-secondary, 12px);
}
.${css.statValue} {
  font-size: var(--dsh-content-font-size, 16px);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.${css.statNote} {
  color: var(--dsw-alias-label-secondary, rgba(128, 128, 128, 0.9));
  font-size: var(--dsh-content-font-size-secondary, 12px);
}
.${css.tableWrap} {
  overflow-x: auto;
  border: 1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.22));
  border-radius: var(--dsw-radius-md, 8px);
}
.${css.table} {
  width: 100%;
  border-collapse: collapse;
  /* Fixed layout with percentage columns keeps the whole table inside the
     settings column: an auto layout sized itself to its content and pushed the
     time column past the right edge, where it was clipped, not scrollable. */
  table-layout: fixed;
  font-variant-numeric: tabular-nums;
}
.${css.table} th:nth-child(1) { width: 26%; }
.${css.table} th:nth-child(2) { width: 24%; }
.${css.table} th:nth-child(3) { width: 13%; }
.${css.table} th:nth-child(4) { width: 20%; }
.${css.table} th:nth-child(5) { width: 17%; }
.${css.table} thead th {
  position: sticky;
  top: 0;
  padding: 6px 10px;
  text-align: left;
  font-weight: 500;
  font-size: var(--dsh-content-font-size-secondary, 12px);
  color: var(--dsw-alias-label-secondary, rgba(128, 128, 128, 0.9));
  background: var(--dsw-alias-bg-layer-2, rgba(128, 128, 128, 0.06));
  border-bottom: 1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.22));
  white-space: nowrap;
}
.${css.table} tbody td {
  padding: 5px 10px;
  border-bottom: 1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.12));
  vertical-align: top;
}
/* The money and latency columns hold short figures that lose their meaning when
   wrapped: "Unpriced" reads as two stacked fragments and a timestamp breaks
   after the year. */
.${css.table} tbody td:nth-child(3),
.${css.table} tbody td:nth-child(4),
.${css.table} tbody td:nth-child(5) { white-space: nowrap; }
/* The model column carries the longest text, so it is the one allowed to wrap;
   every other column keeps its natural width instead of being squeezed. */
.${css.table} tbody td:first-child { min-width: 170px; }
.${css.table} tbody tr:last-child td { border-bottom: none; }
.${css.row}:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.06)); }
.${css.model} { display: flex; flex-direction: column; gap: 0; line-height: 1.35; min-width: 0; }
.${css.modelName} { font-weight: 500; overflow-wrap: anywhere; }
.${css.modelRoute} {
  color: var(--dsw-alias-label-secondary, rgba(128, 128, 128, 0.9));
  font-size: var(--dsh-content-font-size-secondary, 12px);
}
/* Five figures share one cell, so their leading is tighter than body text and
   the label column is fixed-width to line the numbers up down the page. Each
   line is its own three-column grid; a display-contents wrapper would align
   them across lines but drop the line's tooltip, which has no box to attach to. */
.${css.tokens} {
  display: flex;
  flex-direction: column;
  line-height: 1.35;
  white-space: nowrap;
}
.${css.tokenLine} {
  display: grid;
  /* The value column is sized to content, not to 1fr: a flexible column pushed
     the cache share to the cell's right edge, where it read as a column of its
     own rather than as a qualifier on the number beside it. */
  grid-template-columns: 5em auto auto;
  align-items: baseline;
  justify-content: start;
  column-gap: 6px;
}
.${css.tokenLabel} {
  color: var(--dsw-alias-label-secondary, rgba(128, 128, 128, 0.9));
  font-size: var(--dsh-content-font-size-secondary, 12px);
}
.${css.tokenValue} { font-variant-numeric: tabular-nums; }
.${css.tokenTotal} {
  color: var(--dsw-alias-label-secondary, rgba(128, 128, 128, 0.9));
  font-size: var(--dsh-content-font-size-secondary, 12px);
}
/* The hit share qualifies the cache figure beside it, so it stays lighter than
   the number it explains. */
.${css.tokenShare} {
  color: var(--dsw-alias-label-secondary, rgba(128, 128, 128, 0.9));
  font-size: var(--dsh-content-font-size-secondary, 12px);
  font-variant-numeric: tabular-nums;
}
.${css.cost} { white-space: nowrap; font-weight: 500; }
.${css.latency} { display: flex; flex-direction: column; gap: 0; line-height: 1.35; white-space: nowrap; }
.${css.latencyLine} { display: flex; align-items: baseline; gap: 6px; }
.${css.latencyMark} {
  width: 1em;
  color: var(--dsw-alias-label-secondary, rgba(128, 128, 128, 0.9));
  font-size: var(--dsh-content-font-size-secondary, 12px);
}
.${css.latencyNote} {
  color: var(--dsw-alias-label-secondary, rgba(128, 128, 128, 0.9));
  font-size: var(--dsh-content-font-size-secondary, 12px);
}
.${css.time} { display: flex; flex-direction: column; gap: 0; line-height: 1.35; white-space: nowrap; }
.${css.timeLine} { font-variant-numeric: tabular-nums; }
.${css.muted} { color: var(--dsw-alias-label-secondary, rgba(128, 128, 128, 0.9)); }
.${css.warn} { color: var(--dsw-alias-state-warn-primary, #d68a1e); }
.${css.error} { color: var(--dsw-alias-state-error-primary, #d64545); }
.${css.empty} {
  padding: 32px 12px;
  text-align: center;
  color: var(--dsw-alias-label-secondary, rgba(128, 128, 128, 0.9));
}
.${css.pager} { display: flex; align-items: center; gap: 8px; justify-content: flex-end; }
.${css.pagerLabel} {
  color: var(--dsw-alias-label-secondary, rgba(128, 128, 128, 0.9));
  font-size: var(--dsh-content-font-size-secondary, 12px);
}
.${css.button}, .${css.pagerButton} {
  padding: 5px 12px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.3));
  border-radius: var(--dsw-radius-sm, 6px);
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
  /* A grid or flex row narrows a button to its widest word unless it is told
     not to: "Clear" otherwise renders stacked one character per line. */
  white-space: nowrap;
  flex: none;
}
.${css.button}:hover, .${css.pagerButton}:hover {
  background: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.08));
}
.${css.button}:disabled, .${css.pagerButton}:disabled { opacity: 0.5; cursor: default; }
.${css.pricingPage} {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 4px 2px 24px;
  color: var(--dsw-alias-label-primary, inherit);
  font-size: var(--dsh-content-font-size-secondary, 13px);
}
/* One provider, one line until opened: a long history reaches a dozen providers
   whose models would otherwise make the page a wall of inputs. */
.${css.providerGroup} {
  border: 1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.22));
  border-radius: var(--dsw-radius-md, 8px);
}
.${css.providerSummary} {
  display: flex;
  align-items: baseline;
  gap: 10px;
  padding: 10px 14px;
  cursor: pointer;
  list-style: none;
  user-select: none;
}
.${css.providerSummary}::-webkit-details-marker { display: none; }
.${css.providerSummary}::before {
  content: '▸';
  color: var(--dsw-alias-label-secondary, rgba(128, 128, 128, 0.9));
  font-size: var(--dsh-content-font-size-secondary, 12px);
  transition: transform 0.15s ease;
}
.${css.providerGroup}[open] > .${css.providerSummary}::before { transform: rotate(90deg); }
.${css.providerName} { font-weight: 600; }
.${css.providerCount} {
  color: var(--dsw-alias-label-secondary, rgba(128, 128, 128, 0.9));
  font-size: var(--dsh-content-font-size-secondary, 12px);
}
.${css.providerBody} {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 0 14px 14px;
}
.${css.pricesSaved} {
  color: var(--dsw-alias-state-business-primary, #3f9c53);
  font-size: var(--dsh-content-font-size-secondary, 12px);
}
.${css.priceRow} {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 0;
  border-top: 1px solid var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.12));
}
.${css.priceRow}:first-child { border-top: none; padding-top: 0; }
/* The model id gets a line of its own: sharing a row with five controls left it
   ellipsized to a stub, and the settings panel is too narrow for both. */
.${css.priceFields} {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr)) auto;
  gap: 8px;
  align-items: end;
}
.${css.priceRoute} {
  font-weight: 500;
  overflow-wrap: anywhere;
}
.${css.priceField} { display: flex; flex-direction: column; gap: 4px; }
.${css.priceLabel} {
  color: var(--dsw-alias-label-secondary, rgba(128, 128, 128, 0.9));
  font-size: var(--dsh-content-font-size-secondary, 12px);
  white-space: nowrap;
}
.${css.priceInput} {
  /* Without border-box the 8px paddings and 1px borders are added on top of the
     column width, so every field overflowed its grid cell and overlapped the one
     beside it. */
  box-sizing: border-box;
  padding: 5px 8px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.3));
  border-radius: var(--dsw-radius-sm, 6px);
  background: var(--dsw-alias-bg-layer-1, transparent);
  color: inherit;
  font: inherit;
  font-variant-numeric: tabular-nums;
  width: 100%;
  /* A number input carries a default intrinsic width near 20 characters and will
     not shrink below it, which overflowed the panel. These values are a handful
     of digits, so the field can be as narrow as its column allows. */
  min-width: 0;
}
.${css.priceInput}::-webkit-inner-spin-button,
.${css.priceInput}::-webkit-outer-spin-button {
  /* The spinner costs horizontal room a narrow column does not have, and the
     field is typed into rather than stepped. */
  -webkit-appearance: none;
  margin: 0;
}
.${css.priceInput}:focus {
  outline: none;
  border-color: var(--dsw-alias-brand-primary, #4c8bf5);
}
@media (max-width: 720px) {
  .${css.priceFields} { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
`
}
