/* Static F1 Pit-Wall Telemetry & Replay Inspector (zero external runtime dependencies). */

import { GLOSSARY, LEARN_CHAPTERS, RACE_STORIES } from "./stories.js";
import { createBestTrackStage } from "./track_three.js";
import { getTeamColor } from "./tracks.js";

const BUNDLE_BASE = "./bundles";
const SVG_NS = "http://www.w3.org/2000/svg";

const state = {
  manifest: null,
  cases: new Map(),
  activeSlug: null,
  lapIndex: 0,
  playing: false,
  playTimer: null,
  selectedSensKey: "baseline",
  selectedPitLap: null,
  activeStoryStep: 0,
  viewMode: "broadcast", // "broadcast" | "engineer"
  primaryTab: "replay", // "replay" | "learn"
  gapMode: "leader", // "leader" | "interval"
  showAllCars: false,
  trackStage: null,
};

const els = {
  themeToggle: document.getElementById("theme-toggle"),
  navReplay: document.getElementById("nav-replay"),
  navLearn: document.getElementById("nav-learn"),
  viewBroadcast: document.getElementById("view-broadcast"),
  viewEngineer: document.getElementById("view-engineer"),
  liveBadge: document.getElementById("live-badge"),
  replaySection: document.getElementById("view-replay-section"),
  learnSection: document.getElementById("view-learn-section"),
  learnChapters: document.getElementById("learn-chapters"),
  btnToggleAllLearn: document.getElementById("btn-toggle-all-learn"),
  glossaryRoot: document.getElementById("glossary-root"),
  tablist: document.getElementById("case-tablist"),
  statusBanner: document.getElementById("status-banner"),
  caseHero: document.getElementById("case-hero"),
  caseTitle: document.getElementById("case-title"),
  caseSubtitle: document.getElementById("case-subtitle"),
  caseMeta: document.getElementById("case-meta"),
  storyBrief: document.getElementById("story-brief"),
  storySteps: document.getElementById("story-steps"),
  storyNote: document.getElementById("story-note"),
  fiaRail: document.getElementById("fia-rail"),
  fiaFlagBadge: document.getElementById("fia-flag-badge"),
  telemetryStrip: document.getElementById("lap-telemetry-strip"),
  trackStageShell: document.getElementById("track-stage-shell"),
  trackCanvas: document.getElementById("track-canvas"),
  trackHudCanvas: document.getElementById("track-hud-canvas"),
  rendererBadge: document.getElementById("renderer-badge"),
  cam3d: document.getElementById("cam-3d"),
  camChase: document.getElementById("cam-chase"),
  camTop: document.getElementById("cam-top"),
  camOrbit: document.getElementById("cam-orbit"),
  camZoomIn: document.getElementById("cam-zoom-in"),
  camZoomOut: document.getElementById("cam-zoom-out"),
  rejoinPills: document.getElementById("rejoin-pills"),
  rejoinSummary: document.getElementById("rejoin-summary"),
  lapSlider: document.getElementById("lap-slider"),
  lapReadout: document.getElementById("lap-readout"),
  lapTotal: document.getElementById("lap-total"),
  eventMarkers: document.getElementById("event-markers"),
  timingHeadRow: document.getElementById("timing-thead-row"),
  timingBody: document.getElementById("timing-body"),
  stintRows: document.getElementById("stint-rows"),
  btnGapMode: document.getElementById("btn-gap-mode"),
  btnShowAllCars: document.getElementById("btn-show-all-cars"),
  btnDecisionLap: document.getElementById("btn-decision-lap"),
  btnPlay: document.getElementById("btn-play"),
  scoredKpis: document.getElementById("scored-kpis"),
  scoredChart: document.getElementById("scored-chart"),
  scoredTooltip: document.getElementById("scored-tooltip"),
  scoredCaption: document.getElementById("scored-caption"),
  regretChart: document.getElementById("regret-chart"),
  regretTooltip: document.getElementById("regret-tooltip"),
  regretCaption: document.getElementById("regret-caption"),
  regretBody: document.getElementById("regret-body"),
  jointPanel: document.getElementById("joint-panel"),
  jointBody: document.getElementById("joint-body"),
  sensList: document.getElementById("sensitivity-list"),
  sensDetail: document.getElementById("sensitivity-detail"),
  benchmarkSub: document.getElementById("benchmark-sub"),
  benchmarkCards: document.getElementById("benchmark-cards"),
  rawBenchmarkDetails: document.getElementById("raw-benchmark-details"),
  benchmarkBody: document.getElementById("benchmark-body"),
};

function setupThemeToggle() {
  const meta = document.querySelector('meta[name="color-scheme"]');

  function applyTheme(storedValue) {
    meta.content = storedValue ?? "dark light";
    if (state.trackStage) state.trackStage.draw();
  }

  els.themeToggle.addEventListener("click", () => {
    let currentStored = null;
    try {
      currentStored = localStorage.getItem("color-scheme");
    } catch {
      currentStored = meta.content === "dark light" ? null : meta.content;
    }
    const renderedDark = currentStored ? currentStored === "dark" : true;
    const nextStored = renderedDark ? "light" : "dark";
    try {
      localStorage.setItem("color-scheme", nextStored);
    } catch {
      // Apply in-memory even if storage is blocked.
    }
    applyTheme(nextStored);
  });

  window.addEventListener("storage", (ev) => {
    if (ev.key === "color-scheme") {
      applyTheme(ev.newValue);
    }
  });
}

function showError(message) {
  els.statusBanner.textContent = message;
  els.statusBanner.hidden = false;
}

function clearError() {
  els.statusBanner.hidden = true;
  els.statusBanner.textContent = "";
}

function syncSliderVars() {
  els.lapSlider.style.setProperty("--attr-min", els.lapSlider.min || "1");
  els.lapSlider.style.setProperty("--attr-max", els.lapSlider.max || "1");
  els.lapSlider.style.setProperty("--control-value", els.lapSlider.value || "1");
}

function stopPlayback() {
  if (state.playTimer !== null) {
    clearInterval(state.playTimer);
    state.playTimer = null;
  }
  state.playing = false;
  els.btnPlay.setAttribute("aria-pressed", "false");
  els.btnPlay.textContent = "Play laps";
}

function createSvgEl(tag, attrs = {}, textContent = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  if (textContent !== null) {
    node.textContent = textContent;
  }
  return node;
}

