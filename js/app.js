const KIND_ORDER = ["native", "platform", "optional"];

const OS_FILTERS = [
  { id: "aix",   label: "AIX" },
  { id: "ibmi",  label: "IBM i" },
  { id: "linux", label: "Linux" },
  { id: "ocp",   label: "OpenShift" },
];

const state = {
  views: [],
  viewId: null,
  viewMeta: null,
  plays: {},
  playOrder: [],
  categories: [],
  products: [],
  connections: [],
  selectedId: null,
  query: "",
  laneFilter: null,
  osFilter: null,
  chromeBound: false,
  viewMode: "grid", // "grid" (radial map) | "architecture" | "network" | "availability"
  // Network view state
  netSelected: null,   // id of selected node in network view
  // Architecture view state
  archSelected: null,  // selected node id in architecture view
  // Availability view state
  availSystems: null,  // parsed available-systems.json
  availFilter: null,   // selected machine type id, or null = all
};

const els = {
  legend: document.getElementById("play-legend"),
  osFilter: document.getElementById("os-filter"),
  sidebar: document.getElementById("sidebar-inner"),
  reset: document.getElementById("reset-btn"),
  search: document.getElementById("search"),
  searchClear: document.getElementById("search-clear"),
  searchCount: document.getElementById("search-count"),
  footer: document.getElementById("footer-stats"),
  footerHint: document.getElementById("footer-hint"),
  theme: document.getElementById("theme-btn"),
  viewSwitch: document.getElementById("view-switch"),
  metaText: document.getElementById("meta-text"),
};

function playColor(playId) {
  return `var(--play-${playId})`;
}

function productById(id) {
  return state.products.find((p) => p.id === id);
}

function catFor(product) {
  return state.categories.find((c) => c.id === product.cat);
}

function matchesQuery(product, q) {
  if (!q) return true;
  const blob = [
    product.label,
    product.desc,
    product.value,
    ...(product.questions || []),
    ...(product.competitors || []),
    ...(product.differentiators || []),
  ]
    .join(" ")
    .toLowerCase();
  return blob.includes(q);
}

function neighborsOf(id) {
  return state.connections.filter((c) => c.from === id || c.to === id);
}

function otherEnd(conn, id) {
  return conn.from === id ? conn.to : conn.from;
}

function neighborCat(conn, id) {
  return productById(otherEnd(conn, id))?.cat;
}

function connectionsFor(id, cat = state.laneFilter) {
  const all = neighborsOf(id);
  if (!cat) return all;
  return all.filter((c) => neighborCat(c, id) === cat);
}

function selectProduct(id) {
  if (state.selectedId === id) {
    state.selectedId = null;
    state.laneFilter = null;
    if (OS_NODE_MAP[id]) state.osFilter = null;
  } else {
    state.selectedId = id;
    if (!OS_NODE_MAP[id]) state.osFilter = null;
  }
  renderLegend();
  renderOsFilter();
  renderSidebar();
  if (state.viewMode === "grid") applyMapHighlights();
}

// Returns the OS tag implied by the selected node (e.g. "os_aix" → "aix")
const OS_NODE_MAP = { os_aix: "aix", os_ibmi: "ibmi", os_linux: "linux", os_ocp: "ocp" };

function getConnectedIds(id) {
  const ids = new Set();
  for (const c of state.connections) {
    if (c.from === id) ids.add(c.to);
    if (c.to === id) ids.add(c.from);
  }
  return ids;
}

function productMatchesOs(product, osTag) {
  if (!osTag) return true;
  const os = product.os;
  if (!os || os.length === 0) return true; // agnostic — always included
  return os.includes(osTag);
}

function renderOsFilter() {
  if (!els.osFilter) return;
  els.osFilter.innerHTML = OS_FILTERS.map(({ id, label }) => {
    const active = state.osFilter === id;
    return `<button type="button" class="os-chip${active ? " is-active" : ""}" data-os="${id}" aria-pressed="${active}">${escapeHtml(label)}</button>`;
  }).join("");

  els.osFilter.querySelectorAll(".os-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      const os = chip.dataset.os;
      state.osFilter = state.osFilter === os ? null : os;
      if (state.selectedId && !OS_NODE_MAP[state.selectedId]) {
        state.selectedId = null;
      }
      renderOsFilter();
      renderLegend();
      renderSidebar();
      if (state.viewMode === "grid") applyMapHighlights();
    });
  });
}

function renderSidebar() {
  const selected = state.selectedId ? productById(state.selectedId) : null;
  if (!selected) {
    els.sidebar.innerHTML = `
      <div class="sb-empty">
        <p><strong>IBM Power Virtual Server Synergies Map</strong></p>
        <p style="margin-top: 8px;">Explore how PowerVS integrates across Operating Systems, Storage Tiers, Enterprise Backups, DR Replication, Workload Migration, and IBM Cloud Platform Services.</p>
        <p style="margin-top: 12px;">Click any component node on the map to inspect its architecture details, sales positioning, discovery questions, and active integrations.</p>
      </div>
    `;
    return;
  }

  const cat = catFor(selected);
  const conns = connectionsFor(selected.id, null);

  let connsHtml = "";
  if (conns.length > 0) {
    connsHtml = `
      <div class="sb-section">
        <div class="sb-section-title">Integrations (${conns.length})</div>
        <div class="sb-connections">
          ${conns
            .map((c) => {
              const otherId = otherEnd(c, selected.id);
              const other = productById(otherId);
              const otherCat = catFor(other);
              return `
                <div class="sb-conn-card" data-target="${otherId}">
                  <div class="sb-conn-head">
                    <span class="sb-conn-name">${escapeHtml(other.label)}</span>
                    <span class="sb-conn-badge">${c.kind}</span>
                  </div>
                  <div class="sb-conn-summary">${escapeHtml(c.summary)}</div>
                  ${c.sellerNote ? `<div class="sb-conn-note">${escapeHtml(c.sellerNote)}</div>` : ""}
                </div>
              `;
            })
            .join("")}
        </div>
      </div>
    `;
  }

  const OS_LABEL = { aix: "AIX", ibmi: "IBM i", linux: "Linux", ocp: "OpenShift" };
  const osTags = (selected.os || [])
    .map((o) => `<span class="play-pill os-pill os-pill--${o}">${OS_LABEL[o] || o}</span>`)
    .join("");

  els.sidebar.innerHTML = `
    <div class="sb-category">${escapeHtml(cat?.label || "")}</div>
    <div class="sb-title">${escapeHtml(selected.label)}</div>
    <div class="sb-tags">
      <span class="play-pill"><span class="dot" style="--play-color:${playColor(cat?.playId)}"></span>${escapeHtml(cat?.label || "")}</span>
      ${selected.hub ? `<span class="play-pill">Core Hub</span>` : ""}
      ${selected.status === "partner" ? `<span class="play-pill" style="color:var(--play-4)">Partner Offering</span>` : ""}
      ${selected.status === "restricted" ? `<span class="play-pill restricted-pill">⚠ Existing clients only — new deployments must use Power10 or Power11</span>` : ""}
      ${osTags}
    </div>

    <div class="sb-section">
      <div class="sb-section-title">Description</div>
      <div class="sb-description">${escapeHtml(selected.desc)}</div>
    </div>

    ${
      selected.supportedVersions && selected.supportedVersions.length > 0
        ? `
      <div class="sb-section">
        <div class="sb-section-title">
          Supported Versions
          <a class="sb-section-docs-link" href="${escapeHtml(selected.docsUrl)}" target="_blank" rel="noopener noreferrer" title="IBM Documentation">
            <svg width="11" height="11" viewBox="0 0 16 16" fill="currentColor"><path d="M10 2v1.5h2.44L6.97 9.03l1.06 1.06 5.47-5.47V7H15V2h-5z"/><path d="M13 13.5H3v-10h4.5V2H3a1.5 1.5 0 0 0-1.5 1.5v10A1.5 1.5 0 0 0 3 15h10a1.5 1.5 0 0 0 1.5-1.5V9h-1.5v4.5z"/></svg>
          </a>
        </div>
        <table class="sb-tier-table">
          <thead>
            <tr>
              <th>Version</th>
              <th>Min TL / TR</th>
              <th>Hardware</th>
              <th>Stock Image</th>
            </tr>
          </thead>
          <tbody>
            ${selected.supportedVersions.map((v) => `
              <tr>
                <td><span class="sb-tier-badge sb-version-badge">${escapeHtml(v.version)}</span></td>
                <td>${escapeHtml(v.tls)}</td>
                <td style="font-size:11px">${escapeHtml(v.hardware)}</td>
                <td>${v.stockImage ? '<span class="sb-version-yes">✓ Yes</span>' : '<span class="sb-version-no">BYOL</span>'}</td>
              </tr>
              <tr class="sb-tier-notes-row">
                <td colspan="4">${escapeHtml(v.notes)}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    `
        : ""
    }

    ${
      selected.softwareTiers && selected.softwareTiers.length > 0
        ? `
      <div class="sb-section">
        <div class="sb-section-title">
          IBM i Software Tiers (Virtual Software Tiers)
          <a class="sb-section-docs-link" href="https://cloud.ibm.com/docs/power-iaas?topic=power-iaas-ibmi-vsw-tiers" target="_blank" rel="noopener noreferrer" title="IBM Documentation">
            <svg width="11" height="11" viewBox="0 0 16 16" fill="currentColor"><path d="M10 2v1.5h2.44L6.97 9.03l1.06 1.06 5.47-5.47V7H15V2h-5z"/><path d="M13 13.5H3v-10h4.5V2H3a1.5 1.5 0 0 0-1.5 1.5v10A1.5 1.5 0 0 0 3 15h10a1.5 1.5 0 0 0 1.5-1.5V9h-1.5v4.5z"/></svg>
          </a>
        </div>
        <table class="sb-tier-table">
          <thead>
            <tr>
              <th>Tier</th>
              <th>Max vCPUs</th>
              <th>Max RAM</th>
              <th>Licensing</th>
            </tr>
          </thead>
          <tbody>
            ${selected.softwareTiers.map((t) => `
              <tr>
                <td><span class="sb-tier-badge">${escapeHtml(t.id)}</span></td>
                <td>${escapeHtml(t.maxVcpu)}</td>
                <td>${escapeHtml(t.maxRam)}</td>
                <td>${escapeHtml(t.licensing)}</td>
              </tr>
              <tr class="sb-tier-notes-row">
                <td colspan="4">${escapeHtml(t.notes)}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    `
        : ""
    }

    <div class="sb-section">
      <div class="sb-section-title">Seller Value Proposition</div>
      <div class="sb-value">${escapeHtml(selected.value)}</div>
    </div>

    ${
      selected.questions && selected.questions.length > 0
        ? `
      <div class="sb-section">
        <div class="sb-section-title">Discovery Questions</div>
        <ul class="sb-list">
          ${selected.questions.map((q) => `<li>${escapeHtml(q)}</li>`).join("")}
        </ul>
      </div>
    `
        : ""
    }

    ${
      selected.differentiators && selected.differentiators.length > 0
        ? `
      <div class="sb-section">
        <div class="sb-section-title">Key Differentiators</div>
        <ul class="sb-list">
          ${selected.differentiators.map((d) => `<li>${escapeHtml(d)}</li>`).join("")}
        </ul>
      </div>
    `
        : ""
    }

    ${
      selected.competitors && selected.competitors.length > 0
        ? `
      <div class="sb-section">
        <div class="sb-section-title">Alternatives & Competitors</div>
        <ul class="sb-list">
          ${selected.competitors.map((c) => `<li>${escapeHtml(c)}</li>`).join("")}
        </ul>
      </div>
    `
        : ""
    }

    ${connsHtml}

    <div class="sb-section">
      <a class="sb-link" href="${escapeHtml(selected.docsUrl)}" target="_blank" rel="noopener noreferrer">
        <span>IBM Documentation</span>
        <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor"><path d="M10 2v1.5h2.44L6.97 9.03l1.06 1.06 5.47-5.47V7H15V2h-5z"/><path d="M13 13.5H3v-10h4.5V2H3a1.5 1.5 0 0 0-1.5 1.5v10A1.5 1.5 0 0 0 3 15h10a1.5 1.5 0 0 0 1.5-1.5V9h-1.5v4.5z"/></svg>
      </a>
    </div>
  `;

  els.sidebar.querySelectorAll(".sb-conn-card").forEach((card) => {
    card.addEventListener("click", () => {
      const target = card.dataset.target;
      if (target) selectProduct(target);
    });
  });
}

function renderLegend() {
  const selected = state.selectedId;
  const selectedOsTag = selected ? OS_NODE_MAP[selected] : null;
  const activeOs = state.osFilter || selectedOsTag || null;
  const counts = new Map();

  if (activeOs) {
    // Count per lane: how many products match this OS (excluding the OS nodes themselves)
    for (const p of state.products) {
      if (OS_NODE_MAP[p.id]) continue; // skip the OS nodes themselves
      if (!productMatchesOs(p, activeOs)) continue;
      counts.set(p.cat, (counts.get(p.cat) || 0) + 1);
    }
  } else if (selected) {
    const all = neighborsOf(selected);
    for (const c of all) {
      const cat = neighborCat(c, selected);
      if (cat) counts.set(cat, (counts.get(cat) || 0) + 1);
    }
  }

  const showCounts = Boolean(activeOs || selected);

  els.legend.innerHTML = state.playOrder
    .map((playId) => {
      const play = state.plays[playId];
      if (!play) return "";
      const cat = play.cat;
      const count = counts.get(cat) || 0;
      const active = state.laneFilter === cat;
      return `
        <button type="button" class="legend-chip" data-cat="${cat}" aria-pressed="${active}">
          <span class="dot" style="--play-color:${playColor(play.id)}"></span>
          <span>${escapeHtml(play.name)}</span>
          ${showCounts ? `<span class="chip-count">${count}</span>` : ""}
        </button>
      `;
    })
    .join("");

  els.legend.querySelectorAll(".legend-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      const cat = chip.dataset.cat;
      state.laneFilter = state.laneFilter === cat ? null : cat;
      renderLegend();
      if (state.viewMode === "grid") applyMapHighlights();
    });
  });
}

