import * as stylex from "@stylexjs/stylex";
import { createEffect, createSignal, onSettled } from "solid-js";
import {
  getTeamColor,
  getTrackProfile,
  sampleSplineAtPhase,
  type TrackProfile,
} from "../data/circuits";
import { tokens } from "../styles/tokens.stylex";
import type { CameraMode, LapTimelineFrame } from "../types";

export interface TrackWebGPUStageProps {
  trackSlug: string;
  frame: LapTimelineFrame | null;
  targetDriverNumber: number;
  camMode: CameraMode;
  autoOrbit: boolean;
  rejoinPitLap: number | null;
  rejoinDelayS: number;
  isLightTheme: boolean;
  fullBleed?: boolean;
  onModeChange?: (mode: CameraMode) => void;
}

const styles = stylex.create({
  wrapper: {
    position: "relative",
    width: "100%",
    height: "500px",
    borderRadius: "8px",
    overflow: "hidden",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    backgroundColor: "#0c1016",
    "@media (max-width: 720px)": {
      height: "310px",
    },
  },
  wrapperLight: {
    backgroundColor: "#eae6dc",
  },
  wrapperFullBleed: {
    height: "100%",
    minHeight: "100dvh",
    borderWidth: "0",
    borderRadius: "0",
  },
  vignette: {
    position: "absolute",
    inset: 0,
    pointerEvents: "none",
    background:
      "radial-gradient(ellipse at 64% 48%, transparent 32%, rgba(12, 16, 22, 0.72) 80%, #0c1016 100%)",
    zIndex: 1,
  },
  vignetteLight: {
    background:
      "radial-gradient(ellipse at 64% 48%, rgba(244, 242, 236, 0.12) 26%, rgba(244, 242, 236, 0.78) 76%, #f4f2ec 100%)",
  },
  canvas: {
    position: "absolute",
    inset: 0,
    width: "100%",
    height: "100%",
    display: "block",
    touchAction: "none",
    cursor: "grab",
  },
  hudCanvas: {
    position: "absolute",
    inset: 0,
    width: "100%",
    height: "100%",
    display: "block",
    pointerEvents: "none",
  },
  badge: {
    position: "absolute",
    top: "12px",
    right: "12px",
    padding: "4px 10px",
    borderRadius: "999px",
    fontFamily: "var(--font-mono)",
    fontSize: "11px",
    fontWeight: 600,
    color: tokens.accentCyan,
    backgroundColor: "rgba(12, 16, 22, 0.84)",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderStrong,
    pointerEvents: "none",
    zIndex: 3,
  },
  badgeLight: {
    backgroundColor: "rgba(255, 255, 255, 0.90)",
  },
  zoomRow: {
    position: "absolute",
    top: "10px",
    right: "112px",
    display: "flex",
    gap: "4px",
    zIndex: 3,
  },
  zoomBtn: {
    width: "26px",
    height: "24px",
    borderRadius: "6px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: "rgba(255,255,255,0.22)",
    backgroundColor: "rgba(10, 14, 22, 0.82)",
    color: "#f3f6fb",
    fontSize: "14px",
    fontWeight: 700,
    cursor: "pointer",
    lineHeight: 1,
  },
});

const WORLD_SCALE = 11.5;