function positionTooltip(tooltipEl, svgEl, clientX, clientY, text) {
  const rect = svgEl.getBoundingClientRect();
  tooltipEl.textContent = text;
  tooltipEl.hidden = false;
  const x = Math.min(Math.max(8, clientX - rect.left + 12), Math.max(8, rect.width - 260));
  const y = Math.max(8, clientY - rect.top - 38);
  tooltipEl.style.left = `${x}px`;
  tooltipEl.style.top = `${y}px`;
}

function formatPerturbationLabel(key) {
  const labels = {
    baseline: "Baseline (causal prior)",
    "new_compound_0.25s_slower": "New tyre +0.25 s/lap slower",
    "new_compound_0.25s_faster": "New tyre -0.25 s/lap faster",
    sc_vsc_hazard_disabled: "SC/VSC hazard disabled",
    "rival_pit_aggression_1.35x": "Rival pit aggression 1.35x",
    "pit_stop_variance_1.5x": "Pit-stop execution SD 1.5x",
  };
  return labels[key] || key.replaceAll("_", " ");
}

function formatTrackBadge(status) {
  if (status === "SC") return "SAFETY CAR DEPLOYED";
  if (status === "VSC") return "VIRTUAL SAFETY CAR";
  if (status === "RED") return "RED FLAG";
  return "GREEN FLAG";
}

function renderGlossaryPopovers() {
  els.glossaryRoot.replaceChildren();
  for (const item of GLOSSARY) {
    const pop = document.createElement("div");
    pop.id = `gloss-${item.id}`;
    pop.setAttribute("popover", "auto");
    pop.className = "glossary-popover";
    const h = document.createElement("h4");
    h.textContent = item.term;
    const p = document.createElement("p");
    p.textContent = item.body;
    pop.append(h, p);
    els.glossaryRoot.appendChild(pop);
  }
}

function renderLearnChapters() {
  els.learnChapters.replaceChildren();
  LEARN_CHAPTERS.forEach((ch, idx) => {
    const det = document.createElement("details");
    if (idx === 0) det.open = true;

    const sum = document.createElement("summary");
    sum.textContent = ch.title;
    det.appendChild(sum);

    const body = document.createElement("div");
    body.className = "chapter-body";

    const lead = document.createElement("p");
    lead.className = "chapter-lead";
    lead.textContent = ch.lead;
    body.appendChild(lead);

    const grid = document.createElement("div");
    grid.className = "chapter-grid";
    const blocks = [
      ["First-principles intuition", ch.intuition],
      ["Real F1 moment", ch.f1Moment],
      ["Minimal math model", ch.simpleMath],
      ["Why naive ML fails", ch.naiveFailure],
    ];
    for (const [label, text] of blocks) {
      const box = document.createElement("div");
      box.className = "chapter-block";
      const strong = document.createElement("strong");
      strong.textContent = label;
      const p = document.createElement("p");
      p.textContent = text;
      box.append(strong, p);
      grid.appendChild(box);
    }
    body.appendChild(grid);

    const proof = document.createElement("div");
    proof.className = "chapter-block";
    const pStrong = document.createElement("strong");
    pStrong.textContent = "Measured 86-race verdict";
    const pText = document.createElement("p");
    pText.textContent = ch.proof86;
    proof.append(pStrong, pText);
    body.appendChild(proof);

    det.appendChild(body);
    els.learnChapters.appendChild(det);
  });

  const syncToggleBtn = () => {
    const items = [...els.learnChapters.querySelectorAll("details")];
    const allOpen = items.length > 0 && items.every((d) => d.open);
    els.btnToggleAllLearn.setAttribute("aria-expanded", allOpen ? "true" : "false");
    els.btnToggleAllLearn.textContent = allOpen ? "Collapse all chapters" : "Expand all chapters";
  };

  els.learnChapters.addEventListener(
    "toggle",
    (ev) => {
      if (ev.target.matches("details")) syncToggleBtn();
    },
    { capture: true }
  );

  els.btnToggleAllLearn.addEventListener("click", () => {
    const items = [...els.learnChapters.querySelectorAll("details")];
    const allOpen = items.every((d) => d.open);
    for (const d of items) d.open = !allOpen;
    syncToggleBtn();
  });
  syncToggleBtn();
}

function renderBenchmarkSection(manifest) {
  els.benchmarkSub.childNodes[0].textContent =
    `Trained strictly on ${manifest.n_races_train} races (2023 to 2024) and tested blind on ` +
    `${manifest.n_races_2025} unseen 2025 races plus ${manifest.n_races_2026} unseen 2026 new-car races. ` +
    `1,000 full 20-car coupled ML rollouts finish in ${manifest.sim20_1000_rollouts_median_ms.toFixed(0)} ms median on CPU. `;

  els.benchmarkCards.replaceChildren();
  const cards = [
    [
      "What worked consistently",
      "Hybrid tyre-pace + OOF-calibrated rival pit & compound + overtaking models beat naive baselines across both 2025 and 2026 rule shifts.",
    ],
    [
      "Why coupled 20-car sim matters",
      "On rainy crossovers (`wet_or_mixed`, N=68) and 2026 undercut battles (79.1% accuracy, 0.1538 Brier), traffic + compound dynamics beat regression.",
    ],
    [
      "Where ML lost honestly",
      "Random Safety Car incidents resisted 10-feature GBDTs (`ML-4 REJECTED`). Keeping regularized priors guarantees honest out-of-sample discipline.",
    ],
  ];
  for (const [title, desc] of cards) {
    const div = document.createElement("div");
    div.className = "bench-card";
    const h4 = document.createElement("h4");
    h4.textContent = title;
    const p = document.createElement("p");
    p.textContent = desc;
    div.append(h4, p);
    els.benchmarkCards.appendChild(div);
  }

  els.benchmarkBody.replaceChildren();
  for (const row of manifest.models) {
    const tr = document.createElement("tr");
    const th = document.createElement("th");
    th.scope = "row";
    th.textContent = row.model_id;
    tr.appendChild(th);

    const cells = [row.task, row.split_2025, row.split_2026, row.verdict.replaceAll("_", " ")];
    cells.forEach((val, idx) => {
      const td = document.createElement("td");
      td.textContent = val;
      if (idx === 1 || idx === 2) td.className = "mono";
      if (idx === 3) td.className = `mono verdict-${row.verdict}`;
      tr.appendChild(td);
    });
    els.benchmarkBody.appendChild(tr);
  }

  els.rawBenchmarkDetails.open = state.viewMode === "engineer";
}

