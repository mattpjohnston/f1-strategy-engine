/* Real Three.js WebGL 3D F1 Circuit & Car Telemetry Stage with clean F1TrackStage fallback. */

import { F1TrackStage } from "./track3d.js";
import { getTeamColor, getTrackProfile, sampleSplineAtPhase } from "./tracks.js";

const WORLD_SCALE = 11.5;
const TRACK_HALF_WIDTH = 0.34;
const KERB_HALF_WIDTH = 0.43;

function buildRibbonGeometry(THREE, points, tangents, halfWidth, zOffset = 0, radialScale = 1.0) {
  const n = points.length;
  const pos = [];
  const uvs = [];
  const idx = [];
  for (let i = 0; i <= n; i++) {
    const p = points[i % n];
    const t = tangents[i % n];
    const magXY = Math.max(1e-5, Math.hypot(t.x, t.y));
    const nx = -t.y / magXY;
    const ny = t.x / magXY;
    const hw = halfWidth * radialScale;
    const wx = p.x * WORLD_SCALE;
    const wy = (p.z + zOffset) * WORLD_SCALE;
    const wz = -p.y * WORLD_SCALE;
    const dx = nx * hw;
    const dz = -ny * hw;
    pos.push(wx - dx, wy, wz - dz, wx + dx, wy, wz + dz);
    uvs.push(i / n, 0, i / n, 1);
    if (i < n) {
      const b = i * 2;
      idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function buildKerbVertexColors(THREE, points, tangents) {
  const n = points.length;
  const pos = [];
  const colors = [];
  const idx = [];
  const cRed = new THREE.Color("#e10600");
  const cWhite = new THREE.Color("#f3f4f6");
  for (let i = 0; i <= n; i++) {
    const p = points[i % n];
    const t = tangents[i % n];
    const magXY = Math.max(1e-5, Math.hypot(t.x, t.y));
    const nx = -t.y / magXY;
    const ny = t.x / magXY;
    const wx = p.x * WORLD_SCALE;
    const wy = (p.z - 0.002) * WORLD_SCALE;
    const wz = -p.y * WORLD_SCALE;
    const dx = nx * KERB_HALF_WIDTH;
    const dz = -ny * KERB_HALF_WIDTH;
    pos.push(wx - dx, wy, wz - dz, wx + dx, wy, wz + dz);
    const stripe = Math.floor(i / 4) % 2 === 0 ? cRed : cWhite;
    colors.push(stripe.r, stripe.g, stripe.b, stripe.r, stripe.g, stripe.b);
    if (i < n) {
      const b = i * 2;
      idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function createF1CarGroup(THREE, colorHex, isGhost = false) {
  const group = new THREE.Group();
  const bodyMat = isGhost
    ? new THREE.MeshStandardMaterial({
        color: colorHex,
        emissive: colorHex,
        emissiveIntensity: 0.7,
        transparent: true,
        opacity: 0.45,
      })
    : new THREE.MeshStandardMaterial({
        color: colorHex,
        metalness: 0.35,
        roughness: 0.32,
      });

  const darkMat = new THREE.MeshStandardMaterial({
    color: "#111827",
    roughness: 0.7,
    transparent: isGhost,
    opacity: isGhost ? 0.38 : 1.0,
  });

  // Main monocoque / sidepods
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.09, 0.46), bodyMat);
  chassis.position.set(0, 0.07, 0);
  group.add(chassis);

  // Nose cone
  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.06, 0.22), bodyMat);
  nose.position.set(0, 0.055, 0.28);
  group.add(nose);

  // Front wing
  const fWing = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.025, 0.1), bodyMat);
  fWing.position.set(0, 0.035, 0.36);
  group.add(fWing);

  // Rear wing
  const rWing = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.03, 0.09), darkMat);
  rWing.position.set(0, 0.16, -0.22);
  group.add(rWing);

  // Rear rain/brake light
  const tailMat = new THREE.MeshBasicMaterial({ color: isGhost ? "#60a5fa" : "#ff1e00" });
  const tailLight = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.04, 0.02), tailMat);
  tailLight.position.set(0, 0.085, -0.25);
  group.add(tailLight);

  if (!isGhost) {
    // Ground target spotlight ring (visible only on target car)
    const ringGeo = new THREE.RingGeometry(0.34, 0.44, 28);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
    });
    const halo = new THREE.Mesh(ringGeo, ringMat);
    halo.position.y = 0.015;
    halo.visible = false;
    halo.name = "targetHalo";
    group.add(halo);

    // Penalty outer ring (visible only if unserved penalty > 0)
    const penGeo = new THREE.RingGeometry(0.47, 0.56, 28);
    penGeo.rotateX(-Math.PI / 2);
    const penMat = new THREE.MeshBasicMaterial({
      color: "#ef4444",
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
    });
    const penHalo = new THREE.Mesh(penGeo, penMat);
    penHalo.position.y = 0.018;
    penHalo.visible = false;
    penHalo.name = "penaltyHalo";
    group.add(penHalo);
  } else {
    const ghostRing = new THREE.Mesh(
      new THREE.RingGeometry(0.38, 0.49, 28).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: "#60a5fa",
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
      })
    );
    ghostRing.position.y = 0.015;
    group.add(ghostRing);
  }
  return group;
}