const VALID_VIEWS = new Set(["grid", "architecture", "network", "availability"]);
const LEGACY_VIEW_ALIASES = { matrix: "grid" };

function normalizeViewId(viewId) {
  if (LEGACY_VIEW_ALIASES[viewId]) return LEGACY_VIEW_ALIASES[viewId];
  return VALID_VIEWS.has(viewId) ? viewId : "grid";
}

function modeClassFor(viewId) {
  if (viewId === "grid") return "is-grid-mode";
  if (viewId === "architecture") return "is-arch-mode";
  if (viewId === "availability") return "is-avail-mode";
  return "is-network-mode";
}

// Shared function that switches the active view, updates the URL hash,
// and re-renders. Safe to call before or after load().
function switchToView(viewId) {
  viewId = normalizeViewId(viewId);
  if (state.viewMode === viewId) return;
  state.viewMode = viewId;
  state.archSelected = null;
  if (viewId !== "network") state.netSelected = null;

  // Update hash without adding a browser history entry
  history.replaceState(null, "", `#${viewId === "grid" ? "" : viewId}`);

  const main = document.getElementById("main");
  renderViewSwitch();
  // Tear down previous view area
  ["grid-area", "network-area", "arch-area", "avail-area", "matrix-area"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.remove();
  });
  main.classList.remove("is-grid-mode", "is-network-mode", "is-arch-mode", "is-avail-mode", "is-matrix-mode");
  document.getElementById("sidebar").classList.remove("is-open");
  main.classList.add(modeClassFor(viewId));
  if (viewId === "grid") renderGridView();
  else if (viewId === "architecture") renderArchitectureView();
  else if (viewId === "availability") renderAvailabilityView();
  else renderNetworkView();
}

function renderViewSwitch() {
  if (!els.viewSwitch) return;
  const modes = [
    { id: "grid",         label: "Map"          },
    { id: "architecture", label: "Architecture" },
    { id: "network",      label: "Network"      },
    { id: "availability", label: "Availability" },
  ];
  els.viewSwitch.innerHTML = modes.map(({ id, label }) => {
    const active = state.viewMode === id;
    return `<button type="button" class="view-btn${active ? " is-active" : ""}" data-view="${id}" aria-pressed="${active}">${label}</button>`;
  }).join("");

  els.viewSwitch.querySelectorAll(".view-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchToView(btn.dataset.view));
  });
}

// ---------------------------------------------------------------------------
// Map view (radial) — replaces the old column Grid
// ---------------------------------------------------------------------------

// Lane arcs around the hub (everything except the powervs hub category)
const MAP_LANE_CATS = ["os", "storage", "backups", "replication", "migration", "cloud_services"];

function laneColor(playId) {
  return `var(--play-${playId})`;
}

function inodeClasses(p) {
  const classes = ["inode"];
  if (p.hub) classes.push("is-hub");
  if (state.selectedId === p.id) classes.push("is-active");

  const q = state.query ? state.query.trim().toLowerCase() : "";
  if (q) {
    classes.push(matchesQuery(p, q) ? "is-query-hit" : "is-dimmed");
  } else if (state.selectedId && state.selectedId !== p.id) {
    const connected = getConnectedIds(state.selectedId);
    classes.push(connected.has(p.id) ? "is-highlighted" : "is-dimmed");
  } else if (state.osFilter && !productMatchesOs(p, state.osFilter)) {
    classes.push("is-dimmed");
  } else if (state.laneFilter && p.cat !== state.laneFilter && !p.hub) {
    classes.push("is-dimmed");
  } else if (state.osFilter && productMatchesOs(p, state.osFilter) && !p.hub) {
    classes.push("is-highlighted");
  } else if (state.laneFilter && p.cat === state.laneFilter) {
    classes.push("is-highlighted");
  }
  return classes.join(" ");
}