function renderTabs(manifest) {
  const initialTabColors = {
    PIA: "#ff8000",
    NOR: "#ff8000",
    ANT: "#27f4d2",
    VER: "#3671c6",
  };
  els.tablist.replaceChildren();
  manifest.case_studies.forEach((cs, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.role = "tab";
    btn.id = `tab-${cs.slug}`;
    btn.className = "case-tab";
    btn.dataset.slug = cs.slug;
    btn.setAttribute("aria-selected", idx === 0 ? "true" : "false");
    if (initialTabColors[cs.target_driver_code]) {
      btn.style.setProperty("--tab-color", initialTabColors[cs.target_driver_code]);
    }

    const pip = document.createElement("span");
    pip.className = "tab-team-pip";
    pip.setAttribute("aria-hidden", "true");
    btn.append(pip, `${cs.year} ${cs.circuit} (${cs.target_driver_code})`);

    btn.addEventListener("click", () => selectCase(cs.slug));
    btn.addEventListener("keydown", (ev) => {
      const tabs = [...els.tablist.querySelectorAll('[role="tab"]')];
      const cur = tabs.indexOf(btn);
      let nextIdx = cur;
      if (ev.key === "ArrowRight") nextIdx = (cur + 1) % tabs.length;
      else if (ev.key === "ArrowLeft") nextIdx = (cur - 1 + tabs.length) % tabs.length;
      else if (ev.key === "Home") nextIdx = 0;
      else if (ev.key === "End") nextIdx = tabs.length - 1;
      else return;
      ev.preventDefault();
      const targetTab = tabs[nextIdx];
      targetTab.focus();
      selectCase(targetTab.dataset.slug);
    });
    els.tablist.appendChild(btn);
  });
}

function renderStoryPanel(bundle) {
  const story = RACE_STORIES[bundle.slug];
  if (!story) {
    els.storyBrief.textContent = bundle.subtitle;
    els.storySteps.replaceChildren();
    els.storyNote.textContent = "";
    return;
  }
  els.storyBrief.textContent = story.brief;
  els.storyNote.textContent = `Audit takeaway: ${story.verdict}`;

  els.storySteps.replaceChildren();
  story.steps.forEach((step, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "story-step-btn";
    if (idx === state.activeStoryStep) {
      btn.setAttribute("aria-current", "step");
    }
    const t = document.createElement("span");
    t.className = "story-step-title";
    t.textContent = step.title;
    const d = document.createElement("span");
    d.className = "story-step-desc";
    d.textContent = step.summary;
    btn.append(t, d);

    btn.addEventListener("click", () => {
      stopPlayback();
      state.activeStoryStep = idx;
      const targetIdx = bundle.lap_timeline.findIndex((f) => f.lap_number === step.lap);
      if (targetIdx >= 0) state.lapIndex = targetIdx;
      if (state.trackStage && step.camMode) {
        state.trackStage.setMode(step.camMode);
        syncCamButtons(step.camMode);
      }
      renderStoryPanel(bundle);
      renderLapFrame(bundle);
    });
    els.storySteps.appendChild(btn);
  });
}

function renderRejoinStrip(bundle) {
  const opts = bundle.regret_curve.options;
  if (state.selectedPitLap === null || !opts.some((o) => o.candidate_pit_lap === state.selectedPitLap)) {
    state.selectedPitLap = bundle.regret_curve.best_pit_lap ?? opts[0]?.candidate_pit_lap ?? null;
  }

  els.rejoinPills.replaceChildren();
  for (const opt of opts) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "rejoin-pill";
    const isSel = opt.candidate_pit_lap === state.selectedPitLap;
    btn.setAttribute("aria-pressed", isSel ? "true" : "false");
    const isAct = opt.action_label === "ACTUAL_PIT_LAP_SIMULATED";
    btn.textContent = `Box L${opt.candidate_pit_lap}${isAct ? " (Actual)" : ""}`;
    btn.addEventListener("click", () => {
      state.selectedPitLap = opt.candidate_pit_lap;
      if (state.trackStage) {
        state.trackStage.setRejoinPitLap(opt.candidate_pit_lap, opt.expected_traffic_delay_s);
      }
      renderRejoinStrip(bundle);
    });
    els.rejoinPills.appendChild(btn);
  }

  const chosen = opts.find((o) => o.candidate_pit_lap === state.selectedPitLap) || opts[0];
  if (chosen) {
    els.rejoinSummary.textContent =
      `Counterfactual Box L${chosen.candidate_pit_lap} (${chosen.next_compound ?? "-"}): ` +
      `Est. finish P${chosen.expected_finish_pos.toFixed(1)} (likely P${Math.round(chosen.p10_finish_pos)}-P${Math.round(chosen.p90_finish_pos)}), ` +
      `E[pts] ${chosen.expected_points.toFixed(1)}, traffic lost ~${chosen.expected_traffic_delay_s.toFixed(1)}s.`;
    if (state.trackStage) {
      state.trackStage.setRejoinPitLap(chosen.candidate_pit_lap, chosen.expected_traffic_delay_s);
    }
  }
}

function renderCausalStintHistory(bundle) {
  const endIdx = state.lapIndex;
  const currentFrame = bundle.lap_timeline[endIdx];
  if (!currentFrame) {
    els.stintRows.replaceChildren();
    return;
  }
  const topCars = currentFrame.cars.slice(0, 8);
  const targetInTop = topCars.some((c) => c.driver_number === bundle.target_driver_number);
  if (!targetInTop) {
    const tgt = currentFrame.cars.find((c) => c.driver_number === bundle.target_driver_number);
    if (tgt) topCars.push(tgt);
  }

  const maxLapSoFar = Math.max(1, currentFrame.lap_number);
  const stintsByDriver = new Map();
  for (const c of topCars) stintsByDriver.set(c.driver_number, []);

  for (let i = 0; i <= endIdx; i++) {
    const fr = bundle.lap_timeline[i];
    for (const c of fr.cars) {
      const list = stintsByDriver.get(c.driver_number);
      if (!list) continue;
      const last = list[list.length - 1];
      if (!last || last.compound !== c.compound || last.stops !== c.stops_completed) {
        list.push({ compound: c.compound, stops: c.stops_completed, laps: 1 });
      } else {
        last.laps += 1;
      }
    }
  }

  els.stintRows.replaceChildren();
  for (const car of topCars) {
    const row = document.createElement("div");
    row.className = "stint-row";
    const teamColor = getTeamColor(car.team_name);

    const lbl = document.createElement("span");
    lbl.className = "stint-driver mono";
    lbl.style.setProperty("--team-color", teamColor);
    lbl.textContent = car.driver_code;

    const bar = document.createElement("div");
    bar.className = "stint-track";
    const segs = stintsByDriver.get(car.driver_number) || [];
    for (const seg of segs) {
      const sEl = document.createElement("span");
      sEl.className = `stint-seg stint-${seg.compound} mono`;
      sEl.style.width = `${Math.max(4, (seg.laps / maxLapSoFar) * 100).toFixed(1)}%`;
      sEl.title = `${seg.compound} (${seg.laps} laps)`;
      if (seg.laps >= 3) {
        sEl.textContent = `${seg.compound.slice(0, 1)}${seg.laps}`;
      }
      bar.appendChild(sEl);
    }

    const pos = document.createElement("span");
    pos.className = "mono";
    pos.textContent = `P${car.live_position}`;
    row.append(lbl, bar, pos);
    els.stintRows.appendChild(row);
  }
}

