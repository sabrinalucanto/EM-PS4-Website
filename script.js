/* =========================================================================
   script.js
   Loads data/website_data.json and builds every number, table and chart.
   No number is typed by hand: everything comes from the JSON file.
   ========================================================================= */

/* ---------- Settings you can change ---------- */
const CONFIG = {
  repoUrl: "https://github.com/sabrinalucanto/EM-PS3-Replication", // our GitHub repository
  dataUrl: "data/website_data.json",
  dataScriptUrl: "data/website_data.js",  // same data, used when the page is opened as a file
};

/* Colours used in the charts (keep in line with style.css) */
const COLORS = {
  accent: "#0e6e8c",       // Atlantic blue: buttons, links, estimates
  warm: "#c2502a",         // terracotta: the slave trade, highlights
  ink: "#1d1d1f",
  ink2: "#6e6e73",
  ink3: "#86868b",
  grid: "#ececf0",
  muted: "#a1a1a6",
  white: "#ffffff",
};

/* How each trust measure reads inside a sentence ("... less trust in ___") */
const OUTCOME_PHRASE = {
  trust_relatives: "relatives",
  trust_neighbors: "neighbors",
  trust_local_council: "the local council",
  intra_group_trust: "people from their own ethnic group",
  inter_group_trust: "people from other ethnic groups",
};

/* Plain-language explanation of each method in the results table */
const METHOD_NOTE = {
  ols: "<strong>OLS</strong> (ordinary least squares) finds the line that best fits the data, comparing people in the same country with similar characteristics. It measures an <em>association</em>, not necessarily cause and effect.",
  iv: "<strong>IV</strong> (instrumental variables) uses only the part of slave exports explained by an <em>instrument</em>: the ethnic group's historical distance from the coast, since groups living further inland were less exposed. This gives a causal effect only if distance affects trust through the slave trade and nothing else.",
  iv_table6: "<strong>IV + extra controls</strong>: the same IV, also holding fixed fishing activity and distance to the trans-Saharan trade routes, two other ways in which being close to the coast could matter.",
};

let DATA = null;           // the JSON file, once loaded
const charts = {};         // the Chart.js objects
const state = {            // what the visitor has selected
  binOutcome: "trust_neighbors",
  tableModel: "ols",
  looOutcome: "trust_neighbors",
  looMethod: "OLS",
  looCountry: "NONE",
  extOutcome: "trust_neighbors",
};

/* ---------- Number formatting ---------- */
const MINUS = "−"; // typographic minus sign
function fmtDec(v, d) {
  const s = Math.abs(v).toFixed(d);
  return (v < 0 && Number(s) !== 0 ? MINUS : "") + s;
}
const fmtCoef = (v) => fmtDec(v, 3);                 // coefficients: 3 decimals
const fmtInt = (v) => Math.round(v).toLocaleString("en-US");
const fmtP = (p) => (p < 0.001 ? "< 0.001" : p.toFixed(3));
const fmtCI = (lo, hi) => `[${fmtCoef(lo)}, ${fmtCoef(hi)}]`;
const FORMATS = { int: fmtInt, dec1: (v) => fmtDec(v, 1), dec2: (v) => fmtDec(v, 2), coef: fmtCoef };

/* Read a value such as "key_numbers.n_respondents" from the data */
const getPath = (obj, path) => path.split(".").reduce((o, k) => (o == null ? o : o[k]), obj);

/* ---------- Small helpers to query the data ---------- */
const outcomeLabel = (id) => DATA.outcomes.find((o) => o.outcome_id === id).outcome_label;
const mainResult = (outcome, model) => DATA.main_results.find((r) => r.outcome_id === outcome && r.model === model);

/* Gap in predicted trust between no exports and the 90th percentile of exposure
   (computed in 04_website_data.R: OLS coefficient x 90th percentile) */
const gapP90 = (outcomeId) => Math.abs(DATA.key_numbers.gap_p90_vs_zero_ols[outcomeId]);

/* =========================================================================
   START: load the data, then build the page
   ========================================================================= */
document.addEventListener("DOMContentLoaded", async () => {
  setupPages();
  fillConfig();
  renderMath();

  try {
    DATA = await loadData();
  } catch (err) {
    document.getElementById("load-error").hidden = false;
    console.error("Could not load data:", err);
    return;
  }

  fillNumbers();
  buildMaps();
  fillQuizNumbers();
  renderQuizMath();
  buildTable();

  // Charts: wait for the Latin Modern font, so the canvas uses it too
  if (window.Chart) {
    try { await document.fonts.load('15px "Latin Modern"'); } catch (e) { /* use fallback font */ }
    setupChartDefaults();
    buildBinscatter();
    buildLeaveOneOut();
    buildExtension();
  }
});

/* Load the data. On a web server (GitHub Pages, python -m http.server) the
   JSON file is read with fetch(). When index.html is opened directly from a
   folder (file://), browsers block fetch(), so we load the same data from
   data/website_data.js instead (written by 04_website_data.R next to the JSON). */
async function loadData() {
  if (location.protocol !== "file:") {
    try {
      const response = await fetch(CONFIG.dataUrl);
      if (response.ok) return await response.json();
    } catch (err) {
      console.warn("Could not fetch the JSON file, using the .js copy:", err);
    }
  }
  await new Promise((resolve, reject) => {
    const tag = document.createElement("script");
    tag.src = CONFIG.dataScriptUrl;
    tag.onload = resolve;
    tag.onerror = () => reject(new Error("could not load " + CONFIG.dataScriptUrl));
    document.head.appendChild(tag);
  });
  if (!window.WEBSITE_DATA) throw new Error("no data in " + CONFIG.dataScriptUrl);
  return window.WEBSITE_DATA;
}

/* =========================================================================
   PAGES AND MENU
   Every element with class="page" is one page. The address (#data, #robustness, ...)
   says which page is shown, so each page can be bookmarked and the browser's
   back button works. The menu is built from the pages' data-label and data-desc.
   ========================================================================= */
let PAGES = [];
const BASE_TITLE = document.title;