class ThreeTrackStage {
  constructor(THREE, canvas, hudCanvas, opts = {}) {
    this.THREE = THREE;
    this.canvas = canvas;
    this.hudCanvas = hudCanvas;
    this.hudCtx = hudCanvas ? hudCanvas.getContext("2d") : null;
    this.onViewChange = opts.onViewChange || null;

    this.trackSlug = "2025_sakhir";
    this.frame = null;
    this.targetDriverNumber = 81;
    this.pitRejoinPenaltyS = 22.0;

    this.mode = "3d";
    this.autoOrbit = false;
    this.orbitYaw = -0.58;
    this.orbitPitch = 0.72;
    this.orbitDist = 17.5;
    this.leaderPhase = 0.06;
    this.lapAnchor = null;
    this.dragging = false;
    this.lastPtr = null;
    this.lastTime = 0;

    this.reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(44, 2, 0.1, 140);
    this.cameraPosSmooth = new THREE.Vector3(0, 12, 16);
    this.cameraLookSmooth = new THREE.Vector3(0, 0, 0);

    this.trackGroup = new THREE.Group();
    this.carsGroup = new THREE.Group();
    this.scene.add(this.trackGroup);
    this.scene.add(this.carsGroup);

    this.carMeshes = new Map();
    this.ghostMesh = createF1CarGroup(THREE, "#60a5fa", true);
    this.carsGroup.add(this.ghostMesh);

    this._setupLightsAndRain();
    this._rebuildTrackGeometry("2025_sakhir");
    this._bindEvents();
    this.resize();
    this._startLoop();
  }

  _setupLightsAndRain() {
    const THREE = this.THREE;
    this.ambient = new THREE.AmbientLight("#ffffff", 1.15);
    this.scene.add(this.ambient);

    this.sun = new THREE.DirectionalLight("#fff8eb", 1.85);
    this.sun.position.set(12, 22, 10);
    this.scene.add(this.sun);

    this.rim = new THREE.DirectionalLight("#38bdf8", 0.75);
    this.rim.position.set(-14, 9, -12);
    this.scene.add(this.rim);

    // Grid datum floor
    this.gridHelper = new THREE.GridHelper(32, 26, "#2c3648", "#1d2534");
    this.gridHelper.position.y = -1.1;
    this.scene.add(this.gridHelper);

    // Rain particle system (toggled dynamically under rainfall / wet tyres)
    const count = 420;
    const dropPos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      dropPos[i * 3] = (Math.random() - 0.5) * 26;
      dropPos[i * 3 + 1] = Math.random() * 10;
      dropPos[i * 3 + 2] = (Math.random() - 0.5) * 22;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute("position", new THREE.BufferAttribute(dropPos, 3));
    const rainMat = new THREE.PointsMaterial({
      color: "#93c5fd",
      size: 0.11,
      transparent: true,
      opacity: 0.65,
    });
    this.rainPoints = new THREE.Points(rainGeo, rainMat);
    this.rainPoints.visible = false;
    this.scene.add(this.rainPoints);
  }

