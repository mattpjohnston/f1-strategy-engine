/* Interactive 3D perspective F1 circuit stage rendered cleanly on HTML5 HiDPI Canvas. */

import { getTeamColor, getTrackProfile, sampleSplineAtPhase } from "./tracks.js";

const DEFAULT_CAMERA = { yaw: -0.58, pitch: 0.88, zoom: 1.0 };
const CHASE_CAMERA = { yaw: 0.25, pitch: 0.62, zoom: 1.38 };
const TOPDOWN_CAMERA = { yaw: 0.0, pitch: 1.54, zoom: 1.04 };

export class F1TrackStage {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.hudCanvas = opts.hudCanvas || null;
    this.ctx = canvas.getContext("2d");
    this.onViewChange = opts.onViewChange || null;
    this.trackSlug = "2025_sakhir";
    this.frame = null;
    this.targetDriverNumber = 81;
    this.pitRejoinPenaltyS = 22.0;
    this.selectedPitLap = null;

    this.mode = "3d";
    this.autoOrbit = false;
    this.cam = { ...DEFAULT_CAMERA };
    this.targetCam = { ...DEFAULT_CAMERA };
    this.leaderPhase = 0.06;
    this.lapAnchor = null;
    this.dragging = false;
    this.lastPointer = null;
    this.rafId = null;
    this.lastTime = 0;