export function TrackWebGPUStage(props: TrackWebGPUStageProps) {
  let glCanvasRef: HTMLCanvasElement | undefined = undefined;
  let hudCanvasRef: HTMLCanvasElement | undefined = undefined;

  const [rendererLabel, setRendererLabel] = createSignal("Initializing GPU...");
  let zoomLevel = 1.0;
  let yawOffset = -0.58;
  let pitchAngle = 0.72;
  let forceRenderFn: (() => void) | null = null;

  onSettled(() => {
    const glCanvas = glCanvasRef;
    const hudCanvas = hudCanvasRef;
    if (!glCanvas || !hudCanvas) return;

    let disposed = false;
    let rafId = 0;
    let resizeObserver: ResizeObserver | null = null;
    let dragging = false;
    let lastPtr: { x: number; y: number } | null = null;

    const latest = {
      slug: props.trackSlug,
      frame: props.frame,
      targetDn: props.targetDriverNumber,
      camMode: props.camMode,
      autoOrbit: props.autoOrbit,
      pitLap: props.rejoinPitLap,
      delayS: props.rejoinDelayS,
      isLight: props.isLightTheme,
    };

    const syncLatest = () => {
      latest.slug = props.trackSlug;
      latest.frame = props.frame;
      latest.targetDn = props.targetDriverNumber;
      latest.camMode = props.camMode;
      latest.autoOrbit = props.autoOrbit;
      latest.pitLap = props.rejoinPitLap;
      latest.delayS = props.rejoinDelayS;
      latest.isLight = props.isLightTheme;
    };

    const setCameraPreset = (mode: CameraMode) => {
      if (mode === "top") {
        yawOffset = 0.0;
        pitchAngle = 1.48;
        zoomLevel = 1.02;
      } else if (mode === "chase") {
        yawOffset = 0.28;
        pitchAngle = 0.48;
        zoomLevel = 1.38;
      } else {
        yawOffset = -0.58;
        pitchAngle = 0.72;
        zoomLevel = 1.0;
      }
    };
    setCameraPreset(props.camMode);

    let activeThreeDestroy: (() => void) | null = null;
    let activeRebuildTrack: ((slug: string) => void) | null = null;
    let draw2DFallback: (() => void) | null = null;

    const setupFallback2D = () => {
      setRendererLabel("2D Fallback");
      const ctx = hudCanvas.getContext("2d");
      if (!ctx) return;

      const draw = () => {
        const rect = hudCanvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const targetW = Math.round(rect.width * dpr);
        const targetH = Math.round(rect.height * dpr);
        if (hudCanvas.width !== targetW || hudCanvas.height !== targetH) {
          hudCanvas.width = targetW;
          hudCanvas.height = targetH;
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const w = rect.width;
        const h = rect.height;
        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = latest.isLight ? "#eef2f8" : "#070a10";
        ctx.fillRect(0, 0, w, h);

        const prof = getTrackProfile(latest.slug);
        const project = (pt: { x: number; y: number; z: number }) => {
          const sx = w * 0.5 + pt.x * w * 0.38 * zoomLevel;
          const sy = h * 0.52 - pt.y * h * 0.36 * zoomLevel - pt.z * 26;
          return { x: sx, y: sy };
        };

        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        prof.spline.points.forEach((p, idx) => {
          const q = project(p);
          if (idx === 0) ctx.moveTo(q.x, q.y);
          else ctx.lineTo(q.x, q.y);
        });
        ctx.closePath();
        ctx.strokeStyle = "#263042";
        ctx.lineWidth = 14;
        ctx.stroke();
        ctx.strokeStyle = "#526078";
        ctx.lineWidth = 2;
        ctx.stroke();

        const cars = latest.frame?.cars ?? [];
        const leader = cars[0];
        const leaderPhase = leader
          ? ((((latest.frame?.lap_number ?? 1) * 0.13) % 1) + 1) % 1
          : 0.08;
        cars.slice(0, 20).forEach((c) => {
          const phase = (((leaderPhase - c.gap_to_leader_s / prof.refLapS) % 1) + 1) % 1;
          const pt = sampleSplineAtPhase(prof, phase);
          const q = project(pt);
          ctx.beginPath();
          ctx.arc(q.x, q.y, c.driver_number === latest.targetDn ? 6 : 4, 0, Math.PI * 2);
          ctx.fillStyle = getTeamColor(c.team_name);
          ctx.fill();
        });
      };
      draw2DFallback = draw;
      draw();
    };

    const initWebGPU = async () => {
      try {
        const [THREE, TSL] = await Promise.all([import("three/webgpu"), import("three/tsl")]);
        if (disposed) return;

        const renderer = new THREE.WebGPURenderer({
          canvas: glCanvas,
          antialias: true,
          alpha: true,
        });
        renderer.toneMapping = THREE.AgXToneMapping;
        renderer.toneMappingExposure = 1.05;
        await renderer.init();
        if (disposed) {
          renderer.dispose();
          return;
        }
        const isGpu =
          typeof (renderer.backend as { isWebGPUBackend?: boolean } | undefined)
            ?.isWebGPUBackend === "boolean" &&
          Boolean((renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend);
        setRendererLabel(isGpu ? "WebGPU" : "WebGL 2");

        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 200);
        camera.position.set(0, 18, 22);

        const ambient = new THREE.AmbientLight(0xdbeafe, 1.35);
        scene.add(ambient);
        const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
        keyLight.position.set(14, 28, 12);
        scene.add(keyLight);
        const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.0);
        rimLight.position.set(-18, 12, -16);
        scene.add(rimLight);

        const trackGroup = new THREE.Group();
        scene.add(trackGroup);

        const pitGroup = new THREE.Group();
        scene.add(pitGroup);

        // Grounded architectural telemetry reference grid beneath the circuit ribbon
        const floorGroup = new THREE.Group();
        const gridColor = latest.isLight ? 0x64748b : 0x38bdf8;
        const gridMat = new THREE.MeshBasicMaterial({
          color: gridColor,
          transparent: true,
          opacity: 0.12,
          side: THREE.DoubleSide,
        });
        for (const r of [4, 8, 12, 16, 20]) {
          const ringGeo = new THREE.RingGeometry(r - 0.025, r + 0.025, 96);
          ringGeo.rotateX(-Math.PI / 2);
          const ringMesh = new THREE.Mesh(ringGeo, gridMat);
          ringMesh.position.y = -0.18;
          floorGroup.add(ringMesh);
        }
        const spokeMat = new THREE.LineBasicMaterial({
          color: gridColor,
          transparent: true,
          opacity: 0.1,
        });
        for (let a = 0; a < 12; a++) {
          const ang = (a / 12) * Math.PI * 2;
          const spokeGeo = new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(Math.cos(ang) * 2.5, -0.18, Math.sin(ang) * 2.5),
            new THREE.Vector3(Math.cos(ang) * 20.5, -0.18, Math.sin(ang) * 20.5),
          ]);
          floorGroup.add(new THREE.Line(spokeGeo, spokeMat));
        }
        scene.add(floorGroup);

        // TSL shader node material for animated racing ghost halo (compiles to WGSL / GLSL)
        const ghostPulse = TSL.sin(TSL.time.mul(3.4)).mul(0.35).add(0.85);
        const ghostMat = new THREE.MeshStandardNodeMaterial();
        ghostMat.colorNode = TSL.color(0x38bdf8);
        ghostMat.emissiveNode = TSL.color(0x60a5fa).mul(ghostPulse);
        ghostMat.roughnessNode = TSL.float(0.2);

        const ghostGroup = new THREE.Group();
        const ghostBody = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.16, 0.92), ghostMat);
        ghostBody.position.y = 0.12;
        const ghostRing = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.64, 28), ghostMat);
        ghostRing.rotation.x = -Math.PI / 2;
        ghostRing.position.y = 0.04;
        ghostGroup.add(ghostBody, ghostRing);
        ghostGroup.visible = false;
        scene.add(ghostGroup);

        // 3-layer InstancedMesh pool (sculpted open-wheel chassis + rear wing + selection halo)
        const MAX_CARS = 20;
        const f1Shape = new THREE.Shape();
        f1Shape.moveTo(-0.07, 0.56);
        f1Shape.lineTo(0.07, 0.56);
        f1Shape.lineTo(0.11, 0.28);
        f1Shape.lineTo(0.22, 0.16);
        f1Shape.lineTo(0.23, -0.14);
        f1Shape.lineTo(0.15, -0.36);
        f1Shape.lineTo(0.11, -0.44);
        f1Shape.lineTo(-0.11, -0.44);
        f1Shape.lineTo(-0.15, -0.36);
        f1Shape.lineTo(-0.23, -0.14);
        f1Shape.lineTo(-0.22, 0.16);
        f1Shape.lineTo(-0.11, 0.28);
        f1Shape.closePath();

        const chassisGeo = new THREE.ExtrudeGeometry(f1Shape, {
          depth: 0.13,
          bevelEnabled: true,
          bevelThickness: 0.025,
          bevelSize: 0.02,
          bevelSegments: 2,
        });
        chassisGeo.rotateX(Math.PI / 2);
        chassisGeo.translate(0, 0.16, 0);

        const wingGeo = new THREE.BoxGeometry(0.56, 0.06, 0.16);
        wingGeo.translate(0, 0.24, -0.38);

        const tailGeo = new THREE.BoxGeometry(0.11, 0.06, 0.05);
        tailGeo.translate(0, 0.14, -0.47);

        const haloGeo = new THREE.RingGeometry(0.36, 0.48, 24);
        haloGeo.rotateX(-Math.PI / 2);
        haloGeo.translate(0, 0.03, 0);

        const chassisMat = new THREE.MeshStandardMaterial({
          color: 0xffffff,
          roughness: 0.28,
          metalness: 0.48,
        });
        const wingMat = new THREE.MeshStandardMaterial({
          color: 0x111827,
          roughness: 0.55,
          metalness: 0.2,
        });
        const tailMat = new THREE.MeshBasicMaterial({ color: 0xff1e2d });
        const haloMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

        const carChassisInst = new THREE.InstancedMesh(chassisGeo, chassisMat, MAX_CARS);
        const carWingInst = new THREE.InstancedMesh(wingGeo, wingMat, MAX_CARS);
        const carTailInst = new THREE.InstancedMesh(tailGeo, tailMat, MAX_CARS);
        const carHaloInst = new THREE.InstancedMesh(haloGeo, haloMat, MAX_CARS);
        carChassisInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        carWingInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        carTailInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        carHaloInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        carChassisInst.frustumCulled = false;
        carWingInst.frustumCulled = false;
        carTailInst.frustumCulled = false;
        carHaloInst.frustumCulled = false;

        const initMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
        const initColor = new THREE.Color(0x9ca3af);
        for (let i = 0; i < MAX_CARS; i++) {
          carChassisInst.setMatrixAt(i, initMatrix);
          carWingInst.setMatrixAt(i, initMatrix);
          carTailInst.setMatrixAt(i, initMatrix);
          carHaloInst.setMatrixAt(i, initMatrix);
          carChassisInst.setColorAt(i, initColor);
          carHaloInst.setColorAt(i, initColor);
        }
        carChassisInst.instanceMatrix.needsUpdate = true;
        carWingInst.instanceMatrix.needsUpdate = true;
        carTailInst.instanceMatrix.needsUpdate = true;
        carHaloInst.instanceMatrix.needsUpdate = true;
        if (carChassisInst.instanceColor) carChassisInst.instanceColor.needsUpdate = true;
        if (carHaloInst.instanceColor) carHaloInst.instanceColor.needsUpdate = true;
        scene.add(carChassisInst, carWingInst, carTailInst, carHaloInst);

        // Wet weather droplet points (Silverstone rain frames)
        const rainCount = 420;
        const rainPos = new Float32Array(rainCount * 3);
        for (let i = 0; i < rainCount; i++) {
          rainPos[i * 3] = (((i * 73) % 100) / 100 - 0.5) * 28;
          rainPos[i * 3 + 1] = ((i * 29) % 100) / 10;
          rainPos[i * 3 + 2] = (((i * 53) % 100) / 100 - 0.5) * 24;
        }
        const rainGeo = new THREE.BufferGeometry();
        rainGeo.setAttribute("position", new THREE.Float32BufferAttribute(rainPos, 3));
        const rainPoints = new THREE.Points(
          rainGeo,
          new THREE.PointsMaterial({
            color: 0x7dd3fc,
            size: 0.09,
            transparent: true,
            opacity: 0.55,
          }),
        );
        rainPoints.visible = false;
        scene.add(rainPoints);

        const toWorldInto = (
          p: { x: number; y: number; z: number },
          out: InstanceType<typeof THREE.Vector3>,
        ) => out.set(p.x * WORLD_SCALE, p.z * 3.4, -p.y * WORLD_SCALE);

        const toWorld = (p: { x: number; y: number; z: number }) =>
          new THREE.Vector3(p.x * WORLD_SCALE, p.z * 3.4, -p.y * WORLD_SCALE);

        const disposeObject3DTree = (root: {
          children: unknown[];
          geometry?: { dispose?: () => void };
          material?: unknown;
        }) => {
          while (root.children.length > 0) {
            const child = root.children.pop() as typeof root | undefined;
            if (!child) continue;
            disposeObject3DTree(child);
            child.geometry?.dispose?.();
            const mat = child.material;
            if (Array.isArray(mat)) {
              for (const m of mat) (m as { dispose?: () => void }).dispose?.();
            } else if (mat) {
              (mat as { dispose?: () => void }).dispose?.();
            }
          }
        };

        let roadMatRef: InstanceType<typeof THREE.MeshStandardMaterial> | null = null;
        let builtProfile: TrackProfile = getTrackProfile(latest.slug);
        const buildTrackGeometry = (slug: string) => {
          disposeObject3DTree(trackGroup);
          disposeObject3DTree(pitGroup);
          roadMatRef = null;

          builtProfile = getTrackProfile(slug);
          const pts = builtProfile.spline.points.map(toWorld);
          const n = pts.length;
          const halfW = 0.62;
          const positions: number[] = [];
          const indices: number[] = [];
          const sectorLines: [number[], number[], number[]] = [[], [], []];

          for (let i = 0; i < n; i++) {
            const p = pts[i];
            const nxt = pts[(i + 1) % n];
            const tan = new THREE.Vector3().subVectors(nxt, p).normalize();
            const side = new THREE.Vector3(-tan.z, 0, tan.x).multiplyScalar(halfW);
            positions.push(p.x - side.x, p.y, p.z - side.z);
            positions.push(p.x + side.x, p.y, p.z + side.z);

            const iNext = (i + 1) % n;
            const v0 = i * 2;
            const v1 = i * 2 + 1;
            const v2 = iNext * 2;
            const v3 = iNext * 2 + 1;
            indices.push(v0, v2, v1, v1, v2, v3);

            const frac = i / n;
            const secIdx =
              frac < builtProfile.sectors[0] ? 0 : frac < builtProfile.sectors[1] ? 1 : 2;
            sectorLines[secIdx].push(p.x, p.y + 0.04, p.z);
          }

          const roadGeo = new THREE.BufferGeometry();
          roadGeo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
          roadGeo.setIndex(indices);
          roadGeo.computeVertexNormals();
          const roadMat = new THREE.MeshStandardMaterial({
            color: latest.isLight ? 0x334155 : 0x1b2230,
            roughness: 0.72,
            metalness: 0.1,
            side: THREE.DoubleSide,
          });
          roadMatRef = roadMat;
          trackGroup.add(new THREE.Mesh(roadGeo, roadMat));

          // TSL animated sector centerline accents with travelling telemetry pulse (S1 Red / S2 Cyan / S3 Amber)
          const secHex = [0xe8002d, 0x27f4d2, 0xf59e0b];
          sectorLines.forEach((coords, sIdx) => {
            if (coords.length < 6) return;
            const curvePts: InstanceType<typeof THREE.Vector3>[] = [];
            for (let k = 0; k < coords.length; k += 3) {
              curvePts.push(new THREE.Vector3(coords[k], coords[k + 1], coords[k + 2]));
            }
            const tubeGeo = new THREE.TubeGeometry(
              new THREE.CatmullRomCurve3(curvePts, false),
              Math.max(16, curvePts.length),
              0.058,
              6,
              false,
            );
            const secNodeMat = new THREE.MeshStandardNodeMaterial();
            const secPulse = TSL.sin(TSL.uv().x.mul(28.0).sub(TSL.time.mul(3.5)))
              .mul(0.28)
              .add(0.82);
            secNodeMat.colorNode = TSL.color(secHex[sIdx]);
            secNodeMat.emissiveNode = TSL.color(secHex[sIdx]).mul(secPulse);
            trackGroup.add(new THREE.Mesh(tubeGeo, secNodeMat));
          });

          // Luminous outer track kerb shoulder accents along perimeter
          const kerbPts = [...pts, pts[0]];
          const kerbGeo = new THREE.TubeGeometry(
            new THREE.CatmullRomCurve3(kerbPts, true),
            Math.max(64, pts.length * 2),
            0.028,
            5,
            true,
          );
          const kerbMat = new THREE.MeshStandardMaterial({
            color: latest.isLight ? 0x94a3b8 : 0x334155,
            emissive: 0x0f172a,
            roughness: 0.65,
          });
          const kerbMesh = new THREE.Mesh(kerbGeo, kerbMat);
          kerbMesh.position.y = -0.025;
          trackGroup.add(kerbMesh);

          // Pit lane ribbon
          const pitPts = builtProfile.pitSpline.map(toWorld);
          if (pitPts.length >= 2) {
            const pitGeo = new THREE.TubeGeometry(
              new THREE.CatmullRomCurve3(pitPts, false),
              32,
              0.08,
              6,
              false,
            );
            const pitMat = new THREE.MeshStandardMaterial({
              color: 0x38bdf8,
              emissive: 0x1d4ed8,
              emissiveIntensity: 0.5,
            });
            pitGroup.add(new THREE.Mesh(pitGeo, pitMat));
          }

          // Painted apex kerb markers along sharp corners
          const redKerbMat = new THREE.MeshStandardMaterial({
            color: 0xe8002d,
            emissive: 0x7f1d1d,
            emissiveIntensity: 0.45,
          });
          const whiteKerbMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.5 });
          const kerbBlockGeo = new THREE.BoxGeometry(0.18, 0.04, 0.26);
          for (let i = 1; i < n - 1; i++) {
            const pPrev = pts[(i - 1 + n) % n];
            const pCur = pts[i];
            const pNext = pts[(i + 1) % n];
            const v1 = new THREE.Vector3().subVectors(pCur, pPrev).normalize();
            const v2 = new THREE.Vector3().subVectors(pNext, pCur).normalize();
            const crossY = v1.z * v2.x - v1.x * v2.z;
            if (Math.abs(crossY) > 0.22) {
              const sideVec = new THREE.Vector3(-v1.z, 0, v1.x).multiplyScalar(
                crossY > 0 ? -(halfW + 0.08) : halfW + 0.08,
              );
              const kMesh = new THREE.Mesh(kerbBlockGeo, i % 2 === 0 ? redKerbMat : whiteKerbMat);
              kMesh.position.set(pCur.x + sideVec.x, pCur.y + 0.01, pCur.z + sideVec.z);
              kMesh.rotation.y = Math.atan2(v1.x, v1.z);
              trackGroup.add(kMesh);
            }
          }

          // Start/Finish Gantry pillars + floodlight straight pool at index 0
          const p0 = pts[0];
          const p1 = pts[1];
          const sfTan = new THREE.Vector3().subVectors(p1, p0).normalize();
          const sfYaw = Math.atan2(sfTan.x, sfTan.z);
          const gantry = new THREE.Group();
          const barMat = new THREE.MeshStandardMaterial({ color: 0xe8002d, emissive: 0x991b1b });
          const pillarMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.6 });
          const bar = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.14, 0.18), barMat);
          bar.position.y = 0.88;
          const pLeft = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.9, 0.1), pillarMat);
          pLeft.position.set(-0.7, 0.45, 0);
          const pRight = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.9, 0.1), pillarMat);
          pRight.position.set(0.7, 0.45, 0);
          const floodGeo = new THREE.CircleGeometry(1.8, 32);
          floodGeo.rotateX(-Math.PI / 2);
          const floodMat = new THREE.MeshBasicMaterial({
            color: 0xfff7ed,
            transparent: true,
            opacity: latest.isLight ? 0.06 : 0.09,
            depthWrite: false,
          });
          const floodPool = new THREE.Mesh(floodGeo, floodMat);
          floodPool.position.y = -0.16;
          gantry.add(bar, pLeft, pRight, floodPool);
          gantry.position.copy(p0);
          gantry.rotation.y = sfYaw;
          trackGroup.add(gantry);
        };

        buildTrackGeometry(latest.slug);
        activeRebuildTrack = buildTrackGeometry;

        const resizeAll = () => {
          const rect = glCanvas.getBoundingClientRect();
          if (!rect.width || !rect.height) return;
          renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
          renderer.setSize(rect.width, rect.height, false);
          camera.aspect = rect.width / rect.height;
          camera.updateProjectionMatrix();

          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          const hW = Math.round(rect.width * dpr);
          const hH = Math.round(rect.height * dpr);
          if (hudCanvas.width !== hW || hudCanvas.height !== hH) {
            hudCanvas.width = hW;
            hudCanvas.height = hH;
          }
        };
        resizeAll();
        resizeObserver = new ResizeObserver(resizeAll);
        resizeObserver.observe(glCanvas);

        const screenLabels: { x: number; y: number; text: string; bg: string; fg: string }[] = [];
        let simClock = 0;
        let lastTs = performance.now();

        // Zero-allocation scratch math objects for the rAF hot loop
        const scratchPos = new THREE.Vector3();
        const scratchNext = new THREE.Vector3();
        const scratchTargetWorld = new THREE.Vector3();
        const scratchProj = new THREE.Vector3();
        const scratchGhostPos = new THREE.Vector3();
        const scratchGhostNext = new THREE.Vector3();
        const scratchCallout = new THREE.Vector3();
        const scratchCarPos = new THREE.Vector3();
        const scratchCarScale = new THREE.Vector3();
        const scratchCarQuat = new THREE.Quaternion();
        const scratchUpAxis = new THREE.Vector3(0, 1, 0);
        const scratchMat4 = new THREE.Matrix4();
        const scratchHiddenMat4 = new THREE.Matrix4().makeScale(0, 0, 0);
        const scratchColor = new THREE.Color();
        const desiredCamPos = new THREE.Vector3(0, 18, 22);
        const desiredLookTarget = new THREE.Vector3(0, 0.3, 0);
        const smoothCamPos = new THREE.Vector3(0, 18, 22);
        const smoothLookTarget = new THREE.Vector3(0, 0.3, 0);
        let cameraSnapNext = true;
        let stageVisible = true;

        const scheduleNextFrame = () => {
          if (disposed || !stageVisible || document.hidden || rafId !== 0) return;
          lastTs = performance.now();
          rafId = requestAnimationFrame(renderFrame);
        };

        const renderFrame = (now: number) => {
          rafId = 0;
          if (disposed) return;
          const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
          lastTs = now;
          simClock += dt;

          if (latest.autoOrbit && !dragging) {
            yawOffset += dt * 0.25;
          }

          const frame = latest.frame;
          const cars = frame?.cars ?? [];
          const prof = builtProfile;
          const isWet = (frame?.rainfall ?? 0) > 0;
          rainPoints.visible = isWet;
          if (isWet) {
            rainPoints.rotation.y = simClock * 0.15;
          }
          if (roadMatRef) {
            roadMatRef.roughness = isWet ? 0.22 : 0.72;
            roadMatRef.metalness = isWet ? 0.35 : 0.1;
          }

          const leader = cars[0];
          const basePhase = leader
            ? ((((latest.frame?.lap_number ?? 1) * 0.14 + simClock * 0.045) % 1) + 1) % 1
            : 0.08;

          scratchTargetWorld.set(0, 0, 0);
          let hasTarget = false;
          screenLabels.length = 0;

          const count = Math.min(MAX_CARS, cars.length);
          for (let i = 0; i < MAX_CARS; i++) {
            if (i >= count) {
              carChassisInst.setMatrixAt(i, scratchHiddenMat4);
              carWingInst.setMatrixAt(i, scratchHiddenMat4);
              carTailInst.setMatrixAt(i, scratchHiddenMat4);
              carHaloInst.setMatrixAt(i, scratchHiddenMat4);
              continue;
            }
            const c = cars[i];
            const phase = (((basePhase - c.gap_to_leader_s / prof.refLapS) % 1) + 1) % 1;
            const curP = sampleSplineAtPhase(prof, phase);
            const nextP = sampleSplineAtPhase(prof, phase + 0.006);
            toWorldInto(curP, scratchPos);
            toWorldInto(nextP, scratchNext);
            const heading = Math.atan2(scratchNext.x - scratchPos.x, scratchNext.z - scratchPos.z);

            const isTarget = c.driver_number === latest.targetDn;
            const scaleScalar = isTarget ? 1.25 : 0.92;
            scratchCarPos.set(scratchPos.x, scratchPos.y + 0.05, scratchPos.z);
            scratchCarQuat.setFromAxisAngle(scratchUpAxis, heading);
            scratchCarScale.setScalar(scaleScalar);
            scratchMat4.compose(scratchCarPos, scratchCarQuat, scratchCarScale);

            carChassisInst.setMatrixAt(i, scratchMat4);
            carWingInst.setMatrixAt(i, scratchMat4);
            carTailInst.setMatrixAt(i, scratchMat4);
            carHaloInst.setMatrixAt(i, scratchMat4);

            scratchColor.set(getTeamColor(c.team_name));
            carChassisInst.setColorAt(i, scratchColor);
            scratchColor.set(isTarget ? "#27f4d2" : "#ffffff");
            carHaloInst.setColorAt(i, scratchColor);

            if (isTarget) {
              scratchTargetWorld.copy(scratchPos);
              hasTarget = true;
            }

            if (isTarget || i < 4) {
              scratchProj.copy(scratchPos);
              scratchProj.y += 0.55;
              scratchProj.project(camera);
              if (scratchProj.z < 1) {
                screenLabels.push({
                  x: (scratchProj.x * 0.5 + 0.5) * hudCanvas.clientWidth,
                  y: (-scratchProj.y * 0.5 + 0.5) * hudCanvas.clientHeight,
                  text: `P${c.live_position} ${c.driver_code}`,
                  bg: isTarget ? "#0f766e" : "rgba(15, 23, 42, 0.85)",
                  fg: "#f8fafc",
                });
              }
            }
          }
          carChassisInst.instanceMatrix.needsUpdate = true;
          carWingInst.instanceMatrix.needsUpdate = true;
          carTailInst.instanceMatrix.needsUpdate = true;
          carHaloInst.instanceMatrix.needsUpdate = true;
          if (carChassisInst.instanceColor) carChassisInst.instanceColor.needsUpdate = true;
          if (carHaloInst.instanceColor) carHaloInst.instanceColor.needsUpdate = true;

          // Holographic blue pit-rejoin ghost car driven by selected What-If pit lap
          const targetCar = cars.find((c) => c.driver_number === latest.targetDn);
          if (targetCar) {
            const targetPhase =
              (((basePhase - targetCar.gap_to_leader_s / prof.refLapS) % 1) + 1) % 1;
            const pitPenS =
              (prof.pitLossS || 22.0) + Math.min(8.0, Math.max(0.0, latest.delayS * 0.25));
            const ghostPhase = (((targetPhase - pitPenS / prof.refLapS) % 1) + 1) % 1;
            toWorldInto(sampleSplineAtPhase(prof, ghostPhase), scratchGhostPos);
            toWorldInto(sampleSplineAtPhase(prof, ghostPhase + 0.006), scratchGhostNext);
            ghostGroup.visible = true;
            ghostGroup.position.set(scratchGhostPos.x, scratchGhostPos.y + 0.07, scratchGhostPos.z);
            ghostGroup.rotation.y = Math.atan2(
              scratchGhostNext.x - scratchGhostPos.x,
              scratchGhostNext.z - scratchGhostPos.z,
            );

            scratchProj.copy(scratchGhostPos);
            scratchProj.y += 0.72;
            scratchProj.project(camera);
            if (scratchProj.z < 1) {
              const lapTag = latest.pitLap ? `L${latest.pitLap} ` : "";
              screenLabels.push({
                x: (scratchProj.x * 0.5 + 0.5) * hudCanvas.clientWidth,
                y: (-scratchProj.y * 0.5 + 0.5) * hudCanvas.clientHeight,
                text: `${lapTag}REJOIN (~+${pitPenS.toFixed(0)}s)`,
                bg: "rgba(30, 58, 138, 0.92)",
                fg: "#93c5fd",
              });
            }
          } else {
            ghostGroup.visible = false;
          }

          // Exponentially damped camera positioning
          if (latest.camMode === "chase" && hasTarget) {
            const dist = 7.5 / zoomLevel;
            desiredCamPos.set(
              scratchTargetWorld.x + Math.sin(yawOffset) * dist,
              scratchTargetWorld.y + 4.4 / zoomLevel,
              scratchTargetWorld.z + Math.cos(yawOffset) * dist,
            );
            desiredLookTarget.copy(scratchTargetWorld);
          } else {
            const dist = 25.0 / zoomLevel;
            const cy = Math.sin(pitchAngle) * dist;
            const horiz = Math.cos(pitchAngle) * dist;
            desiredCamPos.set(Math.sin(yawOffset) * horiz, cy, Math.cos(yawOffset) * horiz);
            desiredLookTarget.set(0, 0.3, 0);
          }
          if (cameraSnapNext) {
            smoothCamPos.copy(desiredCamPos);
            smoothLookTarget.copy(desiredLookTarget);
            cameraSnapNext = false;
          } else {
            const damp = 1 - Math.exp(-8.5 * dt);
            smoothCamPos.lerp(desiredCamPos, damp);
            smoothLookTarget.lerp(desiredLookTarget, damp);
          }
          camera.position.copy(smoothCamPos);
          camera.lookAt(smoothLookTarget);

          renderer.render(scene, camera);

          // Draw crisp HUD overlay labels
          const hCtx = hudCanvas.getContext("2d");
          if (hCtx) {
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            hCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
            const hw = hudCanvas.clientWidth;
            const hh = hudCanvas.clientHeight;
            hCtx.clearRect(0, 0, hw, hh);
            hCtx.font = "600 11px ui-monospace, SFMono-Regular, Menlo, sans-serif";
            hCtx.textBaseline = "middle";

            for (const lbl of screenLabels) {
              if (lbl.x < 10 || lbl.x > hw - 10 || lbl.y < 14 || lbl.y > hh - 14) continue;
              const tw = hCtx.measureText(lbl.text).width + 10;
              hCtx.fillStyle = lbl.bg;
              hCtx.beginPath();
              hCtx.roundRect(lbl.x - tw * 0.5, lbl.y - 9, tw, 18, 4);
              hCtx.fill();
              hCtx.fillStyle = lbl.fg;
              hCtx.textAlign = "center";
              hCtx.fillText(lbl.text, lbl.x, lbl.y);
            }

            hCtx.textAlign = "center";
            hCtx.fillStyle = latest.isLight
              ? "rgba(51, 65, 85, 0.85)"
              : "rgba(148, 163, 184, 0.82)";
            hCtx.font = "500 10px ui-sans-serif, system-ui, sans-serif";
            for (const c of prof.callouts) {
              toWorldInto(sampleSplineAtPhase(prof, c.idxFrac), scratchCallout);
              scratchCallout.y += 0.35;
              scratchCallout.project(camera);
              if (scratchCallout.z >= 1) continue;
              const cx = (scratchCallout.x * 0.5 + 0.5) * hw;
              const cy = (-scratchCallout.y * 0.5 + 0.5) * hh;
              if (cx > 28 && cx < hw - 28 && cy > 26 && cy < hh - 26) {
                hCtx.fillText(c.label, cx, cy);
              }
            }

            hCtx.textAlign = "left";
            hCtx.fillStyle = latest.isLight
              ? "rgba(17, 22, 31, 0.88)"
              : "rgba(226, 232, 240, 0.86)";
            hCtx.font = "600 11px ui-sans-serif, system-ui, sans-serif";
            hCtx.fillText(
              `${prof.name} | ${prof.lengthKm} | ${isWet ? "Wet Track" : "Dry Grip"}`,
              12,
              18,
            );
            hCtx.fillStyle = latest.isLight ? "#1d4ed8" : "#93c5fd";
            hCtx.fillText("Blue ghost = simulated pit rejoin", 12, hh - 14);
          }

          scheduleNextFrame();
        };

        const io = new IntersectionObserver(
          (entries) => {
            stageVisible = entries.some((entry) => entry.isIntersecting);
            if (stageVisible && !document.hidden) {
              scheduleNextFrame();
            } else if (!stageVisible && rafId !== 0) {
              cancelAnimationFrame(rafId);
              rafId = 0;
            }
          },
          { threshold: 0.05 },
        );
        io.observe(glCanvas);

        const onVisChange = () => {
          if (document.hidden) {
            if (rafId !== 0) {
              cancelAnimationFrame(rafId);
              rafId = 0;
            }
          } else if (stageVisible) {
            scheduleNextFrame();
          }
        };
        document.addEventListener("visibilitychange", onVisChange);

        forceRenderFn = () => {
          syncLatest();
          if (activeRebuildTrack && builtProfile.slug !== latest.slug) {
            activeRebuildTrack(latest.slug);
          }
        };
        // Render frame 0 synchronously so initial visual state is immediately visible
        renderFrame(performance.now());

        activeThreeDestroy = () => {
          if (rafId !== 0) {
            cancelAnimationFrame(rafId);
            rafId = 0;
          }
          io.disconnect();
          document.removeEventListener("visibilitychange", onVisChange);
          disposeObject3DTree(trackGroup);
          disposeObject3DTree(pitGroup);
          disposeObject3DTree(floorGroup);
          disposeObject3DTree(ghostGroup);
          ghostMat.dispose();
          rainGeo.dispose();
          (rainPoints.material as { dispose?: () => void }).dispose?.();
          chassisGeo.dispose();
          chassisMat.dispose();
          wingGeo.dispose();
          wingMat.dispose();
          tailGeo.dispose();
          tailMat.dispose();
          haloGeo.dispose();
          haloMat.dispose();
          carChassisInst.dispose();
          carWingInst.dispose();
          carTailInst.dispose();
          carHaloInst.dispose();
          renderer.dispose();
        };
      } catch {
        if (!disposed) {
          setupFallback2D();
        }
      }
    };

    const onDown = (ev: PointerEvent) => {
      dragging = true;
      lastPtr = { x: ev.clientX, y: ev.clientY };
      glCanvas.setPointerCapture(ev.pointerId);
    };
    const onMove = (ev: PointerEvent) => {
      if (!dragging || !lastPtr) return;
      const dx = ev.clientX - lastPtr.x;
      const dy = ev.clientY - lastPtr.y;
      lastPtr = { x: ev.clientX, y: ev.clientY };
      yawOffset += dx * 0.008;
      pitchAngle = Math.max(0.28, Math.min(1.5, pitchAngle + dy * 0.007));
      if (pitchAngle > 1.38) props.onModeChange?.("top");
      draw2DFallback?.();
    };
    const onUp = () => {
      dragging = false;
      lastPtr = null;
    };
    const onDblClick = () => {
      setCameraPreset("3d");
      props.onModeChange?.("3d");
    };

    glCanvas.addEventListener("pointerdown", onDown);
    glCanvas.addEventListener("pointermove", onMove);
    glCanvas.addEventListener("pointerup", onUp);
    glCanvas.addEventListener("pointercancel", onUp);
    glCanvas.addEventListener("dblclick", onDblClick);

    void initWebGPU();

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      activeThreeDestroy?.();
      glCanvas.removeEventListener("pointerdown", onDown);
      glCanvas.removeEventListener("pointermove", onMove);
      glCanvas.removeEventListener("pointerup", onUp);
      glCanvas.removeEventListener("pointercancel", onUp);
      glCanvas.removeEventListener("dblclick", onDblClick);
    };
  });

  createEffect(
    () => [props.trackSlug, props.camMode] as const,
    ([slug, mode]) => {
      if (mode === "top") {
        yawOffset = 0.0;
        pitchAngle = 1.48;
        zoomLevel = 1.02;
      } else if (mode === "chase") {
        yawOffset = 0.28;
        pitchAngle = 0.48;
        zoomLevel = 1.38;
      } else {
        yawOffset = -0.58;
        pitchAngle = 0.72;
        zoomLevel = 1.0;
      }
      if (slug) {
        forceRenderFn?.();
      }
    },
  );

  createEffect(
    () =>
      [
        props.frame,
        props.targetDriverNumber,
        props.autoOrbit,
        props.rejoinPitLap,
        props.rejoinDelayS,
        props.isLightTheme,
      ] as const,
    () => {
      forceRenderFn?.();
    },
  );

  return (
    <div
      {...stylex.attrs(
        styles.wrapper,
        props.isLightTheme && styles.wrapperLight,
        props.fullBleed && styles.wrapperFullBleed,
      )}
    >
      <canvas
        ref={(el) => {
          glCanvasRef = el;
        }}
        {...stylex.attrs(styles.canvas)}
        aria-label="Interactive 3D track"
      />
      <canvas
        ref={(el) => {
          hudCanvasRef = el;
        }}
        {...stylex.attrs(styles.hudCanvas)}
      />
      {props.fullBleed ? (
        <div {...stylex.attrs(styles.vignette, props.isLightTheme && styles.vignetteLight)} />
      ) : null}
      <div {...stylex.attrs(styles.zoomRow)}>
        <button
          type="button"
          {...stylex.attrs(styles.zoomBtn)}
          title="Zoom in"
          onClick={() => {
            zoomLevel = Math.min(1.85, zoomLevel + 0.14);
            forceRenderFn?.();
          }}
        >
          +
        </button>
        <button
          type="button"
          {...stylex.attrs(styles.zoomBtn)}
          title="Zoom out"
          onClick={() => {
            zoomLevel = Math.max(0.68, zoomLevel - 0.14);
            forceRenderFn?.();
          }}
        >
          -
        </button>
      </div>
      <span
        id="renderer-badge"
        {...stylex.attrs(styles.badge, props.isLightTheme && styles.badgeLight)}
      >
        {rendererLabel()}
      </span>
    </div>
  );
}