function renderTimingHeader() {
  const isEng = state.viewMode === "engineer";
  const headers = [
    "Driver",
    "Pos",
    isEng ? "Pit-corr" : "Virtual",
    "Tyre / age",
    state.gapMode === "leader" ? "Gap" : "Int",
    "Pen",
    isEng ? "Deg slope" : "Tyre wear",
    isEng ? "H=+5 pred (±80%)" : "Pace in 5L",
    isEng ? "Pit prob" : "Box risk",
  ];
  els.timingHeadRow.replaceChildren();
  for (const h of headers) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = h;
    els.timingHeadRow.appendChild(th);
  }
}

function renderLapFrame(bundle) {
  const frame = bundle.lap_timeline[state.lapIndex];
  if (!frame) return;

  renderTimingHeader();

  els.lapReadout.textContent = String(frame.lap_number);
  els.lapSlider.value = String(frame.lap_number);
  els.lapSlider.setAttribute(
    "aria-valuetext",
    `Lap ${frame.lap_number} of ${bundle.total_laps}, track ${frame.track_status}`
  );
  syncSliderVars();

  els.fiaRail.dataset.status = frame.track_status;
  els.trackStageShell.dataset.status = frame.track_status;
  els.fiaFlagBadge.textContent = formatTrackBadge(frame.track_status);

  const scText =
    frame.sc_hazard_next5 !== null
      ? `Safety Car next 5L: ${(frame.sc_hazard_next5 * 100).toFixed(1)}%`
      : "Safety Car next 5L: n/a";
  const rainText = frame.rainfall > 0 ? "Wet conditions" : "Dry track";
  els.telemetryStrip.textContent = `Track ${frame.track_temp.toFixed(1)} C (${rainText})  |  ${scText}`;

  if (state.trackStage) {
    state.trackStage.updateRaceState({
      trackSlug: bundle.slug,
      frame,
      targetDriverNumber: bundle.target_driver_number,
    });
  }

  const carsToShow =
    state.viewMode === "engineer" || state.showAllCars
      ? frame.cars
      : frame.cars.filter(
          (c, i) => i < 10 || c.driver_number === bundle.target_driver_number
        );

  els.timingBody.replaceChildren();
  carsToShow.forEach((car, idx) => {
    const tr = document.createElement("tr");
    if (car.driver_number === bundle.target_driver_number) {
      tr.className = "row-target";
    }

    const teamColor = getTeamColor(car.team_name);
    const th = document.createElement("th");
    th.scope = "row";
    th.className = "driver-cell";
    th.style.setProperty("--team-color", teamColor);
    th.textContent = `${car.driver_code} #${car.driver_number}`;
    tr.appendChild(th);

    const makeTd = (label, text, cls = "") => {
      const td = document.createElement("td");
      td.dataset.label = label;
      if (cls) td.className = cls;
      td.textContent = text;
      return td;
    };

    tr.appendChild(makeTd("Pos", `P${car.live_position}`, "mono"));
    const pitDelta = car.live_position - car.pit_corrected_position;
    const pitSuffix = pitDelta === 0 ? "" : pitDelta > 0 ? ` (+${pitDelta})` : ` (${pitDelta})`;
    tr.appendChild(makeTd("Virtual", `P${car.pit_corrected_position}${pitSuffix}`, "mono"));

    const tyreTd = document.createElement("td");
    tyreTd.dataset.label = "Tyre / age";
    tyreTd.className = "mono";
    const badge = document.createElement("span");
    badge.className = `pirelli-badge pirelli-${car.compound}`;
    badge.textContent = car.compound.slice(0, 1);
    badge.setAttribute("aria-hidden", "true");
    tyreTd.appendChild(badge);
    tyreTd.append(`${car.tyre_age}L (${car.stops_completed}S)`);
    tr.appendChild(tyreTd);

    let gapTxt = "Leader";
    if (car.live_position > 1) {
      if (state.gapMode === "interval" && idx > 0 && car.gap_to_leader_s < 89.5 && carsToShow[idx - 1].gap_to_leader_s < 89.5) {
        const diff = Math.max(0, car.gap_to_leader_s - carsToShow[idx - 1].gap_to_leader_s);
        gapTxt = `+${diff.toFixed(1)}s`;
      } else {
        gapTxt =
          car.gap_to_leader_s >= 89.5
            ? `+${Math.max(1, Math.round(car.gap_to_leader_s / 90))}L`
            : `+${car.gap_to_leader_s.toFixed(1)}s`;
      }
    }
    tr.appendChild(makeTd("Gap", gapTxt, "mono"));

    const penTxt = car.has_unserved_drive_through
      ? "DT"
      : car.unserved_penalty_s > 0
        ? `+${car.unserved_penalty_s.toFixed(0)}s`
        : "-";
    tr.appendChild(makeTd("Penalty", penTxt, penTxt === "-" ? "mono" : "mono pen-flag"));

    const slopeTxt =
      car.deg_slope_mean !== null
        ? `${car.deg_slope_mean >= 0 ? "+" : ""}${car.deg_slope_mean.toFixed(3)} s/L`
        : "-";
    tr.appendChild(makeTd("Wear", slopeTxt, "mono"));

    const h5Txt =
      car.pred_lap_h5_s !== null && car.pred_lap_h5_hw80_s !== null
        ? `${car.pred_lap_h5_s.toFixed(2)}s ±${car.pred_lap_h5_hw80_s.toFixed(2)}`
        : "-";
    tr.appendChild(makeTd("Pace in 5L", h5Txt, "mono"));

    const pitTxt =
      car.pit_next_lap_prob !== null ? `${(car.pit_next_lap_prob * 100).toFixed(1)}%` : "-";
    const pitCls =
      car.pit_next_lap_prob !== null && car.pit_next_lap_prob >= 0.12
        ? "mono pit-high"
        : "mono";
    tr.appendChild(makeTd("Box risk", pitTxt, pitCls));

    els.timingBody.appendChild(tr);
  });

  renderCausalStintHistory(bundle);
}