function buildRadialSvg() {
  const cats = state.categories;
  const intCats = MAP_LANE_CATS.filter((id) => cats.find((c) => c.id === id));
  const hub = state.products.find((p) => p.hub) || state.products.find((p) => p.cat === "powervs");
  const hubPlay = cats.find((c) => c.id === "powervs");
  const hubPlayId = hubPlay?.playId ?? 0;
  const hubColor = laneColor(hubPlayId);

  const lanes = intCats.map((catId) => {
    const cat = cats.find((c) => c.id === catId);
    const products = state.products.filter((p) => p.cat === catId);
    return {
      catId,
      label: cat?.label ?? catId,
      playId: cat?.playId ?? 0,
      color: laneColor(cat?.playId ?? 0),
      products,
    };
  });

  const allItems = [];
  for (const lane of lanes) {
    for (const p of lane.products) allItems.push({ p, lane });
  }
  const total = allItems.length || 1;

  const CX = 500, CY = 500;
  const R_HUB = 92;
  const ITEM_R = 218;
  const SPOKE_START = R_HUB + 8;
  const LABEL_BAND_IN = 308;
  const LABEL_BAND_OUT = 358;
  const LABEL_R1 = LABEL_BAND_IN + 16;
  const LABEL_R2 = LABEL_BAND_IN + 38;
  const VIEW = 1000;
  const PAD = 28;

  const angStep = (2 * Math.PI) / total;
  const startAngle = -Math.PI / 2;

  let itemIdx = 0;
  for (const lane of lanes) {
    lane._startIdx = itemIdx;
    lane._endIdx = itemIdx + lane.products.length - 1;
    itemIdx += lane.products.length;
  }
  allItems.forEach((obj, idx) => {
    obj.angle = startAngle + idx * angStep;
  });

  function wedgeD(ri, ro, a0, a1, laf) {
    const x00 = CX + ri * Math.cos(a0), y00 = CY + ri * Math.sin(a0);
    const x01 = CX + ri * Math.cos(a1), y01 = CY + ri * Math.sin(a1);
    const x10 = CX + ro * Math.cos(a0), y10 = CY + ro * Math.sin(a0);
    const x11 = CX + ro * Math.cos(a1), y11 = CY + ro * Math.sin(a1);
    return `M ${x00} ${y00} A ${ri} ${ri} 0 ${laf} 1 ${x01} ${y01} L ${x11} ${y11} A ${ro} ${ro} 0 ${laf} 0 ${x10} ${y10} Z`;
  }

  function arcPathAt(r, a0, a1, laf, onBottom) {
    if (onBottom) {
      const tx0 = CX + r * Math.cos(a1), ty0 = CY + r * Math.sin(a1);
      const tx1 = CX + r * Math.cos(a0), ty1 = CY + r * Math.sin(a0);
      return `M ${tx0} ${ty0} A ${r} ${r} 0 ${laf} 0 ${tx1} ${ty1}`;
    }
    const tx0 = CX + r * Math.cos(a0), ty0 = CY + r * Math.sin(a0);
    const tx1 = CX + r * Math.cos(a1), ty1 = CY + r * Math.sin(a1);
    return `M ${tx0} ${ty0} A ${r} ${r} 0 ${laf} 1 ${tx1} ${ty1}`;
  }

  let defs = "";
  let wedges = "";
  let bands = "";
  let spokes = "";
  let items = "";

  lanes.forEach((lane, gi) => {
    if (!lane.products.length) return;
    const ia0 = allItems[lane._startIdx].angle;
    const ia1 = allItems[lane._endIdx].angle;
    const arcPad = angStep * 0.45;
    const a0 = ia0 - arcPad;
    const a1 = ia1 + arcPad;
    const da = a1 - a0;
    const laf = da > Math.PI ? 1 : 0;
    const fillOpacity = gi % 2 === 0 ? 0.16 : 0.09;
    const bandOpacity = gi % 2 === 0 ? "1" : "0.7";

    wedges += `<g class="garc" style="--gc:${lane.color}">
      <path d="${wedgeD(R_HUB + 6, LABEL_BAND_OUT, a0, a1, laf)}"
            fill="${lane.color}" opacity="${fillOpacity}" />
    </g>`;

    const pid = `ap-${lane.catId}`;
    const arcMid = (a0 + a1) / 2;
    const onBottom = Math.sin(arcMid) > 0;
    const labelMidR = (LABEL_R1 + LABEL_R2) / 2;
    const words = lane.label.split(" ");
    const useTwoLines = lane.label.length > 22;

    if (useTwoLines) {
      defs += `<path id="${pid}a" d="${arcPathAt(LABEL_R1, a0, a1, laf, onBottom)}" fill="none"/>`;
      defs += `<path id="${pid}b" d="${arcPathAt(LABEL_R2, a0, a1, laf, onBottom)}" fill="none"/>`;
    } else {
      defs += `<path id="${pid}a" d="${arcPathAt(labelMidR, a0, a1, laf, onBottom)}" fill="none"/>`;
    }

    let lineA = "";
    let lineB = "";
    if (useTwoLines) {
      let mid = Math.ceil(words.length / 2);
      if (words[mid - 1] === "&") mid += 1;
      else if (words[mid] === "&") mid += 1;
      lineA = words.slice(0, mid).join(" ").toUpperCase();
      lineB = words.slice(mid).join(" ").toUpperCase();
      if (onBottom) { const tmp = lineA; lineA = lineB; lineB = tmp; }
    } else {
      lineA = lane.label.toUpperCase();
    }

    bands += `<g class="arc-lbl" style="--gc:${lane.color}">
      <path d="${wedgeD(LABEL_BAND_IN, LABEL_BAND_OUT, a0, a1, laf)}"
            fill="${lane.color}" opacity="${bandOpacity}" />
      <text class="arc-lbl-text"><textPath href="#${pid}a" startOffset="50%" text-anchor="middle">${escapeHtml(lineA)}</textPath></text>
      ${lineB ? `<text class="arc-lbl-text"><textPath href="#${pid}b" startOffset="50%" text-anchor="middle">${escapeHtml(lineB)}</textPath></text>` : ""}
      <title>${escapeHtml(lane.label)} (${lane.products.length})</title>
    </g>`;
  });

  for (const obj of allItems) {
    const { p, lane, angle } = obj;
    const ix = CX + ITEM_R * Math.cos(angle);
    const iy = CY + ITEM_R * Math.sin(angle);
    const rotDeg = (angle * 180) / Math.PI;
    const textFlip = Math.cos(angle) < -0.08;
    const maxChars = 28;
    const label = p.label.length > maxChars ? p.label.slice(0, maxChars - 1) + "…" : p.label;
    const cls = inodeClasses(p);

    spokes += `<line class="spoke ${cls.includes("is-dimmed") ? "is-dimmed" : ""} ${cls.includes("is-active") || cls.includes("is-highlighted") || cls.includes("is-query-hit") ? "is-lit" : ""}"
      x1="${CX + SPOKE_START * Math.cos(angle)}"
      y1="${CY + SPOKE_START * Math.sin(angle)}"
      x2="${ix - 14 * Math.cos(angle)}"
      y2="${iy - 14 * Math.sin(angle)}"
      stroke="${lane.color}" />`;

    items += `<g class="${cls}" data-id="${escapeHtml(p.id)}" style="--ic:${lane.color}"
      transform="translate(${ix},${iy}) rotate(${textFlip ? rotDeg + 180 : rotDeg})"
      role="button" tabindex="0" aria-label="${escapeHtml(p.label)}">
      <rect x="-110" y="-12" width="220" height="24" fill="transparent" />
      <text class="fg" y="4">${escapeHtml(label)}</text>
      <title>${escapeHtml(p.label)}${p.status && p.status !== "ga" ? ` · ${p.status}` : ""}</title>
    </g>`;
  }

  const hubCls = hub ? inodeClasses(hub).replace("inode", "hub") : "hub";
  const productCount = allItems.length;
  const laneCount = lanes.filter((l) => l.products.length).length;

  const hubNode = hub
    ? `
    <g class="${hubCls}" data-id="${escapeHtml(hub.id)}" style="--hc:${hubColor}"
       transform="translate(${CX},${CY})" role="button" tabindex="0"
       aria-label="${escapeHtml(hub.label)}">
      <circle class="hc" r="${R_HUB}" />
      <text class="hub-ibm" y="-28">IBM Cloud</text>
      <text class="hub-nm" y="8">PowerVS</text>
      <text class="hub-st" y="36">${laneCount} lanes · ${productCount} services</text>
      <title>${escapeHtml(hub.label)}</title>
    </g>`
    : "";

  return `<div class="map-stage">
    <svg class="synergy-map" viewBox="${-PAD} ${-PAD} ${VIEW + PAD * 2} ${VIEW + PAD * 2}"
         role="img" aria-label="IBM Power Virtual Server Synergies Map — radial service map">
      <defs>${defs}</defs>
      <g class="g-wedges">${wedges}</g>
      <g class="g-spokes">${spokes}</g>
      <g class="g-items">${items}</g>
      <g class="g-bands">${bands}</g>
      <g class="g-hubs">${hubNode}</g>
    </svg>
  </div>`;
}

function bindMapNodeClicks(root) {
  root.querySelectorAll("[data-id]").forEach((el) => {
    const select = (e) => {
      e.stopPropagation();
      const id = el.dataset.id;
      selectProduct(id);
      document.getElementById("sidebar").classList.toggle("is-open", Boolean(state.selectedId));
      applyMapHighlights();
    };
    el.addEventListener("click", select);
    el.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        select(e);
      }
    });
  });
}

function renderGridView() {
  const main = document.getElementById("main");
  let grid = document.getElementById("grid-area");
  if (!grid) {
    grid = document.createElement("div");
    grid.id = "grid-area";
    const sidebar = document.getElementById("sidebar");
    main.insertBefore(grid, sidebar);
  }
  grid.innerHTML = buildRadialSvg();
  bindMapNodeClicks(grid);
}

function applyMapHighlights() {
  const grid = document.getElementById("grid-area");
  if (!grid || state.viewMode !== "grid") return;
  // Re-render SVG so inode/spoke classes reflect current selection/filters
  grid.innerHTML = buildRadialSvg();
  bindMapNodeClicks(grid);
}

// ---------------------------------------------------------------------------
// Architecture view — PowerVS + IBM Cloud hybrid connectivity
// ---------------------------------------------------------------------------

const ARCH_ICONS = {
  user: '<path d="M16,4a5,5,0,1,1-5,5,5,5,0,0,1,5-5m0-2a7,7,0,1,0,7,7A7,7,0,0,0,16,2Z"/><path d="M16,18c-6.08,0-11,3.14-11,7v3H27V25C27,21.14,22.08,18,16,18Z"/>',
  internet: '<path d="M16,2A14,14,0,1,0,30,16,14,14,0,0,0,16,2Zm0,2a12,12,0,0,1,0,24V4Z"/><path d="M16,4c3.3,0,6,5.4,6,12s-2.7,12-6,12S10,22.6,10,16,12.7,4,16,4Z" opacity=".5"/><path d="M4,15H28v2H4z"/><path d="M4,10H28v2H4z" opacity=".6"/><path d="M4,20H28v2H4z" opacity=".6"/>',
  enterprise: '<path d="M28,30H4V2H28ZM6,28H26V4H6Z"/><path d="M10,8h4v4H10zm8,0h4v4H18zM10,16h4v4H10zm8,0h4v4H18zM10,22h12v2H10z"/>',
  direct_link: '<path d="M10,16a6,6,0,0,1,6-6h4V8H16a8,8,0,0,0,0,16h4V22H16A6,6,0,0,1,10,16Z"/><path d="M22,8H18v2h4a6,6,0,0,1,0,12H18v2h4a8,8,0,0,0,0-16Z"/><path d="M12,15H20v2H12z"/>',
  vpn: '<path d="M24,14H22V8A6,6,0,0,0,10,8v6H8a2,2,0,0,0-2,2V28a2,2,0,0,0,2,2H24a2,2,0,0,0,2-2V16A2,2,0,0,0,24,14ZM12,8a4,4,0,0,1,8,0v6H12ZM24,28H8V16H24Z"/>',
  tgw: '<path d="M16,2,3,9.5v13L16,30l13-7.5v-13ZM5,10.7,16,4.3,27,10.7V21.3L16,27.7,5,21.3Z"/><circle cx="16" cy="16" r="3"/>',
  vpc: '<path d="M26,14a6,6,0,0,0-5.69-4.08A8,8,0,0,0,5,15a6,6,0,0,0,1,11.92H26A5,5,0,0,0,26,14Z"/>',
  nlb: '<path d="M4,6H28V8H4zm0,8H28v2H4zm0,8H28v2H4z"/><circle cx="10" cy="7" r="2"/><circle cx="16" cy="15" r="2"/><circle cx="22" cy="23" r="2"/>',
  public_gw: '<path d="M16,2A14,14,0,1,0,30,16,14,14,0,0,0,16,2Zm6,15H17v5H15V17H10V15h5V10h2v5h5Z"/>',
  os: '<path d="M16,2A14,14,0,1,0,30,16,14,14,0,0,0,16,2Zm0,26A12,12,0,1,1,28,16,12,12,0,0,1,16,28Z"/><path d="M16,8v8l6,3.5"/>',
  storage: '<path d="M28,10V6a2,2,0,0,0-2-2H6A2,2,0,0,0,4,6v4Zm0,2H4v6H28Zm0,8H4v6a2,2,0,0,0,2,2H26a2,2,0,0,0,2-2Z"/>',
  nsg: '<path d="M16,2,4,8v8c0,7.2,5.3,13.9,12,15.7C22.7,29.9,28,23.2,28,16V8ZM26,16c0,5.7-4,11.1-10,12.7C10,27.1,6,21.7,6,16V9.3L16,4.4l10,4.9Z"/>',
  key: '<path d="M21,2a7,7,0,0,0-6.93,8H2v6H4v4H2v6H14.07A7,7,0,1,0,21,2Zm0,12a5,5,0,1,1,5-5A5,5,0,0,1,21,14Z"/>',
  logs: '<path d="M26,4H6A2,2,0,0,0,4,6V26a2,2,0,0,0,2,2H26a2,2,0,0,0,2-2V6A2,2,0,0,0,26,4ZM6,6H26V11H6ZM6,26V13H26V26Z"/>',
  scc: '<path d="M16,2,4,6V16c0,7.5,5.2,14.4,12,16,6.8-1.6,12-8.5,12-16V6ZM26,16c0,5.9-4,11.4-10,13-6-1.6-10-7.1-10-13V7.5L16,4.3l10,3.2Z"/>',
  powervs: '<path d="M16,2A14,14,0,1,0,30,16,14,14,0,0,0,16,2Zm0,26A12,12,0,1,1,28,16,12,12,0,0,1,16,28Z"/><path d="M11,11h4l3,10h-3l-.6-2h-2.8L11,21H8Zm2.1,6h1.8L14,14.2Zm7.4-6H24v2H22v8H20V13h-1.5Z"/>',
  cos: '<path d="M26,14a6,6,0,0,0-5.69-4.08A8,8,0,0,0,5,15a6,6,0,0,0,1,11.92H26A5,5,0,0,0,26,14ZM8,20a2,2,0,1,1,2-2A2,2,0,0,1,8,20Zm8,0a2,2,0,1,1,2-2A2,2,0,0,1,16,20Zm8,0a2,2,0,1,1,2-2A2,2,0,0,1,24,20Z"/>',
  default: '<path d="M16,2A14,14,0,1,0,30,16,14,14,0,0,0,16,2Zm0,26A12,12,0,1,1,28,16,12,12,0,0,1,16,28Z"/>',
};