function setupPages() {
  PAGES = [...document.querySelectorAll(".page")];
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // Desktop menu: one link per page
  document.getElementById("nav-links").innerHTML = PAGES
    .map((p) => `<a href="#${p.id}" data-page="${p.id}">${esc(p.dataset.label)}</a>`).join("");

  // Phone menu: number, name and a short description
  document.getElementById("nav-panel-list").innerHTML = PAGES
    .map((p, i) => `<li><a href="#${p.id}" data-page="${p.id}">
        <span class="num">§${i + 1}</span>
        <span><b>${esc(p.dataset.label)}</b><small>${esc(p.dataset.desc || "")}</small></span>
      </a></li>`).join("");

  // Open / close the phone menu
  const toggle = document.getElementById("nav-toggle");
  const panel = document.getElementById("nav-panel");
  const setPanel = (open) => {
    panel.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    toggle.querySelector(".nav-toggle-label").textContent = open ? "Close" : "Menu";
  };
  toggle.addEventListener("click", () => setPanel(panel.hidden));
  panel.addEventListener("click", (e) => { if (e.target.closest("a")) setPanel(false); });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") setPanel(false);
    // Left / right arrow keys move between pages (not while using a menu or a field)
    const tag = (e.target.tagName || "").toLowerCase();
    if (["input", "select", "textarea", "button"].includes(tag) || e.altKey || e.ctrlKey || e.metaKey) return;
    const i = PAGES.indexOf(currentPage());
    if (e.key === "ArrowRight" && i < PAGES.length - 1) location.hash = PAGES[i + 1].id;
    if (e.key === "ArrowLeft" && i > 0) location.hash = PAGES[i - 1].id;
  });
  setPanel(false);

  window.addEventListener("hashchange", () => showPage(true));
  showPage(false);
}

function currentPage() {
  const id = decodeURIComponent(location.hash.slice(1));
  return PAGES.find((p) => p.id === id) || PAGES[0];
}