function renderScoredChart(bundle) {
  const pts = bundle.scored_target_h5;
  const s = bundle.scored_h5_summary;

  els.scoredKpis.replaceChildren();
  const isEng = state.viewMode === "engineer";
  const kpis = [
    ["Clean laps verified", String(Math.round(s.n_laps ?? 0))],
    [isEng ? "M1-v2 MAE" : "Physics baseline avg error", `${(s.mae_m1_s ?? 0).toFixed(3)} s`],
    [isEng ? "Hybrid ML MAE" : "Hybrid ML avg error", `${(s.mae_hybrid_s ?? 0).toFixed(3)} s`],
    [
      isEng ? "Empirical 80% ACI coverage" : "Inside target 80% band",
      `${((s.aci_cov80 ?? 0) * 100).toFixed(1)}%`,
    ],
  ];
  for (const [k, v] of kpis) {
    const wrap = document.createElement("div");
    const dt = document.createElement("dt");
    dt.textContent = k;
    const dd = document.createElement("dd");
    dd.textContent = v;
    wrap.append(dt, dd);
    els.scoredKpis.appendChild(wrap);
  }

  const svg = els.scoredChart;
  svg.replaceChildren();
  els.scoredTooltip.hidden = true;
  if (!pts.length) {
    svg.appendChild(createSvgEl("text", { x: 24, y: 40, fill: "var(--ink)" }, "No clean H+5 points."));
    return;
  }

  const pad = { top: 24, right: 24, bottom: 40, left: 62 };
  const W = 820;
  const H = 280;
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const minLap = pts[0].target_lap;
  const maxLap = pts[pts.length - 1].target_lap;
  let yMin = Infinity;
  let yMax = -Infinity;
  for (const p of pts) {
    yMin = Math.min(yMin, p.actual_lap_s, p.aci_lo80_s, p.hybrid_pred_s);
    yMax = Math.max(yMax, p.actual_lap_s, p.aci_hi80_s, p.hybrid_pred_s);
  }
  const yPad = Math.max(0.8, (yMax - yMin) * 0.12);
  yMin -= yPad;
  yMax += yPad;

  const sx = (lap) => pad.left + ((lap - minLap) / Math.max(1, maxLap - minLap)) * plotW;
  const sy = (val) => pad.top + (1 - (val - yMin) / Math.max(1e-6, yMax - yMin)) * plotH;

  for (let i = 0; i <= 4; i++) {
    const v = yMin + ((yMax - yMin) * i) / 4;
    const y = sy(v);
    svg.appendChild(
      createSvgEl("line", {
        x1: pad.left,
        x2: W - pad.right,
        y1: y,
        y2: y,
        stroke: "var(--line)",
        "stroke-width": 1,
      })
    );
    svg.appendChild(
      createSvgEl(
        "text",
        {
          x: pad.left - 8,
          y: y + 4,
          "text-anchor": "end",
          fill: "var(--ink-muted)",
          "font-size": 11,
          "font-family": "var(--font-mono)",
        },
        `${v.toFixed(1)}s`
      )
    );
  }

  const segments = [];
  let curSeg = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    if (pts[i].target_lap - pts[i - 1].target_lap > 2) {
      segments.push(curSeg);
      curSeg = [pts[i]];
    } else {
      curSeg.push(pts[i]);
    }
  }
  segments.push(curSeg);

  for (const seg of segments) {
    if (seg.length >= 2) {
      const upper = seg.map((p) => `${sx(p.target_lap).toFixed(1)},${sy(p.aci_hi80_s).toFixed(1)}`);
      const lower = [...seg]
        .reverse()
        .map((p) => `${sx(p.target_lap).toFixed(1)},${sy(p.aci_lo80_s).toFixed(1)}`);
      svg.appendChild(
        createSvgEl("polygon", {
          points: [...upper, ...lower].join(" "),
          fill: "var(--ink)",
          "fill-opacity": 0.14,
        })
      );
      const linePts = seg
        .map((p) => `${sx(p.target_lap).toFixed(1)},${sy(p.hybrid_pred_s).toFixed(1)}`)
        .join(" ");
      svg.appendChild(
        createSvgEl("polyline", {
          points: linePts,
          fill: "none",
          stroke: "var(--ink)",
          "stroke-width": 2,
        })
      );
    }
  }

  for (const p of pts) {
    const c = createSvgEl("circle", {
      cx: sx(p.target_lap).toFixed(1),
      cy: sy(p.actual_lap_s).toFixed(1),
      r: 3.8,
      fill: p.inside_80 ? "var(--ink)" : "var(--alert-red)",
      style: "cursor: crosshair",
    });
    c.addEventListener("pointerenter", (ev) => {
      positionTooltip(
        els.scoredTooltip,
        svg,
        ev.clientX,
        ev.clientY,
        `L${p.target_lap} (issued L${p.issue_lap})  |  Act ${p.actual_lap_s.toFixed(2)}s vs Pred ${p.hybrid_pred_s.toFixed(2)}s  |  80% [${p.aci_lo80_s.toFixed(1)}..${p.aci_hi80_s.toFixed(1)}]`
      );
    });
    c.addEventListener("pointerleave", () => {
      els.scoredTooltip.hidden = true;
    });
    svg.appendChild(c);
  }

  if (bundle.decision_lap >= minLap && bundle.decision_lap <= maxLap) {
    const dx = sx(bundle.decision_lap);
    svg.appendChild(
      createSvgEl("line", {
        x1: dx,
        x2: dx,
        y1: pad.top,
        y2: H - pad.bottom,
        stroke: "var(--f1-red)",
        "stroke-dasharray": "4 3",
        "stroke-width": 1.4,
      })
    );
    svg.appendChild(
      createSvgEl(
        "text",
        {
          x: dx + 4,
          y: pad.top + 12,
          fill: "var(--f1-red)",
          "font-size": 11,
          "font-family": "var(--font-mono)",
        },
        `Decision L${bundle.decision_lap}`
      )
    );
  }

  svg.appendChild(
    createSvgEl(
      "text",
      {
        x: pad.left + plotW / 2,
        y: H - 8,
        "text-anchor": "middle",
        fill: "var(--ink-muted)",
        "font-size": 11,
        "font-family": "var(--font-mono)",
      },
      `Target lap (L${minLap} to L${maxLap})`
    )
  );
  els.scoredCaption.textContent =
    `${bundle.target_driver_code} scored strictly ex-ante on ${bundle.title}. ` +
    `Solid line shows forecast issued 5 laps earlier; hover any dot for exact comparison.`;
}