const ARCH_REGISTRY = {
  public_network: {
    title: "Public Network (Consumer)",
    items: [
      { id: "arch_public_user", icon: "user", label: "User", color: "#0f62fe", desc: "End users and operators accessing PowerVS workloads over the Internet" },
      { id: "arch_public_internet", icon: "internet", label: "Internet", color: "#0043ce", desc: "Public Internet transport for managed public and VPC-fronted paths" },
    ],
  },
  enterprise_network: {
    title: "Enterprise Network (Provider)",
    items: [
      { id: "arch_ent_users", icon: "user", label: "Enterprise Users", color: "#161616", desc: "Internal operators, SREs, and IBM i / AIX administrators" },
      { id: "arch_ent_apps", icon: "enterprise", label: "Enterprise Apps", color: "#8a3ffc", desc: "On-premises systems of record and application tiers" },
      { id: "arch_ent_data", icon: "storage", label: "Enterprise Data", color: "#0f62fe", desc: "On-premises databases, tape, and storage arrays" },
    ],
  },
  powervs_workspace: {
    title: "Power Virtual Server Workspace",
    tag: "PER-enabled",
    desc: "IBM Power LPARs (AIX, IBM i, Linux, OpenShift) with native storage tiers, NSGs, and VIOS-backed VLAN isolation.",
    connOptionsTitle: "Secure Connection Options",
    connOptions: [
      { id: "cloud_direct_link", icon: "direct_link", label: "Direct Link 2.0", color: "#0072c3", type: "Private Dedicated", desc: "Dedicated private WAN into IBM Cloud; pairs with Transit Gateway for PowerVS" },
      { id: "cloud_vpc_vpn", icon: "vpn", label: "VPC Site-to-Site VPN", color: "#da1e28", type: "IPsec / Secure", desc: "Encrypted IPsec tunnels via VPC VPN Gateway into the PowerVS path" },
      { id: "cloud_transit_gateway", icon: "tgw", label: "Transit Gateway", color: "#6929c4", type: "Hub Fabric", desc: "Required hub for VPC ↔ PowerVS private routing" },
    ],
    zone: {
      name: "Workspace Zone",
      groups: [
        {
          name: "Operating Systems",
          items: [
            { id: "os_aix", icon: "os", label: "AIX", color: "#007d79", desc: "IBM AIX LPAR on PowerVS" },
            { id: "os_ibmi", icon: "os", label: "IBM i", color: "#0f62fe", desc: "IBM i (AS/400) LPAR on PowerVS" },
            { id: "os_linux", icon: "os", label: "Linux", color: "#198038", desc: "RHEL / SLES on Power" },
            { id: "os_ocp", icon: "os", label: "OpenShift", color: "#ff832b", desc: "Red Hat OpenShift on Power" },
          ],
        },
        {
          name: "Storage",
          items: [
            { id: "storage_tier0", icon: "storage", label: "Tier 0", color: "#6929c4", desc: "Ultra-high IOPS block storage" },
            { id: "storage_tier1", icon: "storage", label: "Tier 1", color: "#6929c4", desc: "High IOPS block storage" },
            { id: "storage_tier3", icon: "storage", label: "Tier 3", color: "#6929c4", desc: "Standard IOPS block storage" },
            { id: "storage_vpmem", icon: "storage", label: "vPMEM", color: "#6929c4", desc: "Virtual Persistent Memory" },
          ],
        },
        {
          name: "Security",
          items: [
            { id: "arch_pvs_nsg", icon: "nsg", label: "PowerVS NSG", color: "#9f1853", desc: "NIC-level Network Security Groups (PER workspaces)" },
            { id: "powervs_offprem", icon: "powervs", label: "PowerVS", color: "#0f62fe", desc: "Power Virtual Server workspace hub" },
          ],
        },
      ],
    },
  },
  companion_vpc: {
    title: "Companion / Transit VPC",
    tag: "Public & Private Edge",
    desc: "VPC used as the internet on-ramp and secure edge for PowerVS (NLB routing mode, Public Gateway, VPN termination).",
    connOptionsTitle: "Public Connection Options",
    connOptions: [
      { id: "cloud_vpc", icon: "vpc", label: "IBM Cloud VPC", color: "#0072c3", type: "VPC Fabric", desc: "Companion VPC for public ingress/egress and VPN termination" },
      { id: "arch_vpc_nlb", icon: "nlb", label: "NLB (Routing Mode)", color: "#ff832b", type: "Layer-4 Gateway", desc: "Network Load Balancer in routing mode as PowerVS internet on-ramp" },
      { id: "arch_public_gw", icon: "public_gw", label: "Public Gateway", color: "#ff832b", type: "Outbound Egress", desc: "VPC Public Gateway for outbound-only internet access" },
    ],
    zone: {
      name: "Zone 1",
      groups: [
        {
          name: "Edge & Routing",
          items: [
            { id: "cloud_transit_gateway", icon: "tgw", label: "Transit Gateway", color: "#6929c4", desc: "Interconnects VPC, Direct Link, VPN, and PowerVS" },
            { id: "cloud_vpc_vpn", icon: "vpn", label: "VPN Gateway", color: "#da1e28", desc: "Site-to-site / client VPN termination" },
          ],
        },
      ],
    },
  },
  cloud_services: [
    {
      group: "Platform Security",
      items: [
        { id: "cloud_key_protect", icon: "key", label: "Key Protect", color: "#da1e28", desc: "Customer-managed encryption keys for PowerVS volumes" },
        { id: "cloud_scc", icon: "scc", label: "SCC", color: "#da1e28", desc: "Security and Compliance Center Workload Protection posture for PowerVS" },
      ],
    },
    {
      group: "Observability",
      items: [
        { id: "cloud_logs_monitoring", icon: "logs", label: "Logs & Monitoring", color: "#007d79", desc: "IBM Cloud Logs and Monitoring for PowerVS workloads" },
      ],
    },
    {
      group: "Object Storage",
      items: [
        { id: "storage_cos", icon: "cos", label: "Cloud Object Storage", color: "#0f62fe", desc: "COS for BRMS/ICC, backups, and image staging" },
      ],
    },
  ],
};

function archIconSvg(icon) {
  return ARCH_ICONS[icon] || ARCH_ICONS.default;
}