  _rebuildTrackGeometry(slug) {
    const THREE = this.THREE;
    while (this.trackGroup.children.length > 0) {
      const child = this.trackGroup.children.pop();
      if (child.geometry) child.geometry.dispose();
    }
    const track = getTrackProfile(slug);
    const { points, tangents } = track.spline;

    // 1. Kerbs (under asphalt)
    const kerbGeo = buildKerbVertexColors(THREE, points, tangents);
    const kerbMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.75,
    });
    this.trackGroup.add(new THREE.Mesh(kerbGeo, kerbMat));

    // 2. Main asphalt ribbon
    const roadGeo = buildRibbonGeometry(THREE, points, tangents, TRACK_HALF_WIDTH, 0.002);
    const roadMat = new THREE.MeshStandardMaterial({
      color: "#222936",
      roughness: 0.85,
      metalness: 0.12,
    });
    this.trackGroup.add(new THREE.Mesh(roadGeo, roadMat));

    // 3. Sector centerlines (S1 red, S2 sky, S3 amber)
    const [s1End, s2End] = track.sectors;
    const n = points.length;
    this.sectorLines = [];
    const spans = [
      [0, Math.floor(s1End * n), "#e10600"],
      [Math.floor(s1End * n), Math.floor(s2End * n), "#38bdf8"],
      [Math.floor(s2End * n), n, "#f59e0b"],
    ];
    for (const [i0, i1, col] of spans) {
      const pts3 = [];
      for (let i = i0; i <= i1; i++) {
        const p = points[i % n];
        pts3.push(new THREE.Vector3(p.x * WORLD_SCALE, (p.z + 0.006) * WORLD_SCALE, -p.y * WORLD_SCALE));
      }
      const lineGeo = new THREE.BufferGeometry().setFromPoints(pts3);
      const lineMat = new THREE.LineBasicMaterial({ color: col });
      const lineObj = new THREE.Line(lineGeo, lineMat);
      lineObj.userData.baseColor = col;
      this.trackGroup.add(lineObj);
      this.sectorLines.push(lineObj);
    }

    // 4. Pit-lane dashed guide
    const pitPts = track.pitSpline.map(
      (p) => new THREE.Vector3(p.x * WORLD_SCALE, (p.z + 0.005) * WORLD_SCALE, -p.y * WORLD_SCALE)
    );
    const pitGeo = new THREE.BufferGeometry().setFromPoints(pitPts);
    const pitMat = new THREE.LineDashedMaterial({
      color: "#64748b",
      dashSize: 0.35,
      gapSize: 0.25,
    });
    const pitLine = new THREE.Line(pitGeo, pitMat);
    pitLine.computeLineDistances();
    this.trackGroup.add(pitLine);

    // 5. Start/Finish Gantry Arch
    const p0 = points[0];
    const t0 = tangents[0];
    const gGroup = new THREE.Group();
    gGroup.position.set(p0.x * WORLD_SCALE, p0.z * WORLD_SCALE, -p0.y * WORLD_SCALE);
    gGroup.rotation.y = Math.atan2(t0.x, -t0.y);
    const pillarGeo = new THREE.BoxGeometry(0.08, 0.85, 0.08);
    const gantryMat = new THREE.MeshStandardMaterial({ color: "#f8fafc", roughness: 0.4 });
    const leftP = new THREE.Mesh(pillarGeo, gantryMat);
    leftP.position.set(-0.48, 0.42, 0);
    const rightP = new THREE.Mesh(pillarGeo, gantryMat);
    rightP.position.set(0.48, 0.42, 0);
    const bar = new THREE.Mesh(
      new THREE.BoxGeometry(1.06, 0.18, 0.14),
      new THREE.MeshStandardMaterial({ color: "#e10600", emissive: "#e10600", emissiveIntensity: 0.35 })
    );
    bar.position.set(0, 0.82, 0);
    gGroup.add(leftP, rightP, bar);
    this.trackGroup.add(gGroup);

    // 6. Vertical elevation pillars for undulating curves
    const pilMat = new THREE.MeshBasicMaterial({ color: "#334155", transparent: true, opacity: 0.55 });
    for (let i = 0; i < n; i += 14) {
      const p = points[i];
      const topY = p.z * WORLD_SCALE;
      const h = topY - -1.1;
      if (h > 0.25) {
        const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, h, 6), pilMat);
        cyl.position.set(p.x * WORLD_SCALE, -1.1 + h * 0.5, -p.y * WORLD_SCALE);
        this.trackGroup.add(cyl);
      }
    }
  }

  _bindEvents() {
    this.canvas.addEventListener("pointerdown", (ev) => {
      this.dragging = true;
      this.lastPtr = { x: ev.clientX, y: ev.clientY };
      this.canvas.setPointerCapture(ev.pointerId);
    });
    this.canvas.addEventListener("pointermove", (ev) => {
      if (!this.dragging || !this.lastPtr) return;
      const dx = ev.clientX - this.lastPtr.x;
      const dy = ev.clientY - this.lastPtr.y;
      this.lastPtr = { x: ev.clientX, y: ev.clientY };
      this.orbitYaw -= dx * 0.008;
      this.orbitPitch = Math.max(0.24, Math.min(1.52, this.orbitPitch + dy * 0.006));
      this.mode = this.orbitPitch > 1.38 ? "top" : "3d";
      if (this.onViewChange) this.onViewChange(this.mode);
      if (this.reducedMotion.matches) this.draw();
    });
    const endDrag = () => {
      this.dragging = false;
      this.lastPtr = null;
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
    this.width = rect.width;
    this.height = rect.height;
    this.renderer.setSize(rect.width, rect.height, false);
    this.camera.aspect = rect.width / rect.height;
    this.camera.updateProjectionMatrix();

    if (this.hudCanvas && this.hudCtx) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.hudCanvas.width = Math.round(rect.width * dpr);
      this.hudCanvas.height = Math.round(rect.height * dpr);
      this.hudCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    this.draw();
  }

  setMode(mode) {
    this.mode = mode === "top" ? "top" : mode === "chase" ? "chase" : "3d";
    if (this.mode === "3d") {
      this.orbitYaw = -0.58;
      this.orbitPitch = 0.72;
      this.orbitDist = 17.5;
    } else if (this.mode === "top") {
      this.orbitYaw = 0.0;
      this.orbitPitch = 1.5;
      this.orbitDist = 19.5;
    }
    this.draw();
  }

  setAutoOrbit(enabled) {
    this.autoOrbit = Boolean(enabled);
  }

  setZoomDelta(delta) {
    this.orbitDist = Math.max(8.5, Math.min(28.0, this.orbitDist - delta * 14.0));
    this.draw();
  }

  setRejoinPitLap(pitLap, estDelayS = 0) {
    const base = getTrackProfile(this.trackSlug).pitLossS || 22.0;
    this.pitRejoinPenaltyS = base + Math.min(8.0, Math.max(0.0, (estDelayS || 0) * 0.25));
    void pitLap;
    this.draw();
  }

  updateRaceState({ trackSlug, frame, targetDriverNumber, pitRejoinPenaltyS }) {
    if (this.trackSlug !== trackSlug) {
      this.trackSlug = trackSlug;
      this._rebuildTrackGeometry(trackSlug);
      this.leaderPhase = 0.06;
      this.lapAnchor = frame ? frame.lap_number : null;
    } else if (frame && this.lapAnchor !== frame.lap_number) {
      const diff = frame.lap_number - (this.lapAnchor ?? frame.lap_number);
      this.lapAnchor = frame.lap_number;
      if (this.reducedMotion.matches) {
        this.leaderPhase = (this.leaderPhase + diff * 0.07) % 1;
      }
    }
    this.frame = frame;
    this.targetDriverNumber = targetDriverNumber;
    this.pitRejoinPenaltyS = pitRejoinPenaltyS || getTrackProfile(trackSlug).pitLossS || 22.0;
    this.draw();
  }

  _startLoop() {
    const tick = (now) => {
      if (!this.lastTime) this.lastTime = now;
      const dt = Math.min(0.05, (now - this.lastTime) / 1000);
      this.lastTime = now;

      if (!this.reducedMotion.matches) {
        const status = this.frame?.track_status || "GREEN";
        const speedMult =
          status === "RED" ? 0.0 : status === "SC" ? 0.36 : status === "VSC" ? 0.58 : 1.0;
        this.leaderPhase = (this.leaderPhase + dt * 0.055 * speedMult) % 1;
        if (this.autoOrbit && !this.dragging && this.mode === "3d") {
          this.orbitYaw += dt * 0.16;
        }
        // Animate rain droplets downward when wet/rain
        if (this.rainPoints.visible) {
          const arr = this.rainPoints.geometry.attributes.position.array;
          for (let i = 1; i < arr.length; i += 3) {
            arr[i] -= dt * 11.0;
            if (arr[i] < -1.0) arr[i] = 9.0;
          }
          this.rainPoints.geometry.attributes.position.needsUpdate = true;
        }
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

  draw(nowMs = 0) {
    const THREE = this.THREE;
    if (!this.width || !this.height) return;
    const cs = getComputedStyle(document.documentElement);
    const isLight = cs.colorScheme.trim() === "light";
    this.scene.background = new THREE.Color(isLight ? "#e9eef5" : "#0b0e14");

    const track = getTrackProfile(this.trackSlug);
    const status = this.frame?.track_status || "GREEN";
    const isWet =
      (this.frame?.rainfall || 0) > 0 ||
      Boolean(this.frame?.cars?.slice(0, 6).some((c) => c.compound === "INTERMEDIATE" || c.compound === "WET"));
    this.rainPoints.visible = isWet;

    // Track status atmosphere lighting + sector override colors
    const pulse = 0.5 + 0.5 * Math.sin(nowMs * 0.008);
    if (this.sectorLines) {
      for (const ln of this.sectorLines) {
        if (status === "RED") ln.material.color.set("#ef4444");
        else if (status === "SC" || status === "VSC") {
          ln.material.color.set(pulse > 0.45 ? "#f59e0b" : "#92400e");
        } else {
          ln.material.color.set(ln.userData.baseColor);
        }
      }
    }

    const activeSet = new Set();
    let targetWorld = null;
    let targetForward = null;
    const labelProj = [];

    if (this.frame?.cars?.length) {
      for (const car of this.frame.cars) {
        activeSet.add(car.driver_number);
        let mesh = this.carMeshes.get(car.driver_number);
        if (!mesh) {
          mesh = createF1CarGroup(THREE, getTeamColor(car.team_name), false);
          this.carsGroup.add(mesh);
          this.carMeshes.set(car.driver_number, mesh);
        }
        const phase = this.leaderPhase - car.gap_to_leader_s / track.refLapS;
        const p = sampleSplineAtPhase(track, phase);
        const pAhead = sampleSplineAtPhase(track, phase + 0.006);
        const wx = p.x * WORLD_SCALE;
        const wy = p.z * WORLD_SCALE;
        const wz = -p.y * WORLD_SCALE;
        const ax = pAhead.x * WORLD_SCALE;
        const ay = pAhead.z * WORLD_SCALE;
        const az = -pAhead.y * WORLD_SCALE;

        mesh.position.set(wx, wy, wz);
        mesh.lookAt(ax, ay, az);
        mesh.visible = true;

        const isTarget = car.driver_number === this.targetDriverNumber;
        const halo = mesh.getObjectByName("targetHalo");
        if (halo) halo.visible = isTarget;
        const pen = mesh.getObjectByName("penaltyHalo");
        if (pen) pen.visible = car.unserved_penalty_s > 0 || car.has_unserved_drive_through;

        if (isTarget) {
          targetWorld = new THREE.Vector3(wx, wy, wz);
          targetForward = new THREE.Vector3(ax - wx, ay - wy, az - wz).normalize();
        }
        if (isTarget || car.live_position <= 6) {
          labelProj.push({
            pos: new THREE.Vector3(wx, wy + 0.35, wz),
            text: car.driver_code,
            isTarget,
            color: getTeamColor(car.team_name),
          });
        }
      }

      // Position holographic pit-rejoin ghost car
      const tgt = this.frame.cars.find((c) => c.driver_number === this.targetDriverNumber);
      if (tgt) {
        const gPhase =
          this.leaderPhase - (tgt.gap_to_leader_s + this.pitRejoinPenaltyS) / track.refLapS;
        const gp = sampleSplineAtPhase(track, gPhase);
        const gpAhead = sampleSplineAtPhase(track, gPhase + 0.006);
        this.ghostMesh.position.set(gp.x * WORLD_SCALE, gp.z * WORLD_SCALE, -gp.y * WORLD_SCALE);
        this.ghostMesh.lookAt(gpAhead.x * WORLD_SCALE, gpAhead.z * WORLD_SCALE, -gpAhead.y * WORLD_SCALE);
        this.ghostMesh.visible = true;
        labelProj.push({
          pos: new THREE.Vector3(gp.x * WORLD_SCALE, gp.z * WORLD_SCALE + 0.42, -gp.y * WORLD_SCALE),
          text: `REJOIN (~+${this.pitRejoinPenaltyS.toFixed(0)}s)`,
          isGhost: true,
          color: "#60a5fa",
        });
      } else {
        this.ghostMesh.visible = false;
      }
    }
    for (const [dn, m] of this.carMeshes.entries()) {
      if (!activeSet.has(dn)) m.visible = false;
    }

    // Update camera smoothly based on mode
    const desiredPos = new THREE.Vector3();
    const desiredLook = new THREE.Vector3(0, 0.2, 0);
    if (this.mode === "chase" && targetWorld && targetForward) {
      desiredPos
        .copy(targetWorld)
        .addScaledVector(targetForward, -3.4)
        .add(new THREE.Vector3(0, 1.9, 0));
      desiredLook.copy(targetWorld).addScaledVector(targetForward, 2.2);
    } else {
      const cosP = Math.cos(this.orbitPitch);
      const sinP = Math.sin(this.orbitPitch);
      desiredPos.set(
        this.orbitDist * cosP * Math.sin(this.orbitYaw),
        this.orbitDist * sinP + 0.5,
        this.orbitDist * cosP * Math.cos(this.orbitYaw)
      );
    }
    if (this.reducedMotion.matches || this.dragging) {
      this.cameraPosSmooth.copy(desiredPos);
      this.cameraLookSmooth.copy(desiredLook);
    } else {
      this.cameraPosSmooth.lerp(desiredPos, 0.14);
      this.cameraLookSmooth.lerp(desiredLook, 0.16);
    }
    this.camera.position.copy(this.cameraPosSmooth);
    this.camera.lookAt(this.cameraLookSmooth);

    this.renderer.render(this.scene, this.camera);
    this._drawHud(labelProj, track, isLight, isWet);
  }

  _drawHud(labelProj, track, isLight, isWet) {
    const ctx = this.hudCtx;
    if (!ctx) return;
    ctx.clearRect(0, 0, this.width, this.height);

    const ink = isLight ? "#151922" : "#f3f5f8";
    const muted = isLight ? "#475569" : "#9aa5b5";
    const pillBg = isLight ? "rgba(255,255,255,0.9)" : "rgba(13,16,21,0.86)";

    // Project 3D tags onto HUD canvas
    for (const item of labelProj) {
      const ndc = item.pos.clone().project(this.camera);
      if (ndc.z > 1) continue;
      const x = (ndc.x * 0.5 + 0.5) * this.width;
      const y = (-ndc.y * 0.5 + 0.5) * this.height;
      ctx.font = `${item.isTarget ? "700" : "600"} 10.5px "IBM Plex Mono", ui-monospace, monospace`;
      const tw = ctx.measureText(item.text).width + 8;
      ctx.fillStyle = pillBg;
      ctx.fillRect(x - tw / 2, y - 16, tw, 14);
      ctx.strokeStyle = item.color;
      ctx.lineWidth = item.isTarget ? 1.5 : 1.0;
      ctx.strokeRect(x - tw / 2, y - 16, tw, 14);
      ctx.fillStyle = item.isGhost ? "#60a5fa" : ink;
      ctx.textAlign = "center";
      ctx.fillText(item.text, x, y - 5);
    }

    // Circuit header HUD & weather hint
    ctx.font = '500 10.5px "IBM Plex Mono", ui-monospace, monospace';
    ctx.fillStyle = muted;
    ctx.textAlign = "left";
    ctx.fillText(
      `${track.name}  |  ${track.lengthKm}  |  ${isWet ? "Wet Track FX" : "Dry Grip"}`,
      12,
      20
    );
    ctx.textAlign = "right";
    ctx.fillText("Drag to orbit  |  Double-click reset", this.width - 12, 20);
  }
}

export async function createBestTrackStage(canvas, hudCanvas, opts = {}) {
  const canWebGL = Boolean(canvas.getContext("webgl2") || canvas.getContext("webgl"));
  if (canWebGL) {
    try {
      const mod = await import("https://cdn.jsdelivr.net/npm/three@0.174.0/build/three.module.js");
      return { stage: new ThreeTrackStage(mod, canvas, hudCanvas, opts), backend: "webgl-three" };
    } catch {
      // Offline or CDN blocked: fall back seamlessly to local HiDPI 3D Canvas renderer.
    }
  }
  return {
    stage: new F1TrackStage(canvas, { ...opts, hudCanvas }),
    backend: "canvas-3d",
  };
}