function renderRegretSection(bundle) {
  const curve = bundle.regret_curve;
  const opts = curve.options;

  const sensItem = curve.sensitivity.find((s) => s.perturbation === state.selectedSensKey);
  const highlightedLap = sensItem ? sensItem.best_pit_lap : curve.best_pit_lap;

  const svg = els.regretChart;
  svg.replaceChildren();
  els.regretTooltip.hidden = true;
  const pad = { top: 28, right: 20, bottom: 40, left: 48 };
  const W = 560;
  const H = 270;
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const maxPts = Math.max(10, ...opts.map((o) => o.expected_points)) * 1.15;
  const barStep = plotW / Math.max(1, opts.length);
  const barW = Math.min(44, barStep * 0.56);

  for (let i = 0; i <= 4; i++) {
    const v = (maxPts * i) / 4;
    const y = pad.top + (1 - v / maxPts) * plotH;
    svg.appendChild(
      createSvgEl("line", {
        x1: pad.left,
        x2: W - pad.right,
        y1: y,
        y2: y,
        stroke: "var(--line)",
        "stroke-width": 1,
      })
    );
    svg.appendChild(
      createSvgEl(
        "text",
        {
          x: pad.left - 8,
          y: y + 4,
          "text-anchor": "end",
          fill: "var(--ink-muted)",
          "font-size": 11,
          "font-family": "var(--font-mono)",
        },
        v.toFixed(0)
      )
    );
  }

  opts.forEach((opt, i) => {
    const cx = pad.left + barStep * (i + 0.5);
    const barH = (opt.expected_points / maxPts) * plotH;
    const y = pad.top + plotH - barH;
    const isActual = opt.action_label === "ACTUAL_PIT_LAP_SIMULATED";
    const isBest = opt.candidate_pit_lap === highlightedLap;

    const bar = createSvgEl("rect", {
      x: (cx - barW / 2).toFixed(1),
      y: y.toFixed(1),
      width: barW.toFixed(1),
      height: barH.toFixed(1),
      fill: isBest ? "var(--sim-accent)" : "var(--ink)",
      "fill-opacity": isBest ? 0.85 : isActual ? 0.45 : 0.2,
      stroke: isActual ? "var(--ink)" : "var(--sim-accent)",
      "stroke-width": isActual || isBest ? 1.5 : 1,
      "stroke-dasharray": isActual ? "none" : "4 2",
      style: "cursor: pointer",
    });
    bar.addEventListener("pointerenter", (ev) => {
      positionTooltip(
        els.regretTooltip,
        svg,
        ev.clientX,
        ev.clientY,
        `Box L${opt.candidate_pit_lap}: E[pos]=${opt.expected_finish_pos.toFixed(2)}  |  E[pts]=${opt.expected_points.toFixed(2)}  |  Delay=${opt.expected_traffic_delay_s.toFixed(1)}s`
      );
    });
    bar.addEventListener("pointerleave", () => {
      els.regretTooltip.hidden = true;
    });
    bar.addEventListener("click", () => {
      state.selectedPitLap = opt.candidate_pit_lap;
      renderRejoinStrip(bundle);
    });
    svg.appendChild(bar);

    svg.appendChild(
      createSvgEl(
        "text",
        {
          x: cx.toFixed(1),
          y: (y - 6).toFixed(1),
          "text-anchor": "middle",
          fill: "var(--ink)",
          "font-size": 11,
          "font-family": "var(--font-mono)",
        },
        opt.expected_points.toFixed(1)
      )
    );
    svg.appendChild(
      createSvgEl(
        "text",
        {
          x: cx.toFixed(1),
          y: H - 18,
          "text-anchor": "middle",
          fill: isActual ? "var(--ink)" : "var(--ink-muted)",
          "font-size": 11,
          "font-weight": isActual ? 700 : 400,
          "font-family": "var(--font-mono)",
        },
        `L${opt.candidate_pit_lap}${isActual ? "*" : ""}`
      )
    );
  });

  svg.appendChild(
    createSvgEl(
      "text",
      {
        x: pad.left + plotW / 2,
        y: H - 3,
        "text-anchor": "middle",
        fill: "var(--ink-muted)",
        "font-size": 10.5,
        "font-family": "var(--font-mono)",
      },
      "Candidate pit lap (* = actual stop)"
    )
  );
  els.regretCaption.textContent =
    `Simulated expected FIA points from L${curve.decision_lap} to L${curve.horizon_end_lap} (${curve.n_rollouts} rollouts). ` +
    `Click any bar to move the pit-rejoin ghost on the 3D circuit.`;

  els.regretBody.replaceChildren();
  opts.forEach((opt, i) => {
    const tr = document.createElement("tr");
    if (opt.candidate_pit_lap === highlightedLap) tr.className = "row-best";

    const th = document.createElement("th");
    th.scope = "row";
    th.className = "mono";
    th.textContent = `L${opt.candidate_pit_lap} (${opt.next_compound ?? "-"})`;
    tr.appendChild(th);

    const tagTxt =
      opt.action_label === "ACTUAL_PIT_LAP_SIMULATED" ? "Actual lap (sim)" : "Counterfactual";
    const rowVals = [
      tagTxt,
      opt.expected_finish_pos.toFixed(2),
      `P${Math.round(opt.p10_finish_pos)} / P${Math.round(opt.p50_finish_pos)} / P${Math.round(opt.p90_finish_pos)}`,
      opt.expected_points.toFixed(2),
      curve.regret_points_by_option[i].toFixed(2),
      `${(curve.prob_better_pos_than_actual_by_option[i] * 100).toFixed(1)}%`,
      `${opt.expected_traffic_delay_s.toFixed(2)}s`,
    ];
    rowVals.forEach((txt, idx) => {
      const td = document.createElement("td");
      td.textContent = txt;
      if (idx > 0) td.className = "mono";
      tr.appendChild(td);
    });
    els.regretBody.appendChild(tr);
  });

  // Joint 1-stop vs 2-stop table if present
  const joint = bundle.joint_strategy_options || [];
  if (joint.length > 0) {
    els.jointPanel.hidden = false;
    els.jointBody.replaceChildren();
    joint.forEach((j, idx) => {
      const tr = document.createElement("tr");
      if (idx === 0) tr.className = "row-best";
      const th = document.createElement("th");
      th.scope = "row";
      th.textContent = j.plan_label;
      tr.appendChild(th);
      const cols = [
        `L${j.stop1_lap} (${j.stop1_compound})`,
        j.stop2_lap ? `L${j.stop2_lap} (${j.stop2_compound})` : "Stay out",
        j.expected_finish_pos.toFixed(2),
        j.expected_points.toFixed(2),
        `${(j.prob_podium * 100).toFixed(0)}%`,
        `${j.expected_traffic_delay_s.toFixed(2)}s`,
      ];
      cols.forEach((v) => {
        const td = document.createElement("td");
        td.className = "mono";
        td.textContent = v;
        tr.appendChild(td);
      });
      els.jointBody.appendChild(tr);
    });
  } else {
    els.jointPanel.hidden = true;
  }

  els.sensList.replaceChildren();
  const sensOptions = [
    {
      perturbation: "baseline",
      best_pit_lap: curve.best_pit_lap,
      best_expected_points: curve.best_expected_points,
      delta_best_points_vs_baseline: 0.0,
      optimal_lap_shift: 0,
    },
    ...curve.sensitivity,
  ];
  for (const s of sensOptions) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.role = "radio";
    btn.className = "sens-btn";
    btn.setAttribute("aria-checked", s.perturbation === state.selectedSensKey ? "true" : "false");

    const nameSpan = document.createElement("span");
    nameSpan.textContent = formatPerturbationLabel(s.perturbation);
    const valSpan = document.createElement("span");
    valSpan.className = "mono";
    const shiftStr = s.optimal_lap_shift >= 0 ? `+${s.optimal_lap_shift}` : `${s.optimal_lap_shift}`;
    valSpan.textContent = `L${s.best_pit_lap} (${shiftStr}L)`;

    btn.append(nameSpan, valSpan);
    btn.addEventListener("click", () => {
      state.selectedSensKey = s.perturbation;
      renderRegretSection(bundle);
    });
    els.sensList.appendChild(btn);
  }

  const activeSens = sensOptions.find((s) => s.perturbation === state.selectedSensKey) || sensOptions[0];
  const dPts = activeSens.delta_best_points_vs_baseline;
  const dStr = dPts >= 0 ? `+${dPts.toFixed(2)}` : dPts.toFixed(2);
  els.sensDetail.textContent =
    `Best simulated pit lap: L${activeSens.best_pit_lap}  |  E[points]: ${activeSens.best_expected_points.toFixed(2)}  |  ` +
    `Delta vs baseline: ${dStr} pts  |  Optimal lap shift: ${activeSens.optimal_lap_shift} laps`;
}