function renderArchNode(node, extraClasses = "") {
  const p = productById(node.id);
  const isSelected = state.archSelected === node.id;
  const q = state.query ? state.query.trim().toLowerCase() : "";
  const isDimmed = Boolean(q && p && !matchesQuery(p, q));
  const isQueryHit = Boolean(q && p && matchesQuery(p, q));

  const classes = [
    "arch-node",
    extraClasses,
    isSelected ? "is-selected" : "",
    isDimmed ? "is-dimmed" : "",
    isQueryHit ? "is-query-hit" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return `
    <div class="${classes}"
         data-id="${escapeHtml(node.id)}"
         data-arch-label="${escapeHtml(node.label)}"
         data-arch-desc="${escapeHtml(node.desc || "")}"
         tabindex="0"
         role="button"
         aria-label="${escapeHtml(node.label)}"
         title="${escapeHtml(node.label)}${node.desc ? `: ${escapeHtml(node.desc)}` : ""}"
         style="--arch-color:${node.color || "#0f62fe"}">
      <div class="arch-node-icon-box" style="background-color:${node.color || "#0f62fe"}">
        <svg class="arch-icon-svg" viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" fill="currentColor">
          ${archIconSvg(node.icon)}
        </svg>
      </div>
      <div class="arch-node-label">${escapeHtml(node.label)}</div>
      ${node.type ? `<div class="arch-node-type">${escapeHtml(node.type)}</div>` : ""}
    </div>`;
}

function renderArchitectureHtml() {
  const reg = ARCH_REGISTRY;
  let html = `<div class="arch-view-wrapper">`;

  html += `
    <div class="arch-top-bar">
      <div class="arch-top-title">
        <svg class="arch-title-icon" viewBox="0 0 32 32" width="20" height="20" fill="currentColor">
          <path d="M16,2A14,14,0,1,0,30,16,14,14,0,0,0,16,2Zm0,26A12,12,0,1,1,28,16,12,12,0,0,1,16,28Z"/>
        </svg>
        <span>PowerVS + IBM Cloud Hybrid Connectivity Reference Architecture</span>
      </div>
      <div class="arch-traffic-legend">
        <span class="arch-legend-note">Network Traffic (All TLS 1.2+):</span>
        <span class="arch-traffic-pill pill-public"><span class="pill-dot"></span>Public</span>
        <span class="arch-traffic-pill pill-private"><span class="pill-dot"></span>Private</span>
        <span class="arch-traffic-pill pill-secure"><span class="pill-dot"></span>Secure / VPN</span>
      </div>
    </div>`;

  html += `<div class="arch-diagram-grid">`;

  html += `
    <div class="arch-col arch-col-consumer">
      <div class="arch-col-header">
        <div class="arch-col-title">${escapeHtml(reg.public_network.title)}</div>
      </div>
      <div class="arch-col-body arch-col-consumer-body">
        <div class="arch-consumer-flow">
          ${renderArchNode(reg.public_network.items[0], "arch-consumer-node")}
          <div class="arch-v-line"></div>
          ${renderArchNode(reg.public_network.items[1], "arch-consumer-node")}
        </div>
      </div>
    </div>`;

  html += `
    <div class="arch-col arch-col-cloud">
      <div class="arch-region-box">
        <div class="arch-region-header">
          <span class="arch-cloud-brand">IBM Cloud</span>
          <span class="arch-region-label">Region (PowerVS + VPC)</span>
        </div>
        <div class="arch-vpcs-wrapper">

          <div class="arch-vpc-card arch-vpc-mgmt">
            <div class="arch-vpc-header">
              <div class="arch-vpc-title-row">
                <span class="arch-vpc-title">${escapeHtml(reg.powervs_workspace.title)}</span>
                <span class="arch-vpc-badge mgmt-badge">${escapeHtml(reg.powervs_workspace.tag)}</span>
              </div>
              <div class="arch-vpc-desc">${escapeHtml(reg.powervs_workspace.desc)}</div>
            </div>
            <div class="arch-conn-options-bar secure-options-bar">
              <div class="arch-conn-options-title">${escapeHtml(reg.powervs_workspace.connOptionsTitle)}</div>
              <div class="arch-conn-options-grid">
                ${reg.powervs_workspace.connOptions.map((opt) => renderArchNode(opt, "arch-conn-node")).join("")}
              </div>
            </div>
            <div class="arch-zone-box">
              <div class="arch-zone-title">${escapeHtml(reg.powervs_workspace.zone.name)}</div>
              <div class="arch-acls-grid">
                ${reg.powervs_workspace.zone.groups
                  .map(
                    (grp) => `
                  <div class="arch-acl-block">
                    <div class="arch-acl-header"><span class="arch-acl-name">${escapeHtml(grp.name)}</span></div>
                    <div class="arch-acl-items">
                      ${grp.items.map((item) => renderArchNode(item)).join("")}
                    </div>
                  </div>`
                  )
                  .join("")}
              </div>
            </div>
          </div>

          <div class="arch-vpc-card arch-vpc-workload">
            <div class="arch-vpc-header">
              <div class="arch-vpc-title-row">
                <span class="arch-vpc-title">${escapeHtml(reg.companion_vpc.title)}</span>
                <span class="arch-vpc-badge workload-badge">${escapeHtml(reg.companion_vpc.tag)}</span>
              </div>
              <div class="arch-vpc-desc">${escapeHtml(reg.companion_vpc.desc)}</div>
            </div>
            <div class="arch-conn-options-bar public-options-bar">
              <div class="arch-conn-options-title">${escapeHtml(reg.companion_vpc.connOptionsTitle)}</div>
              <div class="arch-conn-options-grid">
                ${reg.companion_vpc.connOptions.map((opt) => renderArchNode(opt, "arch-conn-node")).join("")}
              </div>
            </div>
            <div class="arch-zone-box">
              <div class="arch-zone-title">${escapeHtml(reg.companion_vpc.zone.name)}</div>
              <div class="arch-acls-grid">
                ${reg.companion_vpc.zone.groups
                  .map(
                    (grp) => `
                  <div class="arch-acl-block">
                    <div class="arch-acl-header"><span class="arch-acl-name">${escapeHtml(grp.name)}</span></div>
                    <div class="arch-acl-items">
                      ${grp.items.map((item) => renderArchNode(item)).join("")}
                    </div>
                  </div>`
                  )
                  .join("")}
              </div>
            </div>
          </div>

          <div class="arch-tgw-banner">
            <div class="arch-tgw-badge">
              ${renderArchNode(
                {
                  id: "cloud_transit_gateway",
                  icon: "tgw",
                  label: "Transit Gateway",
                  color: "#0072c3",
                  desc: "Interconnects PowerVS, companion VPC, Direct Link, and VPN",
                },
                "arch-tgw-node"
              )}
            </div>
            <div class="arch-tgw-text">
              <span class="arch-tgw-title">Global Backbone Interconnect</span>
              <span class="arch-tgw-desc">Private PowerVS ↔ VPC routing, Direct Link aggregation, and VPN hub attachment</span>
            </div>
          </div>

          <div class="arch-cloud-services-box">
            <div class="arch-cloud-services-header">
              <span>IBM Cloud Platform Services</span>
            </div>
            <div class="arch-services-grid">
              ${reg.cloud_services
                .map(
                  (group) => `
                <div class="arch-service-group">
                  <div class="arch-service-group-title">${escapeHtml(group.group)}</div>
                  <div class="arch-service-group-items">
                    ${group.items.map((item) => renderArchNode(item, "arch-service-node")).join("")}
                  </div>
                </div>`
                )
                .join("")}
            </div>
          </div>

        </div>
      </div>
    </div>`;

  html += `
    <div class="arch-col arch-col-provider">
      <div class="arch-col-header">
        <div class="arch-col-title">${escapeHtml(reg.enterprise_network.title)}</div>
      </div>
      <div class="arch-col-body arch-col-provider-body">
        <div class="arch-provider-flow">
          ${reg.enterprise_network.items
            .map(
              (item, idx) => `
            ${renderArchNode(item, "arch-provider-node")}
            ${idx < reg.enterprise_network.items.length - 1 ? '<div class="arch-v-line"></div>' : ""}
          `
            )
            .join("")}
        </div>
      </div>
    </div>`;

  html += `</div></div>`;
  return html;
}

function renderArchSidebar(nodeId, label, desc) {
  const product = productById(nodeId);
  if (product) {
    state.selectedId = nodeId;
    renderSidebar();
    return;
  }
  state.selectedId = null;
  els.sidebar.innerHTML = `
    <div class="sb-lane-tag" style="background:var(--play-0)">Architecture</div>
    <div class="sb-title">${escapeHtml(label || nodeId)}</div>
    <div class="sb-section">
      <div class="sb-section-title">Overview</div>
      <p class="sb-desc">${escapeHtml(desc || "No additional detail for this architecture node.")}</p>
    </div>
  `;
}

function bindArchitectureClicks(root) {
  root.querySelectorAll(".arch-node[data-id]").forEach((el) => {
    const handle = (e) => {
      e.stopPropagation();
      const id = el.dataset.id;
      state.archSelected = state.archSelected === id ? null : id;
      if (state.archSelected) {
        renderArchSidebar(id, el.dataset.archLabel, el.dataset.archDesc);
        document.getElementById("sidebar").classList.add("is-open");
      } else {
        state.selectedId = null;
        renderSidebar();
        document.getElementById("sidebar").classList.remove("is-open");
      }
      // Refresh selection styles without losing scroll position by toggling classes
      root.querySelectorAll(".arch-node").forEach((n) => {
        n.classList.toggle("is-selected", n.dataset.id === state.archSelected);
      });
    };
    el.addEventListener("click", handle);
    el.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        handle(e);
      }
    });
  });
}

function renderArchitectureView() {
  const main = document.getElementById("main");
  let area = document.getElementById("arch-area");
  if (!area) {
    area = document.createElement("div");
    area.id = "arch-area";
    const sidebar = document.getElementById("sidebar");
    main.insertBefore(area, sidebar);
  }
  area.innerHTML = renderArchitectureHtml();
  bindArchitectureClicks(area);
}

function renderFooter() {
  const nProd = state.products.length;
  const nConn = state.connections.length;
  const nHub = state.products.filter((p) => p.hub).length;
  els.footer.textContent = `${nProd} components · ${nHub} hubs · ${nConn} connections`;
}