function showPage(scroll) {
  const page = currentPage();
  const i = PAGES.indexOf(page);
  PAGES.forEach((p) => p.classList.toggle("active", p === page));

  // Menu: mark the current page
  document.querySelectorAll("[data-page]").forEach((a) => {
    const on = a.dataset.page === page.id;
    a.classList.toggle("active", on);
    if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
  document.getElementById("nav-progress-bar").style.width = `${(i / (PAGES.length - 1)) * 100}%`;
  document.title = i === 0 ? BASE_TITLE : `${page.dataset.label} · ${BASE_TITLE}`;

  // Previous / next buttons, placed at the end of the current page
  const pager = document.getElementById("pager");
  const prev = PAGES[i - 1], next = PAGES[i + 1];
  const card = (p, dir, cls) => p
    ? `<a class="${cls}" href="#${p.id}"><span class="pager-dir">${dir}</span>
         <span class="pager-title">${p.dataset.label}</span><span class="pager-desc">${p.dataset.desc || ""}</span></a>`
    : "";
  pager.innerHTML = card(prev, "‹ Previous", "prev") + card(next, "Next ›", "next") +
    `<p class="pager-hint">Tip: use the ← → keys to move between pages.</p>`;
  const containers = page.querySelectorAll(".container");
  containers[containers.length - 1].appendChild(pager);

  if (scroll) window.scrollTo({ top: 0, behavior: "instant" });
  // Charts drawn while their page was hidden need to measure themselves again
  requestAnimationFrame(() => Object.values(charts).forEach((c) => c.resize()));
}

/* ---------- Repository link ---------- */
function fillConfig() {
  const repo = document.getElementById("repo-link");
  if (CONFIG.repoUrl) {
    repo.href = CONFIG.repoUrl;
    repo.textContent = CONFIG.repoUrl.replace(/^https?:\/\//, "");
  } else {
    repo.removeAttribute("href");
    repo.textContent = "repository (link coming soon)";
  }
}

/* ---------- LaTeX equations with KaTeX ---------- */
function renderMath() {
  if (!window.katex) return;
  document.querySelectorAll("[data-tex]").forEach((el) =>
    katex.render(el.dataset.tex, el, { displayMode: true, throwOnError: false }));
  document.querySelectorAll("[data-tex-inline]").forEach((el) =>
    katex.render(el.dataset.texInline, el, { displayMode: false, throwOnError: false }));
}

/* Formulas written as \( ... \) and \[ ... \] in the exam questions.
   Runs after fillQuizNumbers(), so the numbers inside the formulas are already there. */
function renderQuizMath() {
  if (window.renderMathInElement) {
    document.querySelectorAll(".exam, .road").forEach((box) => renderMathInElement(box, {
      delimiters: [
        { left: "\\[", right: "\\]", display: true },
        { left: "\\(", right: "\\)", display: false },
      ],
      throwOnError: false,
    }));
    // Keep an opening bracket on the same line as the formula that follows it
    document.querySelectorAll(".exam .katex").forEach((katexEl) => {
      const k = katexEl.closest(".math") || katexEl;
      const prev = k.previousSibling;
      if (!prev || prev.nodeType !== 3 || !/\($/.test(prev.textContent)) return;
      prev.textContent = prev.textContent.slice(0, -1);
      const wrap = document.createElement("span");
      wrap.className = "nobr";
      k.before(wrap);
      wrap.append("(", k);
    });
  }
}

/* ---------- Fill every number and text that comes from the JSON ---------- */
function fillNumbers() {
  // <span data-text="paper.title">  -> plain text
  document.querySelectorAll("[data-text]").forEach((el) => {
    const v = getPath(DATA, el.dataset.text);
    if (v != null) el.textContent = v;
  });
  // <span data-num="key_numbers.n_respondents" data-fmt="int">  -> formatted number
  document.querySelectorAll("[data-num]").forEach((el) => {
    const v = getPath(DATA, el.dataset.num);
    const f = FORMATS[el.dataset.fmt] || String;
    if (v != null) el.textContent = f(v);
  });
  // Numbers that need a small calculation
  const calc = {
    "gap-neighbors": () => fmtDec(Math.abs(DATA.key_numbers.gap_p90_vs_zero_neighbors_ols), 2),
    "p90-per-km2": () => fmtDec(DATA.key_numbers.p90_exports_per_km2, 1),
    "n-countries": () => fmtInt(DATA.key_numbers.n_countries),
  };
  document.querySelectorAll("[data-calc]").forEach((el) => {
    const fn = calc[el.dataset.calc];
    if (fn) el.textContent = fn();
  });
  document.getElementById("paper-doi").href = DATA.paper.doi;
  document.getElementById("paper-doi").textContent = DATA.paper.doi.replace(/^https?:\/\//, "");
}

/* =========================================================================
   MAPS (Home and Data pages)
   Country outlines come from data/africa_map.js (geometry only, Natural Earth).
   The colours come from country_summary in the JSON (script 04).
   ========================================================================= */
const MAP_METRICS = {
  exposure: {
    label: "Average exposure, ln(1 + slaves exported per km²)",
    field: "mean_ln_export_area",
    ramp: ["#f7ead6", "#efbf82", "#d9843f", "#ad4721", "#5e1a10"],
    fmt: (v) => fmtDec(v, 2),
  },
  respondents: {
    label: "Survey respondents",
    field: "n_respondents",
    ramp: ["#e4f1f4", "#a3cfd9", "#4f9fb4", "#1d708a", "#0d3f4f"],
    fmt: fmtInt,
  },
};
const maps = {};

/* Colour at position t (0 to 1) along a list of colours */
function rampColor(ramp, t) {
  const x = Math.min(Math.max(t, 0), 1) * (ramp.length - 1);
  const i = Math.min(Math.floor(x), ramp.length - 2), f = x - i;
  const hex = (h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));
  const a = hex(ramp[i]), b = hex(ramp[i + 1]);
  return `rgb(${a.map((v, k) => Math.round(v + (b[k] - v) * f)).join(",")})`;
}
const countryRow = (iso) => DATA.country_summary.find((r) => r.iso === iso);

function buildMaps() {
  ["hero-map", "data-map", "loo-map"].forEach(buildMap);
  const seg = document.getElementById("map-metric");
  if (seg) wireSegmented(seg, (btn) => {
    document.getElementById("data-map").dataset.metric = btn.dataset.metric;
    colorMap("data-map");
  });
}

function buildMap(id) {
  const wrap = document.getElementById(id);
  if (!wrap) return;
  if (!window.AFRICA_MAP) { wrap.closest("figure, .card").hidden = true; return; }
  const M = window.AFRICA_MAP, NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${M.width} ${M.height}`);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "Map of Africa with the survey countries coloured");
  const paths = {};
  // non-survey countries first, survey countries on top
  [...M.countries].sort((a, b) => (a.iso ? 1 : 0) - (b.iso ? 1 : 0)).forEach((c) => {
    const el = document.createElementNS(NS, "path");
    el.setAttribute("d", c.d);
    el.setAttribute("class", c.iso && countryRow(c.iso) ? "land sample" : "land");
    if (c.iso && countryRow(c.iso)) {
      el.dataset.iso = c.iso;
      el.setAttribute("tabindex", "0");
      paths[c.iso] = el;
    }
    svg.appendChild(el);
  });
  const tip = document.createElement("div");
  tip.className = "map-tip";
  tip.hidden = true;
  wrap.append(svg, tip);
  maps[id] = { wrap, svg, paths, tip };

  const show = (iso, evt) => {
    highlight(id, iso);
    const r = countryRow(iso);
    tip.innerHTML = "";
    const title = document.createElement("strong");
    title.textContent = r.country;
    tip.appendChild(title);
    tipLines(id, r).forEach((t, i, all) => {
      const line = document.createElement("span");
      line.textContent = t;
      if (i === all.length - 1 && t.startsWith("Click")) line.className = "tip-action";
      tip.appendChild(line);
    });
    tip.hidden = false;
    const box = wrap.getBoundingClientRect();
    let x, y;
    if (evt && evt.clientX) { x = evt.clientX - box.left; y = evt.clientY - box.top; }
    else { const b = paths[iso].getBoundingClientRect(); x = b.left + b.width / 2 - box.left; y = b.top + b.height / 2 - box.top; }
    tip.style.left = `${Math.min(Math.max(x, 110), box.width - 110)}px`;
    tip.style.top = `${y}px`;
  };
  const hide = () => { tip.hidden = true; highlight(id, null); };
  Object.entries(paths).forEach(([iso, el]) => {
    el.addEventListener("click", () => selectCountry(iso));
    el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); selectCountry(iso); } });
    el.addEventListener("pointermove", (e) => show(iso, e));
    el.addEventListener("pointerleave", hide);
    el.addEventListener("focus", () => show(iso));
    el.addEventListener("blur", hide);
  });
  colorMap(id);
}

/* Text of the tooltip: on the Robustness map it shows the estimate without the country */
function tipLines(id, r) {
  if (id === "loo-map") {
    const row = DATA.leave_one_country_out.find((x) =>
      x.outcome_id === state.looOutcome && x.method === state.looMethod && x.dropped_iso === r.iso);
    if (!row) return ["Not available for this trust measure (the question was not asked here)"];
    return [
      `Without ${r.country}: ${fmtCoef(row.coef)}`,
      `95% CI ${fmtCI(row.ci_low, row.ci_high)}`,
      state.looCountry === r.iso ? "Click to put it back" : "Click to leave it out",
    ];
  }
  return [
    `Average exposure: ${fmtDec(r.mean_ln_export_area, 2)}`,
    `Respondents with no recorded slave exports: ${fmtDec(r.share_no_exports * 100, 0)}%`,
    `${fmtInt(r.n_respondents)} respondents, ${fmtInt(r.n_ethnic_groups)} ethnic groups`,
    `Click to see the results without ${r.country}`,
  ];
}

/* Clicking a country anywhere selects it on the Robustness page */
function selectCountry(iso) {
  const onLoo = currentPage().id === "robustness";
  state.looCountry = onLoo && state.looCountry === iso ? "NONE" : iso;
  document.getElementById("loo-country").value = state.looCountry;
  updateLeaveOneOut();
  if (!onLoo) location.hash = "robustness";
}

function highlight(id, iso) {
  const m = maps[id];
  Object.entries(m.paths).forEach(([k, el]) => el.classList.toggle("hl", k === iso));
  if (id === "data-map") document.querySelectorAll("#rank-list li").forEach((li) => li.classList.toggle("hl", li.dataset.iso === iso));
}

function colorMap(id) {
  const m = maps[id];
  if (!m) return;
  if (m.wrap.dataset.metric === "select") {
    // Robustness map: the dropped country in terracotta, the others in blue
    Object.entries(m.paths).forEach(([iso, el]) => {
      const available = DATA.leave_one_country_out.some((x) =>
        x.outcome_id === state.looOutcome && x.method === state.looMethod && x.dropped_iso === iso);
      el.style.fill = iso === state.looCountry ? COLORS.warm : available ? "#9fcbd7" : "#d9d9de";
      el.classList.toggle("dropped", iso === state.looCountry);
    });
    return;
  }
  const metric = MAP_METRICS[m.wrap.dataset.metric];
  const rows = DATA.country_summary;
  const max = Math.max(...rows.map((r) => r[metric.field]));
  Object.entries(m.paths).forEach(([iso, el]) => {
    el.style.fill = rampColor(metric.ramp, countryRow(iso)[metric.field] / max);
  });

  // Legend: colour bar from 0 to the largest value
  const legend = document.querySelector(`[data-legend-for="${id}"]`);
  if (legend) {
    legend.innerHTML = "";
    const label = document.createElement("span");
    label.className = "legend-label";
    label.textContent = metric.label;
    const bar = document.createElement("span");
    bar.className = "legend-bar";
    bar.style.background = `linear-gradient(90deg, ${metric.ramp.join(", ")})`;
    const ticks = document.createElement("span");
    ticks.className = "legend-ticks";
    const t0 = document.createElement("span"); t0.textContent = metric.fmt(0);
    const t1 = document.createElement("span"); t1.textContent = metric.fmt(max);
    ticks.append(t0, t1);
    legend.append(label, bar, ticks);
  }

  // Ranked bars next to the map on the Data page
  if (id === "data-map") {
    const list = document.getElementById("rank-list");
    list.innerHTML = "";
    [...rows].sort((a, b) => b[metric.field] - a[metric.field]).forEach((r) => {
      const li = document.createElement("li");
      li.dataset.iso = r.iso;
      li.tabIndex = 0;
      const name = document.createElement("span"); name.className = "rank-name"; name.textContent = r.country;
      const track = document.createElement("span"); track.className = "rank-track";
      const fill = document.createElement("span"); fill.className = "rank-fill";
      fill.style.width = `${(r[metric.field] / max) * 100}%`;
      fill.style.background = rampColor(metric.ramp, r[metric.field] / max);
      track.appendChild(fill);
      const val = document.createElement("span"); val.className = "rank-val"; val.textContent = metric.fmt(r[metric.field]);
      li.append(name, track, val);
      li.addEventListener("pointerenter", () => highlight(id, r.iso));
      li.addEventListener("pointerleave", () => highlight(id, null));
      li.addEventListener("focus", () => highlight(id, r.iso));
      li.addEventListener("blur", () => highlight(id, null));
      list.appendChild(li);
    });
  }
}

/* ---------- Numbers in the exam questions ----------
   The question texts contain placeholders such as {{b_ols}} (plain text) or
   {{$b_ols}} (inside a formula). Each placeholder is replaced by the value
   below, read from the JSON file and rounded. */
function quizValues() {
  const nb = "trust_neighbors";
  const kn = DATA.key_numbers;
  const ols = mainResult(nb, "ols");
  const olsIV = mainResult(nb, "ols_iv_sample");
  const iv = mainResult(nb, "iv");
  const diag = DATA.iv_diagnostics.find((r) => r.outcome_id === nb);
  const ext = extRows(nb);                                   // specifications (1)-(4)
  const loo = (o, m, iso) => DATA.leave_one_country_out.find((r) => r.outcome_id === o && r.method === m && r.dropped_iso === iso);
  const looCoefs = (o, m) => DATA.leave_one_country_out
    .filter((r) => r.outcome_id === o && r.method === m && r.dropped_iso !== "NONE").map((r) => r.coef);
  const rel = mainResult("trust_relatives", "ols");
  const benRel = loo("trust_relatives", "OLS", "BEN");
  const v = {
    // name: [value, decimals]
    n_countries: [kn.n_countries, 0],
    mean_y: [kn.mean_trust_neighbors, 2], sd_y: [kn.sd_trust_neighbors, 2],
    mean_x: [kn.mean_ln_export_area, 2], sd_x: [kn.sd_ln_export_area, 2],
    b_ols: [ols.coef, 3], se_ols: [ols.se, 3], n_ols: [ols.N, 0],
    n_eth: [kn.n_ethnic_groups, 0], n_distr: [kn.n_districts_neighbors, 0],
    b_ols_abs2: [Math.abs(ols.coef), 2],
    effect: [ols.coef * kn.sd_ln_export_area, 2],
    effect_sd: [(ols.coef * kn.sd_ln_export_area) / kn.sd_trust_neighbors, 2],
    t_ols: [ols.coef / ols.se, 1],
    n_iv: [iv.N, 0], b_olsiv: [olsIV.coef, 3], se_olsiv: [olsIV.se, 3],
    b_iv: [iv.coef, 3], se_iv: [iv.se, 3], hausman: [diag.hausman_p, 2],
    pct_diff: [(iv.coef / olsIV.coef - 1) * 100, 0], diff: [iv.coef - olsIV.coef, 3],
    fs_pi: [diag.first_stage_coef, 5], fs_se: [diag.first_stage_se, 5], fs_F: [diag.first_stage_F, 1],
    fs_100: [Math.abs(diag.first_stage_coef_per_100km), 2],
    n_rel: [mainResult("trust_relatives", "iv").N, 0],
    lo4_2: [ext[3].ar_lower, 2], hi4_2: [ext[3].ar_upper, 2],
    n_loo_nb: [looCoefs(nb, "OLS").length, 0],
    // Data page
    n_resp: [kn.n_respondents, 0],
    p90_x: [kn.p90_ln_export_area, 2], p90_km2: [kn.p90_exports_per_km2, 1],
    // Main result and Effect size
    gap_nb: [Math.abs(kn.gap_p90_vs_zero_ols[nb]), 2],
    gap_sd: [Math.abs(kn.gap_p90_vs_zero_ols[nb]) / kn.sd_trust_neighbors, 2],
    ci_lo: [ols.ci_low, 3], ci_hi: [ols.ci_high, 3],
    // Robustness (leave one country out)
    ben_x: [countryRow("BEN").mean_ln_export_area, 2],
    loo_ben_nb: [loo(nb, "OLS", "BEN").coef, 3],
    loo_ben_nb_iv: [loo(nb, "IV", "BEN").coef, 3],
    b_rel: [rel.coef, 3], se_rel: [rel.se, 3],
    loo_ben_rel: [benRel.coef, 3], loo_ben_rel_se: [benRel.se, 3], loo_ben_rel_p: [benRel.p_value, 3],
    loo_ben_rel_lo: [benRel.ci_low, 3], loo_ben_rel_hi: [benRel.ci_high, 3],
    ols_min: [Math.min(...looCoefs(nb, "OLS")), 3], ols_max: [Math.max(...looCoefs(nb, "OLS")), 3],
    iv_min: [Math.min(...looCoefs(nb, "IV")), 3], iv_max: [Math.max(...looCoefs(nb, "IV")), 3],
  };
  ext.forEach((r, i) => {
    const k = i + 1;
    v["F" + k] = [r.first_stage_F, 1];
    v["R2_" + k] = [r.partial_R2 * 100, 1];
    v["b" + k] = [r.coef, 3];
    v["se" + k] = [r.se, 3];
    v["lo" + k] = [r.ar_lower, 3];
    v["hi" + k] = [r.ar_upper, 3];
  });
  return v;
}

function fillQuizNumbers() {
  const v = quizValues();
  const format = (key, tex) => {
    if (!v[key]) { console.warn("Unknown placeholder:", key); return "?"; }
    const [value, d] = v[key];
    let s = Math.abs(value).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
    if (Number(s.replace(/,/g, "")) !== 0 && value < 0) s = "-" + s;
    // inside a formula: TeX minus and thousands separator; in the text: typographic minus
    return tex ? s.replace(/,/g, "{,}") : s.replace("-", MINUS);
  };
  const nodes = [];
  document.querySelectorAll(".exam, .road").forEach((box) => {
    const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) if (walker.currentNode.nodeValue.includes("{{")) nodes.push(walker.currentNode);
  });
  nodes.forEach((n) => {
    n.nodeValue = n.nodeValue.replace(/\{\{(\$?)(\w+)\}\}/g, (m, tex, key) => format(key, tex === "$"));
  });
}

/* ---------- Segmented controls (toggle buttons) ---------- */
function makeOutcomeButtons(containerId, current, onChange) {
  const box = document.getElementById(containerId);
  box.innerHTML = "";
  DATA.outcomes.forEach((o) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = o.outcome_label;
    b.dataset.value = o.outcome_id;
    if (o.outcome_id === current) b.classList.add("active");
    box.appendChild(b);
  });
  wireSegmented(box, (btn) => onChange(btn.dataset.value));
}
function wireSegmented(box, onChange) {
  box.querySelectorAll("button").forEach((btn) =>
    btn.addEventListener("click", () => {
      box.querySelectorAll("button").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      onChange(btn);
    }));
}

/* =========================================================================
   RESULTS TABLE  (§4)
   ========================================================================= */
function buildTable() {
  wireSegmented(document.getElementById("table-model"), (btn) => {
    state.tableModel = btn.dataset.model;
    renderTable();
  });
  renderTable();
}

function renderTable() {
  const models = ["ols", "iv", "iv_table6"];
  // Common scale for the small interval charts, so switching method shows the change in width
  const all = DATA.main_results.filter((r) => models.includes(r.model));
  let lo = Math.min(...all.map((r) => r.ci_low), 0);
  let hi = Math.max(...all.map((r) => r.ci_high), 0);
  const pad = (hi - lo) * 0.06; lo -= pad; hi += pad;
  const pos = (v) => ((v - lo) / (hi - lo)) * 100;

  const rows = DATA.outcomes.map((o) => {
    const r = mainResult(o.outcome_id, state.tableModel);
    return `<tr>
      <td class="left">${o.outcome_label}</td>
      <td class="coef">${fmtCoef(r.coef)}</td>
      <td>${fmtCI(r.ci_low, r.ci_high)}</td>
      <td class="ci-plot" title="${fmtCoef(r.coef)}, 95% CI ${fmtCI(r.ci_low, r.ci_high)}">
        <div class="ci-track">
          <span class="ci-zero" style="left:${pos(0)}%"></span>
          <span class="ci-bar" style="left:${pos(r.ci_low)}%;width:${pos(r.ci_high) - pos(r.ci_low)}%"></span>
          <span class="ci-dot" style="left:${pos(r.coef)}%"></span>
        </div>
      </td>
      <td class="col-p">${fmtP(r.p_value)}</td>
      <td class="stars">${r.stars || ""}</td>
      <td>${fmtInt(r.N)}</td>
    </tr>`;
  });
  const tbody = document.querySelector("#results-table tbody");
  // Re-use rows when they exist, so the little bars animate
  if (tbody.children.length === rows.length) {
    rows.forEach((html, i) => {
      const tmp = document.createElement("tbody");
      tmp.innerHTML = html;
      const newRow = tmp.firstElementChild;
      const oldRow = tbody.children[i];
      [...newRow.children].forEach((cell, j) => {
        if (cell.classList.contains("ci-plot")) {
          const o = oldRow.children[j];
          o.title = cell.title;
          ["ci-zero", "ci-bar", "ci-dot"].forEach((c) =>
            (o.querySelector("." + c).style.cssText = cell.querySelector("." + c).style.cssText));
        } else {
          oldRow.children[j].innerHTML = cell.innerHTML;
        }
      });
    });
  } else {
    tbody.innerHTML = rows.join("");
  }
  document.getElementById("method-note").innerHTML = METHOD_NOTE[state.tableModel];
}

/* =========================================================================
   CHART DEFAULTS AND A SMALL PLUGIN FOR CONFIDENCE INTERVALS
   ========================================================================= */
function setupChartDefaults() {
  Chart.defaults.font.family = '"Latin Modern", Georgia, serif';
  Chart.defaults.font.size = 13;
  Chart.defaults.color = COLORS.ink2;
  Chart.defaults.plugins.legend.display = false;
  Chart.defaults.plugins.tooltip.backgroundColor = "rgba(29,29,31,0.92)";
  Chart.defaults.plugins.tooltip.padding = 10;
  Chart.defaults.plugins.tooltip.cornerRadius = 10;
  Chart.defaults.plugins.tooltip.titleFont = { weight: "bold", size: 13 };
  Chart.defaults.plugins.tooltip.bodyFont = { size: 13 };
  Chart.defaults.plugins.tooltip.displayColors = false;
  Chart.register(intervalPlugin);
}

/* Draws: vertical reference lines (zero, full sample, F = 10), horizontal
   interval lines behind the dots, and value labels at the end of bars. */
const intervalPlugin = {
  id: "intervals",
  beforeDatasetsDraw(chart, args, opts) {
    const { ctx, chartArea: area, scales } = chart;
    const x = scales.x;
    ctx.save();
    (opts.vlines || []).forEach((l) => {
      const px = x.getPixelForValue(l.value);
      if (px < area.left - 1 || px > area.right + 1) return;
      ctx.beginPath();
      ctx.setLineDash(l.dash || []);
      ctx.strokeStyle = l.color || COLORS.ink3;
      ctx.lineWidth = l.width || 1;
      ctx.moveTo(px, area.top);
      ctx.lineTo(px, area.bottom);
      ctx.stroke();
      if (l.label) {
        ctx.setLineDash([]);
        ctx.fillStyle = l.labelColor || COLORS.ink2;
        ctx.font = '13px "Latin Modern", Georgia, serif';
        ctx.textAlign = l.align || "center";
        ctx.textBaseline = "bottom";
        ctx.fillText(l.label, px, area.top - 4);
      }
    });
    ctx.setLineDash([]);
    chart.data.datasets.forEach((ds, di) => {
      if (!ds.intervals) return;
      chart.getDatasetMeta(di).data.forEach((pt, i) => {
        const iv = ds.intervals[i];
        if (!iv) return;
        const x1 = Math.max(x.getPixelForValue(iv[0]), area.left);
        const x2 = Math.min(x.getPixelForValue(iv[1]), area.right);
        ctx.beginPath();
        ctx.strokeStyle = ds.intervalColors ? ds.intervalColors[i] : COLORS.ink3;
        ctx.lineWidth = ds.intervalWidths ? ds.intervalWidths[i] : 2;
        ctx.lineCap = "round";
        ctx.moveTo(x1, pt.y);
        ctx.lineTo(x2, pt.y);
        ctx.stroke();
      });
    });
    ctx.restore();
  },
  afterDatasetsDraw(chart, args, opts) {
    if (!opts.valueLabels) return;
    const { ctx } = chart;
    ctx.save();
    ctx.font = '14px "Latin Modern", Georgia, serif';
    ctx.fillStyle = COLORS.ink;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    chart.getDatasetMeta(0).data.forEach((bar, i) => {
      ctx.fillText(opts.valueLabels[i], bar.x + 6, bar.y);
    });
    ctx.restore();
  },
};

/* A "nice" axis range that includes every interval and zero */
function rangeWithZero(values, padShare = 0.08) {
  let lo = Math.min(0, ...values);
  let hi = Math.max(0, ...values);
  const pad = (hi - lo) * padShare;
  return { min: lo - pad, max: hi + pad };
}

const axisTitle = (text) => ({ display: true, text, color: COLORS.ink2, font: { size: 13.5, style: "italic" } });

/* =========================================================================
   MAIN CHART: binned scatter  (§3)
   ========================================================================= */
function binData(outcomeId) {
  const pts = DATA.binscatter.filter((r) => r.outcome_id === outcomeId).sort((a, b) => a.bin - b.bin);
  const slope = pts[0].slope;
  // The fitted line passes through the average of the points (the bins have equal size)
  const mx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
  const my = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  const xs = pts.map((p) => p.x);
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  return {
    pts,
    slope,
    line: [
      { x: x0, y: my + slope * (x0 - mx) },
      { x: x1, y: my + slope * (x1 - mx) },
    ],
  };
}

function buildBinscatter() {
  makeOutcomeButtons("bin-outcome", state.binOutcome, (id) => {
    state.binOutcome = id;
    updateBinscatter();
  });
  const d = binData(state.binOutcome);
  charts.bin = new Chart(document.getElementById("chart-binscatter"), {
    type: "scatter",
    data: {
      datasets: [
        {
          label: "bins",
          data: d.pts.map((p) => ({ x: p.x, y: p.y, bin: p.bin })),
          backgroundColor: COLORS.ink,
          borderColor: COLORS.white,
          borderWidth: 2,
          pointRadius: 6,
          pointHoverRadius: 9,
          pointHitRadius: 12,
          order: 1,
        },
        {
          label: "fit",
          type: "line",
          data: d.line,
          borderColor: COLORS.warm,
          borderWidth: 2.5,
          borderDash: [7, 5],
          pointRadius: 0,
          pointHitRadius: 0,
          order: 2,
        },
      ],
    },
    options: {
      maintainAspectRatio: false,
      animation: { duration: 500 },
      layout: { padding: { top: 10, right: 10 } },
      scales: {
        x: {
          title: axisTitle("Exposure to the slave trade, net of controls"),
          grid: { color: COLORS.grid }, border: { display: false },
          ticks: { callback: (v) => fmtDec(v, 1) },
        },
        y: {
          title: axisTitle("Trust, net of controls"),
          grid: { color: COLORS.grid }, border: { display: false },
          ticks: { callback: (v) => fmtDec(v, 2) },
        },
      },
      plugins: {
        tooltip: {
          filter: (item) => item.datasetIndex === 0,
          callbacks: {
            title: (items) => `Group ${items[0].raw.bin} of ${items[0].dataset.data.length}`,
            label: (item) => [
              `Exposure: ${fmtDec(item.raw.x, 2)}`,
              `Trust: ${fmtDec(item.raw.y, 2)}`,
              "(both relative to similar people)",
            ],
          },
        },
      },
    },
  });
  updateBinSentence(d);
}

function updateBinscatter() {
  const d = binData(state.binOutcome);
  charts.bin.data.datasets[0].data = d.pts.map((p) => ({ x: p.x, y: p.y, bin: p.bin }));
  charts.bin.data.datasets[1].data = d.line;
  charts.bin.update();
  updateBinSentence(d);
}

function updateBinSentence(d) {
  const id = state.binOutcome;
  document.getElementById("bin-sentence").innerHTML =
    `Moving from no slave exports to the 90th percentile of exposure is associated with ` +
    `<strong>${fmtDec(gapP90(id), 2)} points</strong> less trust in ${OUTCOME_PHRASE[id]} on a 0–3 scale ` +
    `<span class="muted">(slope of the dashed line, the OLS coefficient: ${fmtCoef(d.slope)})</span>.`;
}

/* =========================================================================
   SECOND CHART: leave one country out  (§5)
   ========================================================================= */
function buildLeaveOneOut() {
  // Trust measure dropdown
  const selOutcome = document.getElementById("loo-outcome");
  DATA.outcomes.forEach((o) => selOutcome.add(new Option(o.outcome_label, o.outcome_id)));
  selOutcome.value = state.looOutcome;
  selOutcome.addEventListener("change", () => { state.looOutcome = selOutcome.value; updateLeaveOneOut(); });

  // Country dropdown (every country that appears in the data)
  const selCountry = document.getElementById("loo-country");
  selCountry.add(new Option("No country excluded (full estimation sample)", "NONE"));
  const countries = new Map();
  DATA.leave_one_country_out.forEach((r) => { if (r.dropped_iso !== "NONE") countries.set(r.dropped_iso, r.dropped_country); });
  [...countries.entries()].sort((a, b) => a[1].localeCompare(b[1]))
    .forEach(([iso, name]) => selCountry.add(new Option(name, iso)));
  selCountry.value = state.looCountry;
  selCountry.addEventListener("change", () => { state.looCountry = selCountry.value; updateLeaveOneOut(); });

  // OLS / IV buttons
  wireSegmented(document.getElementById("loo-method"), (btn) => { state.looMethod = btn.dataset.method; updateLeaveOneOut(); });

  charts.loo = new Chart(document.getElementById("chart-loo"), {
    type: "scatter",
    data: { datasets: [{ data: [] }] },
    options: {
      maintainAspectRatio: false,
      animation: { duration: 400 },
      layout: { padding: { top: 22, right: 12 } },
      scales: {
        x: {
          title: axisTitle("Estimated coefficient on slave exports"),
          grid: { color: COLORS.grid }, border: { display: false },
          ticks: { callback: (v) => fmtDec(v, 2) },
        },
        y: {
          type: "linear", reverse: true, grid: { display: false }, border: { display: false },
          ticks: { stepSize: 1, autoSkip: false, color: COLORS.ink, font: { size: 13 } },
        },
      },
      plugins: {
        tooltip: {
          callbacks: {
            title: (items) => `Without ${items[0].raw.country}`,
            label: (item) => [
              `Estimate: ${fmtCoef(item.raw.x)}`,
              `95% CI: ${fmtCI(item.raw.lo, item.raw.hi)}`,
              item.raw.sig ? "Significant at 5%" : "Not significant at 5%",
            ],
          },
        },
      },
      onClick: (evt, elements) => {
        if (!elements.length) return;
        const p = charts.loo.data.datasets[0].data[elements[0].index];
        state.looCountry = state.looCountry === p.iso ? "NONE" : p.iso;
        document.getElementById("loo-country").value = state.looCountry;
        updateLeaveOneOut();
      },
      onHover: (evt, elements) => { evt.native.target.style.cursor = elements.length ? "pointer" : "default"; },
    },
  });
  updateLeaveOneOut();
}

function updateLeaveOneOut() {
  const rows = DATA.leave_one_country_out.filter(
    (r) => r.outcome_id === state.looOutcome && r.method === state.looMethod);
  const full = rows.find((r) => r.dropped_iso === "NONE");
  const drops = rows.filter((r) => r.dropped_iso !== "NONE").sort((a, b) => a.coef - b.coef);
  const sel = state.looCountry;

  const points = drops.map((r, i) => ({
    x: r.coef, y: i, lo: r.ci_low, hi: r.ci_high, iso: r.dropped_iso,
    country: r.dropped_country, sig: r.significant_5pct,
  }));
  const isSel = (p) => p.iso === sel;
  const ds = charts.loo.data.datasets[0];
  ds.data = points;
  ds.intervals = points.map((p) => [p.lo, p.hi]);
  ds.intervalColors = points.map((p) => (isSel(p) ? COLORS.warm : "#c7c7cc"));
  ds.intervalWidths = points.map((p) => (isSel(p) ? 3 : 2));
  ds.pointRadius = points.map((p) => (isSel(p) ? 8 : 5.5));
  ds.pointHoverRadius = points.map((p) => (isSel(p) ? 9 : 7.5));
  ds.pointHitRadius = 10;
  ds.backgroundColor = points.map((p) => (!p.sig ? COLORS.white : isSel(p) ? COLORS.warm : COLORS.accent));
  ds.borderColor = points.map((p) => (isSel(p) ? COLORS.warm : COLORS.accent));
  ds.borderWidth = points.map((p) => (p.sig ? 2 : 1.5));
  ds.pointBorderColor = ds.borderColor;

  const opts = charts.loo.options;
  const r = rangeWithZero(points.flatMap((p) => [p.lo, p.hi]).concat(full.ci_low, full.ci_high), 0.05);
  opts.scales.x.suggestedMin = r.min;
  opts.scales.x.suggestedMax = r.max;
  opts.scales.y.min = -0.6;
  opts.scales.y.max = points.length - 0.4;
  opts.scales.y.afterBuildTicks = (axis) => { axis.ticks = points.map((_, i) => ({ value: i })); };
  opts.scales.y.ticks.callback = (v) => (Number.isInteger(v) && points[v] ? points[v].country : "");
  opts.scales.y.ticks.color = (ctx) => (points[ctx.tick.value] && isSel(points[ctx.tick.value]) ? COLORS.warm : COLORS.ink);
  opts.plugins.intervals = {
    vlines: [
      { value: 0, color: COLORS.ink3, width: 1 },
      { value: full.coef, color: COLORS.ink, width: 1.2, dash: [5, 4], label: `Full sample: ${fmtCoef(full.coef)}`, labelColor: COLORS.ink },
    ],
  };
  charts.loo.update();
  colorMap("loo-map");

  // Sentence under the chart
  const label = outcomeLabel(state.looOutcome).toLowerCase();
  const neg = drops.filter((d) => d.coef < 0).length;
  const sig = drops.filter((d) => d.significant_5pct).length;
  const n = drops.length;
  const negText = neg === n ? `all ${n} estimates stay below zero` : `${neg} of ${n} estimates stay below zero`;
  let text;
  const chosen = drops.find((d) => d.dropped_iso === sel);
  if (sel !== "NONE" && chosen) {
    text = `Without <strong>${chosen.dropped_country}</strong>, the ${state.looMethod} estimate for trust in ${OUTCOME_PHRASE[state.looOutcome]} is ` +
      `<strong>${fmtCoef(chosen.coef)}</strong> (95% CI ${fmtCI(chosen.ci_low, chosen.ci_high)}), compared with ${fmtCoef(full.coef)} in the full estimation sample.`;
  } else if (sel !== "NONE") {
    const name = document.getElementById("loo-country").selectedOptions[0].text;
    text = `${name} can only be dropped for trust in the local council: the survey there only asked that question.`;
  } else {
    text = `Whichever country we drop, ${negText}, and ${sig} of ${n} remain statistically significant at 5%.`;
  }
  document.getElementById("loo-sentence").innerHTML = text;
}

/* =========================================================================
   EXTENSION: geographic controls  (§6)
   ========================================================================= */
function extRows(outcomeId) {
  return DATA.extension_iv.filter((r) => r.outcome_id === outcomeId).sort((a, b) => a.spec_id - b.spec_id);
}
const excludesZero = (r) => r.ar_upper < 0 || r.ar_lower > 0;

function buildExtension() {
  makeOutcomeButtons("ext-outcome", state.extOutcome, (id) => { state.extOutcome = id; updateExtension(); });

  // List of the four specifications, with labels from the JSON
  const specs = extRows(state.extOutcome);
  document.getElementById("spec-list").innerHTML =
    specs.map((s) => `<li><span>(${s.spec_id})</span>${s.spec_label}</li>`).join("");
  const specTick = (v) => (Number.isInteger(v) && specs[v] ? `(${specs[v].spec_id})` : "");

  charts.ext = new Chart(document.getElementById("chart-ext"), {
    type: "scatter",
    data: { datasets: [{ data: [] }] },
    options: {
      maintainAspectRatio: false,
      animation: { duration: 400 },
      layout: { padding: { top: 22, right: 12 } },
      scales: {
        x: {
          title: axisTitle("IV estimate with Anderson–Rubin 95% interval"),
          grid: { color: COLORS.grid }, border: { display: false },
          ticks: { callback: (v) => fmtDec(v, 1) },
        },
        y: {
          type: "linear", reverse: true, min: -0.6, max: specs.length - 0.4,
          afterBuildTicks: (axis) => { axis.ticks = specs.map((_, i) => ({ value: i })); },
          grid: { display: false }, border: { display: false },
          ticks: { stepSize: 1, callback: specTick, color: COLORS.ink, font: { size: 13.5 } },
        },
      },
      plugins: {
        tooltip: {
          callbacks: {
            title: (items) => `(${items[0].raw.spec}) ${items[0].raw.label}`,
            label: (item) => [
              `Estimate: ${fmtCoef(item.raw.x)}`,
              `Anderson–Rubin 95%: ${fmtCI(item.raw.lo, item.raw.hi)}`,
              `Usual 95% CI: ${fmtCI(item.raw.cilo, item.raw.cihi)}`,
            ],
          },
        },
      },
    },
  });

  // First-stage F: the same instrument for all trust measures (relatives sample)
  charts.f = new Chart(document.getElementById("chart-f"), {
    type: "bar",
    data: {
      labels: specs.map((s) => `(${s.spec_id})`),
      datasets: [{
        data: specs.map((s) => s.first_stage_F),
        backgroundColor: specs.map((s) => (s.first_stage_F >= 10 ? COLORS.accent : COLORS.muted)),
        borderRadius: 4,
        barThickness: 16,
      }],
    },
    options: {
      indexAxis: "y",
      maintainAspectRatio: false,
      layout: { padding: { top: 22, right: 44 } },
      scales: {
        x: {
          beginAtZero: true, title: axisTitle("First-stage F"),
          grid: { color: COLORS.grid }, border: { display: false },
        },
        y: { grid: { display: false }, border: { display: false }, ticks: { color: COLORS.ink, font: { size: 13.5 } } },
      },
      plugins: {
        tooltip: {
          callbacks: {
            title: (items) => `(${specs[items[0].dataIndex].spec_id}) ${specs[items[0].dataIndex].spec_label}`,
            label: (item) => [
              `First-stage F: ${fmtDec(item.raw, 1)}`,
              `Partial R²: ${fmtDec(specs[item.dataIndex].partial_R2 * 100, 1)}%`,
            ],
          },
        },
        intervals: {
          vlines: [{ value: 10, color: COLORS.ink, dash: [5, 4], label: "F = 10" }],
          valueLabels: specs.map((s) => fmtDec(s.first_stage_F, 1)),
        },
      },
    },
  });
  updateExtension();
}

function updateExtension() {
  const rows = extRows(state.extOutcome);
  const points = rows.map((r, i) => ({
    x: r.coef, y: i, lo: r.ar_lower, hi: r.ar_upper, cilo: r.ci_low, cihi: r.ci_high,
    spec: r.spec_id, label: r.spec_label, excl: excludesZero(r),
  }));
  const ds = charts.ext.data.datasets[0];
  ds.data = points;
  ds.intervals = points.map((p) => [p.lo, p.hi]);
  ds.intervalColors = points.map(() => COLORS.accent);
  ds.pointRadius = 7;
  ds.pointHoverRadius = 9;
  ds.pointHitRadius = 10;
  ds.backgroundColor = points.map((p) => (p.excl ? COLORS.accent : COLORS.white));
  ds.borderColor = COLORS.accent;
  ds.borderWidth = 2;
  const r = rangeWithZero(points.flatMap((p) => [p.lo, p.hi]), 0.05);
  charts.ext.options.scales.x.suggestedMin = r.min;
  charts.ext.options.scales.x.suggestedMax = r.max;
  charts.ext.options.plugins.intervals = { vlines: [{ value: 0, color: COLORS.ink3, label: "0" }] };
  charts.ext.update();

  // Sentence under the charts
  const first = rows[0], last = rows[rows.length - 1];
  const neg = rows.filter((x) => x.coef < 0).length;
  const excl = rows.filter(excludesZero).length;
  const coefs = rows.map((x) => x.coef);
  const negText = neg === rows.length
    ? `stays negative in all ${rows.length} versions (from ${fmtCoef(Math.max(...coefs))} to ${fmtCoef(Math.min(...coefs))})`
    : `is negative in ${neg} of ${rows.length} versions`;
  document.getElementById("ext-sentence").innerHTML =
    `For trust in ${OUTCOME_PHRASE[state.extOutcome]}, the estimate ${negText}, ` +
    `and the robust interval excludes zero in <strong>${excl} of ${rows.length}</strong>. ` +
    `But the instrument gets weaker: the first-stage F falls from ${fmtDec(first.first_stage_F, 1)} to ` +
    `<strong>${fmtDec(last.first_stage_F, 1)}</strong>, so the estimates become less precise.`;
}