function syncCamButtons(mode) {
  els.cam3d.setAttribute("aria-pressed", mode === "3d" ? "true" : "false");
  els.camChase.setAttribute("aria-pressed", mode === "chase" ? "true" : "false");
  els.camTop.setAttribute("aria-pressed", mode === "top" ? "true" : "false");
}

function renderCaseBundle(bundle) {
  clearError();
  stopPlayback();
  state.selectedSensKey = "baseline";
  state.selectedPitLap = bundle.regret_curve.best_pit_lap;
  state.activeStoryStep = 0;

  const heroColor = getTeamColor(bundle.target_team_name);
  els.caseHero.style.setProperty("--hero-team-color", heroColor);
  for (const tab of els.tablist.querySelectorAll('[role="tab"]')) {
    if (tab.dataset.slug === bundle.slug) {
      tab.style.setProperty("--tab-color", heroColor);
    }
  }

  els.caseTitle.textContent = bundle.title;
  els.caseSubtitle.textContent = bundle.subtitle;

  els.caseMeta.replaceChildren();
  const metaItems = [
    ["Target driver", `${bundle.target_driver_code} (#${bundle.target_driver_number})`],
    ["Constructor", bundle.target_team_name],
    ["Decision / Actual pit", `L${bundle.decision_lap} / L${bundle.actual_pit_lap}`],
    ["Observed finish", `P${bundle.actual_finish_position}`],
  ];
  for (const [k, v] of metaItems) {
    const wrap = document.createElement("div");
    const dt = document.createElement("dt");
    dt.textContent = k;
    const dd = document.createElement("dd");
    dd.textContent = v;
    wrap.append(dt, dd);
    els.caseMeta.appendChild(wrap);
  }

  const firstLap = bundle.lap_timeline[0]?.lap_number ?? 1;
  const lastLap = bundle.lap_timeline[bundle.lap_timeline.length - 1]?.lap_number ?? bundle.total_laps;
  els.lapSlider.min = String(firstLap);
  els.lapSlider.max = String(lastLap);
  els.lapTotal.textContent = String(bundle.total_laps);

  const decIdx = bundle.lap_timeline.findIndex((f) => f.lap_number === bundle.decision_lap);
  state.lapIndex = decIdx >= 0 ? decIdx : 0;

  els.eventMarkers.replaceChildren();
  for (const ev of bundle.key_events.slice(0, 12)) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "event-chip";
    chip.dataset.kind = ev.kind;
    chip.textContent = `L${ev.lap_number} ${ev.label}`;
    chip.addEventListener("click", () => {
      stopPlayback();
      const idx = bundle.lap_timeline.findIndex((f) => f.lap_number === ev.lap_number);
      if (idx >= 0) {
        state.lapIndex = idx;
        renderLapFrame(bundle);
      }
    });
    els.eventMarkers.appendChild(chip);
  }

  renderStoryPanel(bundle);
  renderRejoinStrip(bundle);
  renderLapFrame(bundle);
  renderScoredChart(bundle);
  renderRegretSection(bundle);
}