    this.reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    this._bindEvents();
    this.resize();
    this._startLoop();
  }

  _bindEvents() {
    this.canvas.addEventListener("pointerdown", (ev) => {
      this.dragging = true;
      this.lastPointer = { x: ev.clientX, y: ev.clientY };
      this.canvas.setPointerCapture(ev.pointerId);
    });
    this.canvas.addEventListener("pointermove", (ev) => {
      if (!this.dragging || !this.lastPointer) return;
      const dx = ev.clientX - this.lastPointer.x;
      const dy = ev.clientY - this.lastPointer.y;
      this.lastPointer = { x: ev.clientX, y: ev.clientY };
      this.targetCam.yaw += dx * 0.008;
      this.targetCam.pitch = Math.max(0.45, Math.min(1.55, this.targetCam.pitch + dy * 0.007));
      this.cam.yaw = this.targetCam.yaw;
      this.cam.pitch = this.targetCam.pitch;
      this.mode = this.targetCam.pitch > 1.42 ? "top" : "3d";
      if (this.onViewChange) this.onViewChange(this.mode);
      if (this.reducedMotion.matches) this.draw();
    });
    const endDrag = () => {
      this.dragging = false;
      this.lastPointer = null;
    };
    this.canvas.addEventListener("pointerup", endDrag);
    this.canvas.addEventListener("pointercancel", endDrag);
    this.canvas.addEventListener("dblclick", () => this.setMode("3d"));

    const ro = new ResizeObserver(() => this.resize());
    ro.observe(this.canvas);
    this._ro = ro;
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = rect.width;
    this.height = rect.height;
    this.canvas.width = Math.round(rect.width * dpr);
    this.canvas.height = Math.round(rect.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.draw();
  }

  setMode(mode) {
    this.mode = mode === "top" ? "top" : mode === "chase" ? "chase" : "3d";
    const preset =
      this.mode === "top" ? TOPDOWN_CAMERA : this.mode === "chase" ? CHASE_CAMERA : DEFAULT_CAMERA;
    this.targetCam = { ...preset };
    if (this.reducedMotion.matches) {
      this.cam = { ...preset };
    }
    this.draw();
  }

  setRejoinPitLap(pitLap, estDelayS = 0) {
    this.selectedPitLap = pitLap;
    const base = getTrackProfile(this.trackSlug).pitLossS || 22.0;
    this.pitRejoinPenaltyS = base + Math.min(8.0, Math.max(0.0, (estDelayS || 0) * 0.25));
    this.draw();
  }

  setAutoOrbit(enabled) {
    this.autoOrbit = Boolean(enabled);
  }

  setZoomDelta(delta) {
    this.targetCam.zoom = Math.max(0.75, Math.min(1.55, this.targetCam.zoom + delta));
    if (this.reducedMotion.matches) {
      this.cam.zoom = this.targetCam.zoom;
    }
    this.draw();
  }

  updateRaceState({ trackSlug, frame, targetDriverNumber, pitRejoinPenaltyS }) {
    const trackChanged = this.trackSlug !== trackSlug;
    this.trackSlug = trackSlug;
    this.frame = frame;
    this.targetDriverNumber = targetDriverNumber;
    const prof = getTrackProfile(trackSlug);
    this.pitRejoinPenaltyS = pitRejoinPenaltyS || prof.pitLossS || 22.0;

    if (trackChanged) {
      this.leaderPhase = 0.06;
      this.lapAnchor = frame ? frame.lap_number : null;
    } else if (frame && this.lapAnchor !== frame.lap_number) {
      // Advance circuit crossing rhythm visibly when scrubbing between laps.
      const diff = frame.lap_number - (this.lapAnchor ?? frame.lap_number);
      this.lapAnchor = frame.lap_number;
      if (this.reducedMotion.matches) {
        this.leaderPhase = (this.leaderPhase + diff * 0.07) % 1;
      }
    }
    this.draw();
  }

  _startLoop() {
    const tick = (now) => {
      if (!this.lastTime) this.lastTime = now;
      const dt = Math.min(0.05, (now - this.lastTime) / 1000);
      this.lastTime = now;

      if (!this.reducedMotion.matches) {
        // Gentle smooth camera interpolation
        this.cam.yaw += (this.targetCam.yaw - this.cam.yaw) * 0.14;
        this.cam.pitch += (this.targetCam.pitch - this.cam.pitch) * 0.14;
        this.cam.zoom += (this.targetCam.zoom - this.cam.zoom) * 0.14;
        if (this.autoOrbit && !this.dragging) {
          this.targetCam.yaw += dt * 0.16;
          this.cam.yaw = this.targetCam.yaw;
        }
        // Speed slows smoothly under VSC/SC/RED matching broadcast pace cars.
        const status = this.frame?.track_status || "GREEN";
        const speedMult =
          status === "RED" ? 0.0 : status === "SC" ? 0.36 : status === "VSC" ? 0.58 : 1.0;
        this.leaderPhase = (this.leaderPhase + dt * 0.055 * speedMult) % 1;
      }
      this.draw(now);
      this.rafId = requestAnimationFrame(tick);
    };
    if (!this.reducedMotion.matches) {
      this.rafId = requestAnimationFrame(tick);
    } else {
      this.draw(0);
    }
  }

  _project(pt) {
    const { yaw, pitch, zoom } = this.cam;
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);

    const x1 = pt.x * cy - pt.y * sy;
    const y1 = pt.x * sy + pt.y * cy;
    const z1 = pt.z;

    const y2 = y1 * sp + z1 * cp;
    const z2 = -y1 * cp + z1 * sp;

    const fov = 3.2;
    const persp = fov / Math.max(1.2, fov + z2 * 0.45);
    const baseScale = Math.min(this.width, this.height * 1.35) * 0.38 * zoom;
    return {
      sx: this.width * 0.5 + x1 * baseScale * persp,
      sy: this.height * 0.53 - y2 * baseScale * persp,
      depth: z2,
      scale: persp,
    };
  }

  _themeTokens() {
    const cs = getComputedStyle(document.documentElement);
    const isLight = cs.colorScheme.trim() === "light";
    return {
      isLight,
      bg: isLight ? "#f4f6f9" : "#0b0e14",
      grid: isLight ? "rgba(25, 35, 52, 0.07)" : "rgba(148, 163, 184, 0.08)",
      shadow: isLight ? "rgba(15, 23, 42, 0.11)" : "rgba(0, 0, 0, 0.58)",
      asphalt: isLight ? "#323b4a" : "#1f2633",
      kerb: isLight ? "#64748b" : "#3a4559",
      pit: isLight ? "#64748b" : "#64748b",
      ink: isLight ? "#151922" : "#f3f5f8",
      muted: isLight ? "#526075" : "#9aa5b5",
      pillBg: isLight ? "rgba(255,255,255,0.92)" : "rgba(13,16,21,0.88)",
      simAccent: isLight ? "#1d4ed8" : "#60a5fa",
    };
  }

  draw(nowMs = 0) {
    const ctx = this.ctx;
    if (!ctx || !this.width || !this.height) return;
    const tk = this._themeTokens();
    const track = getTrackProfile(this.trackSlug);
    const pts = track.spline.points;
    const status = this.frame?.track_status || "GREEN";

    ctx.clearRect(0, 0, this.width, this.height);

    // Subtle radial cockpit spotlight
    const grad = ctx.createRadialGradient(
      this.width * 0.5,
      this.height * 0.5,
      20,
      this.width * 0.5,
      this.height * 0.5,
      this.width * 0.65
    );
    grad.addColorStop(0, tk.isLight ? "rgba(255,255,255,0.8)" : "rgba(26,34,48,0.45)");
    grad.addColorStop(1, tk.bg);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.width, this.height);

    // Ground telemetry datum grid (z = -0.10)
    ctx.strokeStyle = tk.grid;
    ctx.lineWidth = 1;
    const gSpan = 1.2;
    const gStep = 0.24;
    for (let v = -gSpan; v <= gSpan + 0.001; v += gStep) {
      const a = this._project({ x: v, y: -gSpan, z: -0.08 });
      const b = this._project({ x: v, y: gSpan, z: -0.08 });
      ctx.beginPath();
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(b.sx, b.sy);
      ctx.stroke();

      const c = this._project({ x: -gSpan, y: v, z: -0.08 });
      const d = this._project({ x: gSpan, y: v, z: -0.08 });
      ctx.beginPath();
      ctx.moveTo(c.sx, c.sy);
      ctx.lineTo(d.sx, d.sy);
      ctx.stroke();
    }

    const projTrack = pts.map((p) => this._project(p));
    const projShadow = pts.map((p) => this._project({ x: p.x, y: p.y, z: -0.08 }));

    // 1. Track elevation shadow + vertical datum ticks for hills (e.g. La Monumental, Maggotts)
    ctx.strokeStyle = tk.grid;
    ctx.lineWidth = 1;
    for (let i = 0; i < pts.length; i += 12) {
      if (Math.abs(pts[i].z) < 0.04) continue;
      ctx.beginPath();
      ctx.moveTo(projShadow[i].sx, projShadow[i].sy);
      ctx.lineTo(projTrack[i].sx, projTrack[i].sy);
      ctx.stroke();
    }
    ctx.beginPath();
    projShadow.forEach((p, i) => (i === 0 ? ctx.moveTo(p.sx, p.sy) : ctx.lineTo(p.sx, p.sy)));
    ctx.closePath();
    ctx.lineWidth = 12;
    ctx.lineJoin = "round";
    ctx.strokeStyle = tk.shadow;
    ctx.stroke();

    // 2. Pit-lane dashed bypass spline
    const projPit = track.pitSpline.map((p) => this._project(p));
    ctx.save();
    ctx.beginPath();
    projPit.forEach((p, i) => (i === 0 ? ctx.moveTo(p.sx, p.sy) : ctx.lineTo(p.sx, p.sy)));
    ctx.strokeStyle = tk.pit;
    ctx.lineWidth = 4;
    ctx.setLineDash([6, 5]);
    ctx.stroke();
    ctx.restore();

    // 3. Outer kerb casing + asphalt ribbon
    ctx.beginPath();
    projTrack.forEach((p, i) => (i === 0 ? ctx.moveTo(p.sx, p.sy) : ctx.lineTo(p.sx, p.sy)));
    ctx.closePath();
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.strokeStyle = tk.kerb;
    ctx.lineWidth = 16;
    ctx.stroke();
    ctx.strokeStyle = tk.asphalt;
    ctx.lineWidth = 11.5;
    ctx.stroke();

    // 4. Sector telemetry centerline (S1 crimson, S2 cyan, S3 amber; pulses under SC/VSC/RED)
    const [s1End, s2End] = track.sectors;
    const pulse = 0.55 + 0.45 * Math.sin(nowMs * 0.006);
    const sColors =
      status === "RED"
        ? ["#ef4444", "#ef4444", "#ef4444"]
        : status === "SC" || status === "VSC"
          ? [
              `rgba(245, 158, 11, ${pulse.toFixed(2)})`,
              `rgba(245, 158, 11, ${pulse.toFixed(2)})`,
              `rgba(245, 158, 11, ${pulse.toFixed(2)})`,
            ]
          : ["#e10600", "#38bdf8", "#f59e0b"];

    const drawSectorSpan = (f0, f1, color) => {
      const iStart = Math.floor(f0 * pts.length);
      const iEnd = Math.min(pts.length, Math.ceil(f1 * pts.length));
      ctx.beginPath();
      for (let i = iStart; i <= iEnd; i++) {
        const p = projTrack[i % pts.length];
        if (i === iStart) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.4;
      ctx.stroke();
    };
    drawSectorSpan(0.0, s1End, sColors[0]);
    drawSectorSpan(s1End, s2End, sColors[1]);
    drawSectorSpan(s2End, 1.0, sColors[2]);

    // 5. Start/Finish line perpendicular tick
    const sf = projTrack[0];
    const tg = track.spline.tangents[0];
    const sfB = this._project({
      x: pts[0].x - tg.y * 0.06,
      y: pts[0].y + tg.x * 0.06,
      z: pts[0].z,
    });
    const sfA = this._project({
      x: pts[0].x + tg.y * 0.06,
      y: pts[0].y - tg.x * 0.06,
      z: pts[0].z,
    });
    ctx.beginPath();
    ctx.moveTo(sfA.sx, sfA.sy);
    ctx.lineTo(sfB.sx, sfB.sy);
    ctx.strokeStyle = tk.ink;
    ctx.lineWidth = 3.5;
    ctx.stroke();

    // 6. Corner callouts (offset radially away from track centerline)
    ctx.font = '500 10.5px "IBM Plex Mono", ui-monospace, monospace';
    ctx.textAlign = "center";
    ctx.fillStyle = tk.muted;
    for (const c of track.callouts) {
      const idx = Math.floor(c.idxFrac * pts.length) % pts.length;
      const pt = pts[idx];
      const mag = Math.max(0.1, Math.hypot(pt.x, pt.y));
      const p = this._project({
        x: pt.x + (pt.x / mag) * 0.12,
        y: pt.y + (pt.y / mag) * 0.12,
        z: pt.z + 0.02,
      });
      ctx.fillText(c.label, p.sx, p.sy);
    }

    if (!this.frame || !this.frame.cars || !this.frame.cars.length) return;

    // 7. Draw Counterfactual Target Pit-Rejoin Ghost marker (~22s back on circuit)
    const targetCar = this.frame.cars.find((c) => c.driver_number === this.targetDriverNumber);
    if (targetCar) {
      const rejoinPhase =
        this.leaderPhase - (targetCar.gap_to_leader_s + this.pitRejoinPenaltyS) / track.refLapS;
      const gp = this._project(sampleSplineAtPhase(track, rejoinPhase));
      const gRadius = 9 + 2 * Math.sin(nowMs * 0.005);
      ctx.save();
      ctx.beginPath();
      ctx.arc(gp.sx, gp.sy, gRadius, 0, Math.PI * 2);
      ctx.strokeStyle = tk.simAccent;
      ctx.lineWidth = 1.8;
      ctx.setLineDash([4, 3]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = tk.simAccent;
      ctx.font = '600 10px "IBM Plex Mono", ui-monospace, monospace';
      ctx.textAlign = "left";
      ctx.fillText(`PIT REJOIN (~+${this.pitRejoinPenaltyS.toFixed(0)}s)`, gp.sx + 12, gp.sy + 3);
      ctx.restore();
    }

    // 8. Draw all active cars depth-sorted so nearer cars cleanly overlap farther ones
    const carNodes = this.frame.cars.map((car) => {
      const phase = this.leaderPhase - car.gap_to_leader_s / track.refLapS;
      const pt = sampleSplineAtPhase(track, phase);
      const trailPt = sampleSplineAtPhase(track, phase - 0.014);
      const p = this._project(pt);
      const tp = this._project(trailPt);
      return { car, p, tp, teamColor: getTeamColor(car.team_name) };
    });
    carNodes.sort((a, b) => b.p.depth - a.p.depth);

    for (const node of carNodes) {
      const { car, p, tp, teamColor } = node;
      const isTarget = car.driver_number === this.targetDriverNumber;
      const hasPenalty = car.unserved_penalty_s > 0 || car.has_unserved_drive_through;

      // Velocity wake tail
      ctx.beginPath();
      ctx.moveTo(tp.sx, tp.sy);
      ctx.lineTo(p.sx, p.sy);
      ctx.strokeStyle = teamColor;
      ctx.globalAlpha = isTarget ? 0.9 : 0.45;
      ctx.lineWidth = isTarget ? 4.2 : 2.6;
      ctx.stroke();
      ctx.globalAlpha = 1;

      if (isTarget) {
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, 11, 0, Math.PI * 2);
        ctx.strokeStyle = teamColor;
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }
      if (hasPenalty) {
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, 8.5, 0, Math.PI * 2);
        ctx.strokeStyle = "#ef4444";
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }

      // Car pod dot
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, isTarget ? 5.6 : car.live_position <= 5 ? 4.4 : 3.4, 0, Math.PI * 2);
      ctx.fillStyle = teamColor;
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = isTarget ? "#ffffff" : tk.bg;
      ctx.stroke();

      // Label top-6 and target driver cleanly without cluttering midfield traffic
      if (isTarget || car.live_position <= 6) {
        const label = `${car.driver_code}`;
        ctx.font = `${isTarget ? "700" : "500"} 10.5px "IBM Plex Mono", ui-monospace, monospace`;
        const w = ctx.measureText(label).width + 8;
        const lx = p.sx + 8;
        const ly = p.sy - 13;
        ctx.fillStyle = tk.pillBg;
        ctx.fillRect(lx, ly - 9, w, 13);
        ctx.strokeStyle = isTarget ? teamColor : "rgba(148,163,184,0.35)";
        ctx.lineWidth = isTarget ? 1.4 : 0.8;
        ctx.strokeRect(lx, ly - 9, w, 13);
        ctx.fillStyle = isTarget ? tk.ink : tk.ink;
        ctx.textAlign = "left";
        ctx.fillText(label, lx + 4, ly + 1);
      }
    }

    // Subtle HUD corners on canvas (circuit dimensions & pit loss)
    ctx.font = '500 10.5px "IBM Plex Mono", ui-monospace, monospace';
    ctx.fillStyle = tk.muted;
    ctx.textAlign = "left";
    ctx.fillText(`${track.name}  |  ${track.lengthKm}  |  ${track.turns} turns`, 12, 20);
    ctx.textAlign = "right";
    ctx.fillText("Drag to orbit  |  Double-click reset", this.width - 12, 20);
    void sf;
  }
}