function escapeHtml(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function bindChrome() {
  if (state.chromeBound) return;
  state.chromeBound = true;

  els.theme.addEventListener("click", () => {
    const root = document.documentElement;
    const current = root.getAttribute("data-theme") || "dark";
    const next = current === "dark" ? "light" : "dark";
    root.setAttribute("data-theme", next);
  });

  els.reset.addEventListener("click", () => {
    state.selectedId = null;
    state.laneFilter = null;
    state.osFilter = null;
    state.netSelected = null;
    state.archSelected = null;
    renderLegend();
    renderOsFilter();
    renderSidebar();
    document.getElementById("sidebar").classList.remove("is-open");
    if (state.viewMode === "grid") applyMapHighlights();
    if (state.viewMode === "network") applyNetworkHighlights();
    if (state.viewMode === "architecture") renderArchitectureView();
  });

  els.search.addEventListener("input", () => {
    state.query = els.search.value;
    els.searchClear.classList.toggle("is-visible", Boolean(state.query));
    const q = state.query.trim().toLowerCase();
    if (q) {
      const n = state.products.filter((p) => matchesQuery(p, q)).length;
      els.searchCount.hidden = false;
      els.searchCount.textContent = `${n} match${n === 1 ? "" : "es"}`;
    } else {
      els.searchCount.hidden = true;
    }
    if (state.viewMode === "grid") applyMapHighlights();
    if (state.viewMode === "architecture") renderArchitectureView();
  });

  els.searchClear.addEventListener("click", () => {
    els.search.value = "";
    state.query = "";
    els.searchClear.classList.remove("is-visible");
    els.searchCount.hidden = true;
    if (state.viewMode === "grid") applyMapHighlights();
    if (state.viewMode === "architecture") renderArchitectureView();
    els.search.focus();
  });
}

// ---------------------------------------------------------------------------
// Network view — PowerVS connectivity topology
// ---------------------------------------------------------------------------
//
// Self-contained layered diagram. Data does NOT come from products.json —
// this topology is specific to the network path view. Rows flow top-to-bottom:
//   Row 0 — Workload anchor (PowerVS workspace + built-in Juniper vSRX ports)
//   Row 1 — Connection intent  (Secure / Public)
//   Row 2 — Entry mechanisms   (Direct Link, VPN, Classic GW, Firewall,
//                               VPC Public Gateway, VPC NLB Routing Mode)
//   Row 3 — Routing & gateway  (TGW, VPC Route Tables)
//   Row 4 — Security controls, split by plane:
//             VPC plane  — VPC Network ACLs, VPC Security Groups
//             PowerVS plane — PowerVS NSGs
//
// Clicking a node highlights it + all ancestors and descendants in the path.
// ---------------------------------------------------------------------------

const NET_NODES = [
  // Row 0 — anchor
  {
    id: "pvs", row: 0, label: "PowerVS Workload", icon: "⬡", color: "#0f62fe",
    sub: "IBM Power Virtual Server workspace",
    desc: "Your AIX, IBM i, Linux, or OpenShift workload running inside an IBM Power Virtual Server workspace. " +
          "VLAN isolation between tenants is enforced at the Virtual I/O Server (VIOS) and physical switch/router layer. " +
          "A Juniper vSRX firewall sits at the PowerVS network edge with the following ports open by default: " +
          "22 (SSH), 443 (HTTPS), 992 (IBM i 5250 SSL), ICMP, and IBM i LPAR ports 2005/2007/2010/2012/9470/9475/9476. " +
          "Port 6443 is also open (except WDC04 and DAL13). Extra ports require a customer-managed firewall connected via Direct Link Connect.",
    docsUrl: "https://cloud.ibm.com/docs/power-iaas?topic=power-iaas-network-architecture-diagrams",
  },

  // Row 1 — intent
  {
    id: "secure", row: 1, label: "Secure Connections", icon: "🔒", color: "#007d79",
    sub: "Private / dedicated path",
    desc: "Private, encrypted, or dedicated connectivity to PowerVS. " +
          "Includes IBM Cloud Direct Link (dedicated private WAN bypassing the internet entirely), " +
          "VPC site-to-site VPN (IPSec-encrypted tunnel over the internet), " +
          "Classic Network Gateway appliances (Juniper vSRX / FortiGate / ASAv), " +
          "and VPC-hosted firewall / proxy appliances (Palo Alto VM-Series, Fortinet, Check Point). " +
          "Note: Classic Network Gateway and VPC Firewall / Proxy are dual-purpose — they also handle " +
          "public internet (HTTP/HTTPS/IBM i ports) north-south traffic and appear under Public Connections too. " +
          "All secure paths route through Transit Gateway into the PowerVS workspace.",
  },
  {
    id: "public", row: 1, label: "Public Connections", icon: "🌐", color: "#ff832b",
    sub: "Internet-facing path",
    desc: "Internet connectivity for PowerVS instances is not direct — PowerVS does not support attaching public subnets " +
          "directly to an LPAR. Instead, VPC infrastructure is used as the internet on-ramp. " +
          "Outbound traffic flows: PowerVS → TGW → VPC → NLB (routing mode) → Public Gateway → internet. " +
          "Inbound traffic flows: internet → Public Address Range → VPC routing table → NLB → TGW → PowerVS. " +
          "VPC Security Groups on the NLB control what traffic is permitted in both directions.",
    docsUrl: "https://cloud.ibm.com/docs/power-iaas?topic=power-iaas-powervs-public-network-setup",
  },

  // Row 2 — entry mechanism (secure branch)
  {
    id: "direct_link", row: 2, label: "IBM Cloud Direct Link 2.0", icon: "⇌", color: "#007d79",
    sub: "Dedicated private WAN",
    desc: "A dedicated, private, high-bandwidth connection between your on-premises network and IBM Cloud. " +
          "Available in Connect (via network provider), Dedicated (your own cross-connect), and Dedicated Hosting flavors. " +
          "Bypasses the public internet entirely — the only path that satisfies strict data-residency or regulatory requirements. " +
          "Requires Transit Gateway on the IBM Cloud side to route into the PowerVS workspace. " +
          "If you need ports beyond the default PowerVS firewall set, use a customer Vyatta/vSRX/FortiGate firewall connected via Direct Link Connect.",
    docsUrl: "https://cloud.ibm.com/docs/dl?topic=dl-getting-started",
  },
  {
    id: "vpc_vpn", row: 2, label: "VPC VPN (Site-to-Site)", icon: "⊕", color: "#007d79",
    sub: "IPSec tunnel over internet",
    desc: "IPSec site-to-site tunnels between your on-premises gateway and an IBM Cloud VPC VPN Gateway. " +
          "Traffic is encrypted over the public internet. Lower cost than Direct Link but with higher latency and shared bandwidth. " +
          "Requires Transit Gateway to route traffic from the VPC VPN termination point into the PowerVS workspace. " +
          "Route Tables in the VPC direct post-VPN traffic toward the TGW. " +
          "Typical use: smaller workloads, dev/test environments, or as a redundant backup alongside Direct Link.",
    docsUrl: "https://cloud.ibm.com/docs/vpc?topic=vpc-vpn-overview",
  },
  {
    id: "classic_gw", row: 2, label: "Classic Network Gateway", icon: "⇒", color: "#6929c4",
    sub: "Secure + Public · Classic infrastructure gateway appliance",
    desc: "IBM Cloud Classic Infrastructure Gateway appliances — Juniper vSRX, Fortinet vFSA, or Cisco ASAv — providing " +
          "stateful firewall, NAT, and routing at the Classic network edge. " +
          "Serves both secure (private WAN) and public internet traffic: the appliance can front public ports (HTTP/HTTPS, IBM i 5250, SSH) " +
          "as well as terminate private connectivity from on-premises networks via Direct Link Connect. " +
          "Used when a PowerVS workspace is connected to Classic Infrastructure via a classic link rather than directly into VPC. " +
          "The gateway provides full custom port flexibility beyond the fixed default PowerVS firewall ports, " +
          "including any ports required by IBM i LPARs or custom applications.",
    docsUrl: "https://cloud.ibm.com/docs/gateway-appliance?topic=gateway-appliance-getting-started",
  },
  {
    id: "vpc_fw", row: 2, label: "VPC Firewall / Proxy", icon: "🛡", color: "#6929c4",
    sub: "Secure + Public · Virtual network function in transit VPC",
    desc: "A virtual firewall or proxy appliance (VNF) deployed in a transit VPC handles both secure and public internet traffic. " +
          "For public north-south traffic: internet traffic enters via a Floating IP on the firewall's untrust interface, " +
          "is inspected and NAT'd, then exits through a Public Gateway on the outside subnet. " +
          "Flow: Internet → FIP → PA untrust NIC → PA trust NIC → TGW → PowerVS. " +
          "For private/secure traffic: on-premises traffic arrives via Direct Link or VPN and is inspected before routing to PowerVS. " +
          "East-west traffic between spoke VPCs bypasses the firewall and is secured by VPC Security Groups and Network ACLs. " +
          "Options include Palo Alto VM-Series (single or HA pair with NLB route mode), Fortinet FortiGate, Check Point CloudGuard. " +
          "HA: Two firewall VSIs fronted by an NLB in route mode provide active/active redundancy with sub-second failover. " +
          "IBM Cloud VPC fabric constraint: only TCP/UDP/ICMP are supported — ESP/AH/GRE/VRRP/OSPF are dropped; IPsec requires NAT-T (UDP 4500).",
    docsUrl: "https://cloud.ibm.com/docs/vpc?topic=vpc-about-vnf",
  },

  // Row 2 — entry mechanism (public branch)
  {
    id: "managed_public", row: 2, label: "Managed Public Network", icon: "⊙", color: "#ff832b",
    sub: "Per-instance public VLAN · IBM-managed Juniper vSRX",
    desc: "Enable a public network directly on the PowerVS instance at provisioning time using the 'Public networks' toggle " +
          "(visible in Network interfaces during instance creation). " +
          "IBM attaches a public VLAN to the instance and routes traffic through an IBM-managed Juniper vSRX firewall. " +
          "No Transit Gateway, VPC, or NLB is required — this is the simplest public option. " +
          "Fixed firewall ports open inbound: 22 (SSH), 443 (HTTPS), 992 (IBM i 5250 SSL), ICMP. " +
          "Additional IBM i LPAR ports open: 2005, 2007, 2010, 2012, 9470, 9475, 9476. " +
          "Port 6443 is open in most data centers (not WDC04 or DAL13). " +
          "The port set is fixed — extra ports require a customer-managed firewall appliance connected via Direct Link Connect instead.",
    docsUrl: "https://cloud.ibm.com/docs/power-iaas?topic=power-iaas-network-security",
  },
  {
    id: "public_gw", row: 2, label: "VPC Public Gateway", icon: "↗", color: "#ff832b",
    sub: "VPC outbound-only public egress",
    desc: "A Public Gateway attached to a VPC subnet provides outbound-only public internet access for the VPC/NLB-based public path. " +
          "No inbound connections are permitted through a Public Gateway — only return traffic for outbound-initiated flows. " +
          "For PowerVS outbound internet: the LPAR sends traffic to its default gateway → TGW → VPC → NLB (routing mode) → Public Gateway → internet. " +
          "The NLB in routing mode acts as the routing gateway between the TGW and the public-gateway-attached subnet.",
    docsUrl: "https://cloud.ibm.com/docs/vpc?topic=vpc-about-networking-for-vpc#public-gateway-for-external-connectivity",
  },
  {
    id: "vpc_nlb", row: 2, label: "VPC NLB (Routing Mode)", icon: "⇅", color: "#ff832b",
    sub: "Network load balancer as routing gateway",
    desc: "A private Network Load Balancer configured in routing mode (VNF routing mode) acts as the internet on-ramp for PowerVS. " +
          "For outbound: the VPC routing table directs TGW-arriving traffic to the NLB, which forwards it through the Public Gateway subnet to the internet. " +
          "For inbound: internet traffic for a bound Public Address Range arrives at the NLB's private IP via a VPC ingress routing table, " +
          "and the NLB forwards it through the TGW to the PowerVS workspace. " +
          "VPC Security Groups attached to the NLB are the primary inbound/outbound traffic filter for the public path — " +
          "configure them to allow only the required TCP/UDP ports. Note: PowerVS does not support NAT; the public IP must be configured as a secondary interface inside the guest OS.",
    docsUrl: "https://cloud.ibm.com/docs/power-iaas?topic=power-iaas-powervs-public-network-setup",
  },

  // Row 3 — routing & gateway
  {
    id: "tgw", row: 3, label: "Transit Gateway", icon: "⬡", color: "#6929c4",
    sub: "Hub-and-spoke network fabric",
    desc: "IBM Cloud Transit Gateway connects VPCs, PowerVS workspaces, and Classic Infrastructure " +
          "across regions using a hub-and-spoke model. Required for any path between a VPC and a PowerVS workspace. " +
          "Connections can be local (same region, no extra charge) or global (cross-region). " +
          "GRE enhanced route propagation should be disabled when used with public connectivity. " +
          "Every secure path (Direct Link, VPN, Classic GW, VPC Firewall) and every public path " +
          "(outbound via Public Gateway, inbound via NLB) require a Transit Gateway.",
    docsUrl: "https://cloud.ibm.com/docs/transit-gateway?topic=transit-gateway-getting-started",
  },
  {
    id: "route_tables", row: 3, label: "VPC Route Tables", icon: "⇢", color: "#6929c4",
    sub: "VPC traffic steering rules",
    desc: "Custom VPC route tables control how traffic is directed within a VPC. " +
          "For outbound public traffic: a routing table with Transit Gateway as traffic source advertises PowerVS CIDR routes; " +
          "a default route (0.0.0.0/0) pointing to the NLB's private IP steers internet-bound traffic to the NLB. " +
          "For inbound public traffic: a separate ingress routing table (traffic source = Internet) routes the bound Public Address Range to the NLB. " +
          "For VPN: route tables steer post-VPN traffic toward the TGW. " +
          "Advertise flag must be set to On for routes that need to be visible across the TGW to PowerVS.",
    docsUrl: "https://cloud.ibm.com/docs/vpc?topic=vpc-about-custom-routes",
  },

  // Row 4 — security controls (VPC plane)
  {
    id: "vpc_nacl", row: 4, label: "VPC Network ACLs", icon: "≡", color: "#9f1853",
    sub: "VPC · subnet-level · stateless",
    desc: "VPC Network Access Control Lists (NACLs) are stateless subnet-level firewalls. " +
          "Every VPC subnet has exactly one ACL; the default ACL allows all inbound and outbound traffic. " +
          "Rules are evaluated in priority order (lowest number first); unmatched traffic is implicitly denied. " +
          "Because NACLs are stateless, you must define explicit rules for both directions of any allowed flow — " +
          "e.g. both the outbound TCP SYN and the inbound TCP SYN-ACK for a connection. " +
          "Use NACLs as a coarse perimeter defence at the subnet boundary, and Security Groups for fine-grained instance-level control.",
    docsUrl: "https://cloud.ibm.com/docs/vpc?topic=vpc-using-acls",
  },
  {
    id: "vpc_sg", row: 4, label: "VPC Security Groups", icon: "🔐", color: "#9f1853",
    sub: "VPC · instance / NLB / VPN · stateful",
    desc: "VPC Security Groups are stateful, instance-level firewalls attached to VPC resources: " +
          "virtual server network interfaces, NLBs, VPN gateways, and endpoint gateways. " +
          "Rules are allow-only — unmatched traffic is denied by default. Because they are stateful, " +
          "a single inbound rule automatically permits the corresponding return traffic. " +
          "Security groups can reference other security groups as sources, enabling micro-segmentation. " +
          "In the PowerVS public connectivity pattern, Security Groups on the NLB are the primary control point " +
          "for which ports (e.g. 22, 443) are permitted from the internet to the PowerVS instance. " +
          "Multiple security groups can be attached to a single resource; rules are unioned (least-restrictive wins).",
    docsUrl: "https://cloud.ibm.com/docs/vpc?topic=vpc-using-security-groups",
  },

  // Row 4 — security controls (PowerVS plane)
  {
    id: "pvs_nsg", row: 4, label: "PowerVS NSGs", icon: "⬧", color: "#6929c4",
    sub: "PowerVS · NIC-level · inbound deny-by-default",
    desc: "PowerVS Network Security Groups (NSGs) are native to the PowerVS network plane — distinct from VPC Security Groups. " +
          "They control inbound traffic at the network interface (NIC) level within a PER-enabled PowerVS workspace. " +
          "All outbound traffic is automatically permitted. Inbound traffic is denied by default unless an explicit allow rule matches. " +
          "Deny rules are evaluated first and take highest precedence; allow rules are evaluated after. " +
          "Traffic is matched against Network Address Groups (NAGs) — custom named CIDR collections — rather than raw IPs, " +
          "and matches the most specific CIDR first. The default NAG (0.0.0.0/0) is bypassed if a more specific custom NAG matches. " +
          "NSGs are available at no extra cost, require PER-enabled workspaces (CRN-based metering), " +
          "and are supported on AIX, IBM i, Linux, and OpenShift workloads.",
    docsUrl: "https://cloud.ibm.com/docs/power-iaas?topic=power-iaas-nsg",
  },
];

// Which nodes are children of which (determines highlight propagation)
const NET_EDGES = [
  // pvs → intent
  { from: "pvs",         to: "secure"      },
  { from: "pvs",         to: "public"      },
  // secure → entry
  { from: "secure",      to: "direct_link" },
  { from: "secure",      to: "vpc_vpn"     },
  { from: "secure",      to: "classic_gw"  },
  { from: "secure",      to: "vpc_fw"      },
  // public → entry
  // classic_gw and vpc_fw serve BOTH secure and public — also reachable from public intent
  { from: "public",      to: "managed_public" },
  { from: "public",      to: "classic_gw"     },
  { from: "public",      to: "vpc_fw"         },
  { from: "public",      to: "public_gw"      },
  { from: "public",      to: "vpc_nlb"        },
  // managed public → PowerVS NSG only (no VPC layer; vSRX is IBM-managed)
  { from: "managed_public", to: "pvs_nsg"     },
  // entry → routing
  { from: "direct_link", to: "tgw"         },
  { from: "direct_link", to: "route_tables"},
  { from: "vpc_vpn",     to: "tgw"         },
  { from: "vpc_vpn",     to: "route_tables"},
  { from: "classic_gw",  to: "tgw"         },
  { from: "classic_gw",  to: "route_tables"},
  { from: "vpc_fw",      to: "tgw"         },
  { from: "vpc_fw",      to: "route_tables"},
  { from: "public_gw",   to: "tgw"         },
  { from: "public_gw",   to: "route_tables"},
  { from: "vpc_nlb",     to: "tgw"         },
  { from: "vpc_nlb",     to: "route_tables"},
  { from: "vpc_nlb",     to: "public_gw"   },
  // routing → security controls
  { from: "tgw",          to: "vpc_nacl"   },
  { from: "tgw",          to: "vpc_sg"     },
  { from: "tgw",          to: "pvs_nsg"    },
  { from: "route_tables", to: "vpc_nacl"   },
  { from: "route_tables", to: "vpc_sg"     },
  // NLB also enforced by VPC SGs
  { from: "vpc_nlb",      to: "vpc_sg"     },
];

// For a clicked node, collect all nodes that should light up:
// ancestors (everything upstream to pvs) + descendants (everything downstream).
function netReachable(clickedId) {
  const reachable = new Set([clickedId]);

  // Walk descendants
  const queue = [clickedId];
  while (queue.length) {
    const cur = queue.shift();
    NET_EDGES.forEach((e) => {
      if (e.from === cur && !reachable.has(e.to)) {
        reachable.add(e.to);
        queue.push(e.to);
      }
    });
  }

  // Walk ancestors
  const aQueue = [clickedId];
  const visited = new Set([clickedId]);
  while (aQueue.length) {
    const cur = aQueue.shift();
    NET_EDGES.forEach((e) => {
      if (e.to === cur && !visited.has(e.from)) {
        visited.add(e.from);
        reachable.add(e.from);
        aQueue.push(e.from);
      }
    });
  }

  return reachable;
}

function renderNetworkView() {
  const main = document.getElementById("main");
  let area = document.getElementById("network-area");
  if (!area) {
    area = document.createElement("div");
    area.id = "network-area";
    const sidebar = document.getElementById("sidebar");
    main.insertBefore(area, sidebar);
  }
  area.innerHTML = "";

  // Group nodes by row
  const rows = {};
  NET_NODES.forEach((n) => {
    if (!rows[n.row]) rows[n.row] = [];
    rows[n.row].push(n);
  });

  const ROW_LABELS = [
    "PowerVS Workspace",
    "Connection Intent",
    "Entry Mechanism",
    "Routing & Gateway",
    "Security Controls (VPC + PowerVS)",
  ];

  const maxRow = Math.max(...NET_NODES.map((n) => n.row));
  for (let r = 0; r <= maxRow; r++) {
    const rowNodes = rows[r] || [];

    const rowEl = document.createElement("div");
    rowEl.className = "net-row";
    rowEl.dataset.row = r;

    const rowLabel = document.createElement("div");
    rowLabel.className = "net-row-label";
    rowLabel.textContent = ROW_LABELS[r] || `Row ${r}`;
    rowEl.appendChild(rowLabel);

    const rowCards = document.createElement("div");
    rowCards.className = "net-row-cards";

    // For Row 4, insert a divider between VPC-plane and PowerVS-plane cards
    const vpcPlaneIds  = new Set(["vpc_nacl", "vpc_sg"]);
    const pvsPlanIds   = new Set(["pvs_nsg"]);
    let dividerInserted = false;

    rowNodes.forEach((node) => {
      // Insert plane divider before first PowerVS-plane card in Row 4
      if (r === 4 && pvsPlanIds.has(node.id) && !dividerInserted) {
        dividerInserted = true;
        const divider = document.createElement("div");
        divider.className = "net-plane-divider";
        divider.textContent = "PowerVS plane";
        rowCards.appendChild(divider);
      }

      const card = document.createElement("div");
      card.className = "net-card";
      card.dataset.id = node.id;
      card.dataset.row = node.row;
      // Stamp plane for styling
      if (vpcPlaneIds.has(node.id))  card.dataset.plane = "vpc";
      if (pvsPlanIds.has(node.id))   card.dataset.plane = "pvs";
      card.style.setProperty("--net-color", node.color);

      const icon = document.createElement("div");
      icon.className = "net-card-icon";
      icon.textContent = node.icon;
      card.appendChild(icon);

      const body = document.createElement("div");
      body.className = "net-card-body";

      const label = document.createElement("div");
      label.className = "net-card-label";
      label.textContent = node.label;
      body.appendChild(label);

      const sub = document.createElement("div");
      sub.className = "net-card-sub";
      sub.textContent = node.sub;
      body.appendChild(sub);

      card.appendChild(body);

      card.addEventListener("click", () => {
        if (state.netSelected === node.id) {
          state.netSelected = null;
        } else {
          state.netSelected = node.id;
        }
        applyNetworkHighlights();
        renderNetworkSidebar(node.id);
      });

      rowCards.appendChild(card);
    });

    rowEl.appendChild(rowCards);
    area.appendChild(rowEl);
  }

  applyNetworkHighlights();
}

function applyNetworkHighlights() {
  const area = document.getElementById("network-area");
  if (!area) return;

  const sel = state.netSelected;
  const reachable = sel ? netReachable(sel) : null;

  area.querySelectorAll(".net-card").forEach((card) => {
    const id = card.dataset.id;
    const isSelected = id === sel;
    const isReachable = reachable ? reachable.has(id) : false;

    card.classList.toggle("is-selected", isSelected);
    card.classList.toggle("is-reachable", !isSelected && isReachable);
    card.classList.toggle("is-dimmed", Boolean(reachable && !isReachable));
  });
}

function renderNetworkSidebar(nodeId) {
  const node = NET_NODES.find((n) => n.id === nodeId);
  if (!node) return;

  const sidebar = document.getElementById("sidebar");
  sidebar.classList.add("is-open");

  const children = NET_EDGES
    .filter((e) => e.from === nodeId)
    .map((e) => NET_NODES.find((n) => n.id === e.to))
    .filter(Boolean);

  const parents = NET_EDGES
    .filter((e) => e.to === nodeId)
    .map((e) => NET_NODES.find((n) => n.id === e.from))
    .filter(Boolean);

  const docsLink = node.docsUrl
    ? `<a class="sb-link" href="${escapeHtml(node.docsUrl)}" target="_blank" rel="noopener noreferrer">
        <span>IBM Documentation</span>
        <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor"><path d="M10 2v1.5h2.44L6.97 9.03l1.06 1.06 5.47-5.47V7H15V2h-5z"/><path d="M13 13.5H3v-10h4.5V2H3a1.5 1.5 0 0 0-1.5 1.5v10A1.5 1.5 0 0 0 3 15h10a1.5 1.5 0 0 0 1.5-1.5V9h-1.5v4.5z"/></svg>
       </a>`
    : "";

  const relatedHtml = (label, items) => items.length === 0 ? "" : `
    <div class="sb-section">
      <div class="sb-section-title">${label}</div>
      <ul class="sb-list">
        ${items.map((n) => `<li><strong>${escapeHtml(n.label)}</strong> — ${escapeHtml(n.sub)}</li>`).join("")}
      </ul>
    </div>`;

  els.sidebar.innerHTML = `
    <div class="sb-category">${escapeHtml(node.sub)}</div>
    <div class="sb-title">${escapeHtml(node.label)}</div>
    <div class="sb-section">
      <div class="sb-section-title">Overview</div>
      <div class="sb-description">${escapeHtml(node.desc)}</div>
    </div>
    ${relatedHtml("Requires / Connects To", children)}
    ${relatedHtml("Part of", parents)}
    ${docsLink ? `<div class="sb-section">${docsLink}</div>` : ""}
  `;
}

// ---------------------------------------------------------------------------
// Availability view — hardware availability by datacenter + machine type filter
// ---------------------------------------------------------------------------

// Human-readable labels and categories for each machine type
const MACHINE_META = {
  e1050: { label: "e1050",  family: "Power10", arch: "POWER10", desc: "Entry Power10 scale-up" },
  e1080: { label: "e1080",  family: "Power10", arch: "POWER10", desc: "Mid-range Power10 scale-up" },
  e1150: { label: "e1150",  family: "Power11", arch: "POWER11", desc: "Entry Power11 scale-up" },
  e1180: { label: "e1180",  family: "Power11", arch: "POWER11", desc: "Mid-range Power11 scale-up" },
  s1022: { label: "s1022",  family: "Power10", arch: "POWER10", desc: "Power10 scale-out 2-socket" },
  s1122: { label: "s1122",  family: "Power11", arch: "POWER11", desc: "Power11 scale-out 2-socket" },
};

const CAP_META = {
  cloud_connections:       { label: "Cloud Connections",        abbr: "CC"  },
  dedicated_hosts:         { label: "Dedicated Hosts",          abbr: "DH"  },
  disaster_recovery:       { label: "Disaster Recovery",        abbr: "DR"  },
  network_security_groups: { label: "Network Security Groups",  abbr: "NSG" },
  vpmem:                   { label: "Virtual Persistent Memory",abbr: "vPM" },
};

// Region prefix → geographic label mapping for display grouping
function regionGeo(region) {
  if (/^us-east|wdc/.test(region))      return "US East";
  if (/^us-south|dal/.test(region))     return "US South";
  if (/^mon|tor/.test(region))          return "Canada";
  if (/^sao/.test(region))              return "Brazil";
  if (/^eu-de|fra/.test(region))        return "Germany";
  if (/^lon/.test(region))              return "UK";
  if (/^mad/.test(region))              return "Spain";
  if (/^osa|tok/.test(region))          return "Japan";
  if (/^syd/.test(region))              return "Australia";
  if (/^che/.test(region))              return "India (Chennai)";
  if (/^in-mum/.test(region))           return "India (Mumbai)";
  return "Other";
}

const GEO_ORDER = [
  "US East", "US South", "Canada", "Brazil",
  "Germany", "UK", "Spain",
  "India (Chennai)", "India (Mumbai)", "Japan", "Australia",
  "Other",
];

function renderAvailabilityView() {
  const main = document.getElementById("main");
  let area = document.getElementById("avail-area");
  if (!area) {
    area = document.createElement("div");
    area.id = "avail-area";
    const sidebar = document.getElementById("sidebar");
    main.insertBefore(area, sidebar);
  }
  area.innerHTML = "";

  const data = state.availSystems;
  if (!data) {
    area.innerHTML = `<div class="avail-loading">Hardware availability data not loaded.</div>`;
    return;
  }

  // --- Header bar ---
  const header = document.createElement("div");
  header.className = "avail-header";

  const titleEl = document.createElement("div");
  titleEl.className = "avail-title";
  const genAt = new Date(data.generated_at);
  const genStr = genAt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  titleEl.innerHTML = `<strong>${data.datacenter_count} datacenters</strong> &nbsp;·&nbsp; <span class="avail-gen-date">Refreshed ${genStr}</span>`;
  header.appendChild(titleEl);

  // Machine type filter chips
  const filterWrap = document.createElement("div");
  filterWrap.className = "avail-filter";

  const allBtn = document.createElement("button");
  allBtn.type = "button";
  allBtn.className = `avail-chip${!state.availFilter ? " is-active" : ""}`;
  allBtn.textContent = "All hardware";
  allBtn.setAttribute("aria-pressed", !state.availFilter ? "true" : "false");
  allBtn.addEventListener("click", () => {
    state.availFilter = null;
    applyAvailabilityFilter();
  });
  filterWrap.appendChild(allBtn);

  data.all_machine_types.forEach((mt) => {
    const meta = MACHINE_META[mt] || { label: mt, family: "", desc: mt };
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `avail-chip${state.availFilter === mt ? " is-active" : ""}`;
    btn.dataset.mt = mt;
    btn.setAttribute("aria-pressed", state.availFilter === mt ? "true" : "false");

    const nameEl = document.createElement("span");
    nameEl.className = "avail-chip-name";
    nameEl.textContent = meta.label;
    btn.appendChild(nameEl);

    if (meta.family) {
      const fam = document.createElement("span");
      fam.className = `avail-chip-fam avail-chip-fam--${meta.family.toLowerCase().replace(/\s+/g, "")}`;
      fam.textContent = meta.family;
      btn.appendChild(fam);
    }

    btn.addEventListener("click", () => {
      state.availFilter = state.availFilter === mt ? null : mt;
      applyAvailabilityFilter();
    });
    filterWrap.appendChild(btn);
  });

  header.appendChild(filterWrap);
  area.appendChild(header);

  // --- Cards grid ---
  const grid = document.createElement("div");
  grid.className = "avail-grid";
  grid.id = "avail-grid";

  // Group datacenters by geography
  const geoGroups = {};
  data.datacenters.forEach((dc) => {
    const geo = regionGeo(dc.region);
    if (!geoGroups[geo]) geoGroups[geo] = [];
    geoGroups[geo].push(dc);
  });

  GEO_ORDER.forEach((geo) => {
    const dcs = geoGroups[geo];
    if (!dcs || dcs.length === 0) return;

    const group = document.createElement("div");
    group.className = "avail-geo-group";

    const geoLabel = document.createElement("div");
    geoLabel.className = "avail-geo-label";
    geoLabel.textContent = geo;
    group.appendChild(geoLabel);

    const cardsRow = document.createElement("div");
    cardsRow.className = "avail-cards-row";

    dcs.forEach((dc) => {
      const card = buildDcCard(dc);
      cardsRow.appendChild(card);
    });

    group.appendChild(cardsRow);
    grid.appendChild(group);
  });

  area.appendChild(grid);
  applyAvailabilityFilter();
}

function buildDcCard(dc) {
  const card = document.createElement("div");
  card.className = "avail-card";
  card.dataset.region = dc.region;

  // All machine types this DC supports (union of general + dedicated)
  const allMts = new Set([...dc.systems.general, ...dc.systems.dedicated]);
  card.dataset.mts = [...allMts].join(",");

  // Region name
  const regionEl = document.createElement("div");
  regionEl.className = "avail-card-region";
  regionEl.textContent = dc.region;
  card.appendChild(regionEl);

  // Machine type availability rows
  const mtSection = document.createElement("div");
  mtSection.className = "avail-card-mts";

  const allTypes = Object.keys(MACHINE_META);
  allTypes.forEach((mt) => {
    const meta = MACHINE_META[mt];
    const inGeneral   = dc.systems.general.includes(mt);
    const inDedicated = dc.systems.dedicated.includes(mt);
    if (!inGeneral && !inDedicated) return;

    const row = document.createElement("div");
    row.className = "avail-mt-row";
    row.dataset.mt = mt;

    const nameSpan = document.createElement("span");
    nameSpan.className = `avail-mt-name avail-mt-name--${meta.family.toLowerCase().replace(/\s+/g, "")}`;
    nameSpan.textContent = mt;
    row.appendChild(nameSpan);

    const badges = document.createElement("span");
    badges.className = "avail-mt-badges";

    if (inGeneral) {
      const b = document.createElement("span");
      b.className = "avail-badge avail-badge--general";
      b.textContent = "Shared";
      badges.appendChild(b);
    }
    if (inDedicated) {
      const b = document.createElement("span");
      b.className = "avail-badge avail-badge--dedicated";
      b.textContent = "Dedicated";
      badges.appendChild(b);
    }

    row.appendChild(badges);
    mtSection.appendChild(row);
  });

  card.appendChild(mtSection);

  // Capability badges
  const capSection = document.createElement("div");
  capSection.className = "avail-card-caps";

  Object.entries(CAP_META).forEach(([key, meta]) => {
    const pill = document.createElement("span");
    const enabled = dc.capabilities[key];
    pill.className = `avail-cap-pill${enabled ? " is-enabled" : " is-disabled"}`;
    pill.title = meta.label;
    pill.textContent = meta.abbr;
    capSection.appendChild(pill);
  });

  card.appendChild(capSection);
  return card;
}

function applyAvailabilityFilter() {
  const area = document.getElementById("avail-area");
  if (!area) return;

  const mt = state.availFilter;

  // Update chips
  area.querySelectorAll(".avail-chip").forEach((chip) => {
    const chipMt = chip.dataset.mt || null;
    const isActive = chipMt === mt;
    chip.classList.toggle("is-active", isActive);
    chip.setAttribute("aria-pressed", isActive ? "true" : "false");
  });

  // Update cards — hide those that don't have the selected machine type
  area.querySelectorAll(".avail-card").forEach((card) => {
    const mts = card.dataset.mts ? card.dataset.mts.split(",") : [];
    const visible = !mt || mts.includes(mt);
    card.classList.toggle("is-hidden", !visible);
    card.classList.toggle("is-highlighted", Boolean(mt && visible));
  });

  // Highlight the matching MT rows inside visible cards
  area.querySelectorAll(".avail-mt-row").forEach((row) => {
    row.classList.toggle("is-focused", Boolean(mt && row.dataset.mt === mt));
    row.classList.toggle("is-dimmed", Boolean(mt && row.dataset.mt !== mt));
  });

  // Update geo group visibility — hide groups where all cards are hidden
  area.querySelectorAll(".avail-geo-group").forEach((group) => {
    const hasVisible = group.querySelectorAll(".avail-card:not(.is-hidden)").length > 0;
    group.classList.toggle("is-empty", !hasVisible);
  });
}

async function load() {
  const [playsDoc, products, connections, availSystems] = await Promise.all([
    fetch("./data/powervs/plays.json", { cache: "no-store" }).then((r) => r.json()),
    fetch("./data/powervs/products.json", { cache: "no-store" }).then((r) => r.json()),
    fetch("./data/powervs/connections.json", { cache: "no-store" }).then((r) => r.json()),
    fetch("./data/powervs/available-systems.json", { cache: "no-store" }).then((r) => r.json()),
  ]);

  state.viewId = "powervs";
  state.viewMeta = playsDoc.view;
  state.plays = playsDoc.plays;
  state.playOrder = playsDoc.playOrder;
  state.categories = playsDoc.categories;
  state.products = products;
  state.connections = connections;
  state.availSystems = availSystems;
  state.selectedId = null;
  state.laneFilter = null;

  bindChrome();
  renderViewSwitch();
  renderLegend();
  renderOsFilter();
  renderFooter();
  renderSidebar();

  // Read initial view from URL hash (e.g. #availability, #architecture)
  const initialView = normalizeViewId(location.hash.slice(1));
  state.viewMode = null; // force switchToView to render
  switchToView(initialView);

  // Keep hash in sync when user navigates back/forward
  window.addEventListener("hashchange", () => {
    switchToView(normalizeViewId(location.hash.slice(1)));
  });

  if (els.footerHint) {
    els.footerHint.textContent =
      "Map: click a hub or service · Architecture: hybrid connectivity · Network: trace a path · Availability: filter by machine type";
  }
}

load().catch((err) => {
  els.sidebar.innerHTML = `<p class="sb-description">Could not load catalog: ${escapeHtml(err.message)}. Serve this folder over HTTP so the JSON feed can load.</p>`;
});