async function selectCase(slug) {
  if (!state.manifest) return;
  const entry = state.manifest.case_studies.find((c) => c.slug === slug);
  if (!entry) return;

  state.activeSlug = slug;
  for (const tab of els.tablist.querySelectorAll('[role="tab"]')) {
    const selected = tab.dataset.slug === slug;
    tab.setAttribute("aria-selected", selected ? "true" : "false");
    if (selected) {
      tab.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }

  let bundle = state.cases.get(slug);
  if (!bundle) {
    const resp = await fetch(`${BUNDLE_BASE}/${entry.filename}`);
    if (!resp.ok) {
      showError(
        `Failed to load ${entry.filename} (HTTP ${resp.status}). Run python -m f1strat.eval export --all-cached --bundle-dir web/bundles.`
      );
      return;
    }
    bundle = await resp.json();
    state.cases.set(slug, bundle);
  }
  renderCaseBundle(bundle);
}

async function wireControls() {
  els.navReplay.addEventListener("click", () => {
    state.primaryTab = "replay";
    els.navReplay.setAttribute("aria-pressed", "true");
    els.navLearn.setAttribute("aria-pressed", "false");
    els.replaySection.hidden = false;
    els.learnSection.hidden = true;
    if (state.trackStage) state.trackStage.resize();
  });

  els.navLearn.addEventListener("click", () => {
    stopPlayback();
    state.primaryTab = "learn";
    els.navReplay.setAttribute("aria-pressed", "false");
    els.navLearn.setAttribute("aria-pressed", "true");
    els.replaySection.hidden = true;
    els.learnSection.hidden = false;
  });

  const applyViewMode = (mode) => {
    state.viewMode = mode;
    els.viewBroadcast.setAttribute("aria-pressed", mode === "broadcast" ? "true" : "false");
    els.viewEngineer.setAttribute("aria-pressed", mode === "engineer" ? "true" : "false");
    els.btnShowAllCars.hidden = mode === "engineer";
    if (els.rawBenchmarkDetails) {
      els.rawBenchmarkDetails.open = mode === "engineer";
    }
    const bundle = state.cases.get(state.activeSlug);
    if (bundle) {
      renderLapFrame(bundle);
      renderScoredChart(bundle);
    }
  };
  els.viewBroadcast.addEventListener("click", () => applyViewMode("broadcast"));
  els.viewEngineer.addEventListener("click", () => applyViewMode("engineer"));

  els.btnGapMode.addEventListener("click", () => {
    state.gapMode = state.gapMode === "leader" ? "interval" : "leader";
    els.btnGapMode.textContent = state.gapMode === "leader" ? "Gap to leader" : "Interval ahead";
    const bundle = state.cases.get(state.activeSlug);
    if (bundle) renderLapFrame(bundle);
  });

  els.btnShowAllCars.addEventListener("click", () => {
    state.showAllCars = !state.showAllCars;
    els.btnShowAllCars.setAttribute("aria-pressed", state.showAllCars ? "true" : "false");
    els.btnShowAllCars.textContent = state.showAllCars ? "Top 10 focus" : "Show all 20 cars";
    const bundle = state.cases.get(state.activeSlug);
    if (bundle) renderLapFrame(bundle);
  });

  els.lapSlider.addEventListener("input", () => {
    stopPlayback();
    const bundle = state.cases.get(state.activeSlug);
    if (!bundle) return;
    const targetLap = Number(els.lapSlider.value);
    const idx = bundle.lap_timeline.findIndex((f) => f.lap_number === targetLap);
    if (idx >= 0) {
      state.lapIndex = idx;
      renderLapFrame(bundle);
    }
  });

  els.btnDecisionLap.addEventListener("click", () => {
    stopPlayback();
    const bundle = state.cases.get(state.activeSlug);
    if (!bundle) return;
    const decIdx = bundle.lap_timeline.findIndex((f) => f.lap_number === bundle.decision_lap);
    if (decIdx >= 0) {
      state.lapIndex = decIdx;
      renderLapFrame(bundle);
    }
  });

  els.btnPlay.addEventListener("click", () => {
    const bundle = state.cases.get(state.activeSlug);
    if (!bundle) return;
    if (state.playing) {
      stopPlayback();
      return;
    }
    state.playing = true;
    els.btnPlay.setAttribute("aria-pressed", "true");
    els.btnPlay.textContent = "Pause";
    state.playTimer = setInterval(() => {
      if (state.lapIndex >= bundle.lap_timeline.length - 1) {
        stopPlayback();
        return;
      }
      state.lapIndex += 1;
      renderLapFrame(bundle);
    }, 320);
  });

  const { stage, backend } = await createBestTrackStage(els.trackCanvas, els.trackHudCanvas, {
    onViewChange: syncCamButtons,
  });
  state.trackStage = stage;
  els.rendererBadge.textContent = backend === "webgl-three" ? "WebGL 3D" : "Canvas 3D";

  els.cam3d.addEventListener("click", () => {
    stage.setMode("3d");
    syncCamButtons("3d");
  });
  els.camChase.addEventListener("click", () => {
    stage.setMode("chase");
    syncCamButtons("chase");
  });
  els.camTop.addEventListener("click", () => {
    stage.setMode("top");
    syncCamButtons("top");
  });
  els.camOrbit.addEventListener("click", () => {
    const next = els.camOrbit.getAttribute("aria-pressed") !== "true";
    els.camOrbit.setAttribute("aria-pressed", next ? "true" : "false");
    stage.setAutoOrbit(next);
  });
  els.camZoomIn.addEventListener("click", () => stage.setZoomDelta(0.14));
  els.camZoomOut.addEventListener("click", () => stage.setZoomDelta(-0.14));
}

async function detectLiveServer() {
  if (!document.querySelector('meta[name="f1strat-live-server"][content="true"]')) {
    return;
  }
  try {
    const resp = await fetch("/api/health");
    if (!resp.ok) return;
    const data = await resp.json();
    if (data && data.status === "ok") {
      els.liveBadge.hidden = false;
      els.liveBadge.textContent = `LIVE REPLAY SERVER (${data.cached_races} RACES)`;
    }
  } catch {
    // Static bundle hosting mode: keep live server badge hidden cleanly.
  }
}

async function init() {
  setupThemeToggle();
  renderGlossaryPopovers();
  renderLearnChapters();
  await wireControls();
  detectLiveServer();

  try {
    const resp = await fetch(`${BUNDLE_BASE}/benchmark_manifest.json`);
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}`);
    }
    const manifest = await resp.json();
    state.manifest = manifest;
    renderBenchmarkSection(manifest);
    renderTabs(manifest);
    if (manifest.case_studies.length > 0) {
      await selectCase(manifest.case_studies[0].slug);
    }
  } catch (err) {
    showError(
      `Could not load derived bundles from ${BUNDLE_BASE}/benchmark_manifest.json (${err.message}). ` +
        `Generate them with: PYTHONPATH=src uv run python -m f1strat.eval export --all-cached --bundle-dir web/bundles`
    );
  }
}

init();
