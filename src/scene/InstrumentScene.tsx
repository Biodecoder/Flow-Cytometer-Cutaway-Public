import {
  Component,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Canvas, useFrame, useLoader, useThree } from '@react-three/fiber';
import { Billboard, OrbitControls, useGLTF } from '@react-three/drei';
import type { OrbitControls as OrbitImpl } from 'three-stdlib';
import * as T from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { collectionGeometry, surfaceHeight } from '../engine/collection';
import { distanceBetween, downstreamResistance, epochAt, flowAt, lineCapacity, opticalPower, flightPoint, flowCell, jetFrame, sorterGeometry, type Drop } from '../engine';
import type { Detector, LabEvent, Snapshot } from '../engine';
import { destination, stageIndex, stageNames } from '../trace';

export const assemblies = {
  housing: 'Chassis',
  cover: 'Access cover',
  loader: 'Sample loader',
  fluidics: 'Fluidics manifold',
  flowcell: 'Flow cell',
  excitation: 'Laser bench',
  detection: 'Detection optics',
  electronics: 'Digitizer',
  collection: 'Collection chamber',
};
import { fluidLines, type View, type Preset, type Layers } from './views';
type Pt = [number, number, number];
interface Paths {
  fluidPorts: Record<'filterIn'|'filterOut'|'upstreamTap'|'downstreamTap'|'valveIn'|'valveOut'|'regulator'|'tankAir'|'injection',Pt>;
  sample: Pt[];
  sheath: Pt[];
  excitation: Record<string, Pt[]>;
  detection: Record<Detector, Pt[]>;
  collection: Record<string, Pt[]>;
  fills: Record<string, string>;
}
interface Props {
  jetTime?: number | null;
  jetDrops?: ReadonlyMap<number, Drop>;
  snapshot: Snapshot;
  selected: LabEvent | null;
  time: number;
  playback: boolean;
  channel: Detector;
  view: View;
  hatchOpen: boolean;
  preset: Preset;
  reset: number;
  zoom: number;
  layers: Layers;
  low: boolean;
  reduced: boolean;
  onPart: (part: string) => void;
  onSelect: (id: number) => void;
}
const base = import.meta.env.BASE_URL + 'models/';
const v = (p: Pt) => new T.Vector3(...p);
const clamp = (n: number) => Math.max(0, Math.min(1, n));
const curve = (points: Pt[], smooth = true): T.Curve<T.Vector3> => {
  if (points.length === 2) return new T.LineCurve3(v(points[0]), v(points[1]));
  if (smooth) return new T.CatmullRomCurve3(points.map(v), false, 'centripetal');
  const out = new T.CurvePath<T.Vector3>();
  points.slice(1).forEach((p, i) => out.add(new T.LineCurve3(v(points[i]), v(p))));
  return out;
};
const detectorColors: Record<Detector, string> = {
  FSC: '#1e77d9',
  SSC: '#2986a4',
  V450: '#7146e8',
  V525: '#128e87',
  B530: '#168953',
  B585: '#c47913',
};
const separation: Record<string, Pt> = {
  cover: [0, 4.1, -1.7],
  loader: [-1.7, 0.15, 1.2],
  fluidics: [-1.5, 1, 0],
  flowcell: [0, 1.35, 1.0],
  excitation: [-1.4, 0.7, 1.25],
  detection: [1.45, 0.8, 0.35],
  electronics: [1.0, 1.65, -0.85],
  collection: [0, -0.2, 1.7],
};
const cameras: Record<Preset, { target: Pt; from: Pt; width: number; height: number }> = {
  Overview: { target: [0, 2.65, 0], from: [5.7, 4.5, 15.0], width: 10.6, height: 7.35 },
  'Fluidics bay': { target: [-2.45,3.35,-.31], from: [-4.1,2.5,-7.0], width: 5.15,height:3.90 },
  'Filter section': { target: [-2.65,4.21,-.68], from: [-.85,2.85,-6.6], width:2.05,height:1.34 },
  'Injector section': { target: [-1.65,4.13,.67], from: [-.8,3.45,7.8], width:4.05,height:1.95 },
  'Sample loader': { target: [-2.92, 2.85, 0.65], from: [-2.7, 2.1, 8], width: 3.35, height: 3.75 },
  'Flow cell': { target: [-0.06, 3.56, 0.77], from: [-2.45, 1.7, 7.0], width: 2.25, height: 1.76 },
  'Optical bench': { target: [0.95, 3.68, 0.18], from: [3.0, 4.1, 8.3], width: 6.5, height: 3.3 },
  'Detector section': { target: [2.63, 3.58, -.43], from: [5.4, 6.5, 3.4], width: 1.85, height: 1.02 },
  'Nozzle section': { target: [0, 2.53, 0.8], from: [2.7, 1, 8.2], width: 2.10, height: 1.72 },
  'Side stream': { target: [-.58,2.04,.83], from: [1.0,.45,8], width: 3.5, height: 1.9 },
  'Tube mouth': { target: [-.67,1.52,.93], from: [.02,8,1.25], width: 2.35, height: 1.55 },
  Collection: { target: [0, 2.03, 0.77], from: [1.2, 1.75, 8.8], width: 4.25, height: 2.85 },
};
function CameraRig({
  preset,
  reset,
  zoom,
  view,
}: {
  preset: Preset;
  reset: number;
  zoom: number;
  view: View;
}) {
  const { camera, size } = useThree();
  const controls = useRef<OrbitImpl>(null);
  useLayoutEffect(() => {
    const c = camera as T.OrthographicCamera;
    const p = cameras[preset];
    const exploded = view === 'Exploded' && preset === 'Overview';
    const point = v(p.target);
    if (exploded) point.y += 1.45;
    c.position.copy(point).add(v(p.from));
    c.zoom =
      Math.min(size.width / (exploded ? 15.3 : p.width), size.height / (exploded ? 11.9 : p.height)) *
      zoom;
    c.near = 0.01;
    c.far = 180;
    c.lookAt(point);
    c.updateProjectionMatrix();
    controls.current?.target.copy(point);
    controls.current?.update();
  }, [camera, preset, reset, size.width, size.height, zoom, view]);
  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enableDamping={false}
      minZoom={12}
      maxZoom={800}
      minPolarAngle={0.1}
      maxPolarAngle={Math.PI * 0.65}
      panSpeed={0.7}
      rotateSpeed={0.75}
    />
  );
}
function Lighting({ low }: { low: boolean }) {
  const { scene, gl } = useThree();
  useEffect(() => {
    const pmrem = new T.PMREMGenerator(gl),
      room = new RoomEnvironment(),
      rt = pmrem.fromScene(room, 0.04);
    scene.environment = rt.texture;
    scene.environmentIntensity = 0.61;
    return () => {
      scene.environment = null;
      rt.dispose();
      room.dispose();
      pmrem.dispose();
    };
  }, [scene, gl]);
  return (
    <>
      <hemisphereLight intensity={0.63} color="#fffaf0" groundColor="#9aa9b0" />
      <directionalLight
        position={[-5.5, 8.7, 6.5]}
        intensity={2.15}
        color="#fff4df"
        castShadow={!low}
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-left={-6.7}
        shadow-camera-right={6.7}
        shadow-camera-top={8}
        shadow-camera-bottom={-4.6}
        shadow-camera-far={32}
        shadow-normalBias={0.018}
        shadow-bias={-0.00018}
      />
      <directionalLight position={[6, 4, -5]} intensity={0.8} color="#d8e7fa" />
    </>
  );
}
function Floor() {
  const map = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(40,43,39,.57)');
    g.addColorStop(0.58, 'rgba(45,45,37,.29)');
    g.addColorStop(1, 'rgba(50,51,45,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    return new T.CanvasTexture(c);
  }, []);
  useEffect(() => () => map.dispose(), [map]);
  return (
    <>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.025, 0]}>
        <planeGeometry args={[12.4, 6.2]} />
        <meshBasicMaterial map={map} transparent depthWrite={false} />
      </mesh>
      <mesh receiveShadow rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.032, 0]}>
        <planeGeometry args={[48, 48]} />
        <shadowMaterial opacity={0.15} depthWrite={false} />
      </mesh>
      <gridHelper
        args={[160, 160, '#bebfb6', '#d3d4ca']}
        position={[0, -0.04, 0]}
        material-transparent
        material-opacity={0.22}
      />
    </>
  );
}
function Beam({
  path,
  color,
  radius = 0.018,
  alpha = 0.8,
  smooth = false,
  fraction = 1,
}: {
  path: Pt[];
  color: string;
  radius?: number;
  alpha?: number;
  smooth?: boolean;
  fraction?: number;
}) {
  const geometry = useMemo(
    () => new T.TubeGeometry(curve(path, smooth), Math.max(path.length * 8, 16), radius, 6, false),
    [path, radius, smooth]
  );
  useLayoutEffect(()=>{ const count=geometry.index?.count ?? 0; geometry.setDrawRange(0,Math.floor(count*clamp(fraction)/6)*6); },[geometry,fraction]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry}>
      <meshBasicMaterial
        color={color}
        transparent
        opacity={alpha}
        depthWrite={false}
        toneMapped={false}
      />
    </mesh>
  );
}
function Asset({ data, paths }: { data: Props; paths: Paths }) {
  const { scene: original } = useGLTF(base + 'cytometer.glb');
  const { gl } = useThree();
  const scene = useMemo(() => {
    const copy = original.clone(true);
    copy.traverse((n) => {
      if (n instanceof T.Mesh) {
        const ms = Array.isArray(n.material) ? n.material : [n.material];
        n.castShadow = ms.some((m) => !m.transparent);
        n.receiveShadow = true;
      }
    });
    return copy;
  }, [original]);
  const mechanics = useMemo(
    () =>
      Object.fromEntries(
        [
          'sample_tube',
          'sample_carriage',
          'sample_fill',
          'sample_probe',
          'inspection_hatch',
          'pressure_needle',
          'pinch_shoe',
        ].flatMap((name) => {
          const node = scene.getObjectByName(name);
          return node
            ? [[name, { node, origin: node.position.clone(), rest: node.quaternion.clone() }] as const]
            : [];
        })
      ),
    [scene]
  );
  useLayoutEffect(() => {
    gl.shadowMap.needsUpdate = true;
  }, [scene, gl, data.view, data.low, data.snapshot.sample]);
  useLayoutEffect(() => {
    const section = data.view === 'Cutaway' && ['Flow cell', 'Optical bench', 'Detector section', 'Nozzle section', 'Collection', 'Side stream', 'Tube mouth'].includes(data.preset);
    if (data.preset === 'Tube mouth') {
      for (const name of ['flowcell','excitation','detection']) {
        const node = scene.getObjectByName(name);
        if (node) node.visible = false;
      }
    } else for (const name of ['flowcell','excitation','detection']) {
      const node = scene.getObjectByName(name);
      if (node) node.visible = true;
    }
    const cap = scene.getObjectByName('pmt_cover');
    if (cap) cap.visible = !(section && ['Optical bench','Detector section'].includes(data.preset));
    const objective = scene.getObjectByName('objective_cover');
    if (objective) objective.visible = !(section && ['Flow cell','Optical bench','Detector section'].includes(data.preset));
    const chassis = scene.getObjectByName('chassis');
    const bay = data.view==='Cutaway' && ['Fluidics bay','Filter section','Injector section'].includes(data.preset);
    const detectorCut=section && data.preset==='Detector section';
    if (chassis) chassis.visible=!detectorCut;
    for(const name of ['rear_service_panel','cabinet_roof','left_upright','right_upright']) {
      const panel=scene.getObjectByName(name);
      if(panel) panel.visible=!detectorCut && !(bay && name!=='right_upright');
    }
    const lid=scene.getObjectByName('filter_lid');
    if(lid) lid.visible=!(bay && data.preset==='Filter section');
    for (const name of ['cuvette_window', 'nozzle_front']) {
      const front = scene.getObjectByName(name);
      if (front) front.visible = !section;
    }
    gl.shadowMap.needsUpdate = true;
  }, [scene, gl, data.view, data.preset]);
  const groups = useMemo(
    () =>
      Object.keys(assemblies).flatMap((name) => {
        const node = scene.getObjectByName(name);
        return node
          ? [
              {
                name,
                node,
                home: node.position.clone(),
                from: node.position.clone(),
                target: node.position.clone(),
              },
            ]
          : [];
      }),
    [scene]
  );
  const rack = useMemo(() => ['holder_carriage', ...['T1','T2','T3','T4'].flatMap(t=>['outlet_'+t,'liquid_'+t+'_fill'])].map(name=>{
    const node = scene.getObjectByName(name)!;
    return {node, name, rest:node.position.z};
  }),[scene]);
  useLayoutEffect(()=>{
    for(const {node,name,rest} of rack) {
      node.position.z = rest + (data.snapshot.inlet?.holderDepth ?? 0);
      if(name.startsWith('liquid_')) node.visible=data.snapshot.inlet?.holderDepth === undefined;
    }
  },[rack,data.snapshot.inlet?.holderDepth]);
  const initialized = useRef(false);
  const motion = useRef({ elapsed: 1, hatchFrom: 0, hatchTo: 0 });
  useLayoutEffect(() => {
    const immediate = !initialized.current || data.reduced;
    initialized.current = true;
    for (const part of groups) {
      part.from.copy(part.node.position);
      part.target.copy(part.home);
      if (data.view === 'Exploded' && separation[part.name]) part.target.add(v(separation[part.name]));
      if (data.view === 'Cutaway' && part.name === 'cover') part.target.add(new T.Vector3(-6, 4.2, 1.8));
      if (immediate) part.node.position.copy(part.target);
      part.node.visible = !(data.preset==='Tube mouth' && ['flowcell','excitation','detection'].includes(part.name)) && !(immediate && part.name === 'cover' && data.view === 'Cutaway');
    }
    const hatch = mechanics.inspection_hatch;
    motion.current = {
      elapsed: immediate ? 1 : 0,
      hatchFrom: hatch?.node.rotation.x ?? 0,
      hatchTo: data.hatchOpen ? 1.2 : 0,
    };
    if (hatch && immediate) hatch.node.rotation.x = motion.current.hatchTo;
    gl.shadowMap.needsUpdate = true;
  }, [groups, mechanics, gl, data.view, data.reduced, data.hatchOpen, data.preset]);
  useFrame((_, delta) => {
    const m = motion.current;
    if (m.elapsed >= 1) return;
    m.elapsed = Math.min(1, m.elapsed + delta / 0.42);
    const t = m.elapsed * m.elapsed * (3 - 2 * m.elapsed);
    for (const part of groups) {
      part.node.position.lerpVectors(part.from, part.target, t);
      if (part.name === 'cover' && data.view === 'Cutaway' && m.elapsed === 1) part.node.visible = false;
    }
    const hatch = mechanics.inspection_hatch;
    if (hatch) hatch.node.rotation.x = T.MathUtils.lerp(m.hatchFrom, m.hatchTo, t);
    gl.shadowMap.needsUpdate = true;
  });
  useLayoutEffect(() => {
    for (const name of ['sample_tube', 'sample_carriage', 'sample_fill', 'sample_probe']) {
      const part = mechanics[name];
      if (!part) continue;
      part.node.position.copy(part.origin);
      if (!data.snapshot.sample) part.node.position.y += name === 'sample_probe' ? 0.16 : -0.3;
      if (name === 'sample_tube') part.node.visible = !!data.snapshot.sample;
    }
    const needle = mechanics.pressure_needle;
    if (needle) {
      needle.node.quaternion.copy(needle.rest);
      const advancing = ['running', 'draining'].includes(data.snapshot.status);
      const h=data.snapshot.hydraulics;
      const reading=h ? flowAt(epochAt(h.epochs,data.time),data.time).sheath*downstreamResistance : null;
      needle.node.rotateZ(reading===null ? (data.snapshot.primed ? .12 : 0) + (advancing ? data.snapshot.flowRate/12*.95 : 0) :
        (130-260*reading/16)*Math.PI/180+Math.atan2(.091,.115));
      const shoe=mechanics.pinch_shoe;
      if(shoe && h) shoe.node.position.y=shoe.origin.y-(epochAt(h.epochs,data.time).service==='acquire'?0:.105);
    }
    for (const [key, value] of Object.entries({
      sample: data.snapshot.sampleLevel,
      sheath: data.snapshot.sheathLevel,
      waste: data.snapshot.wasteLevel,
    })) {
      const fill = scene.getObjectByName(paths.fills[key]);
      if (fill) {
        fill.scale.y = Math.max(0.006, value / 100);
        fill.visible = value > 0.02;
      }
    }
    const shell = scene.getObjectByName('sample_vessel');
    if (shell) shell.visible = !!data.snapshot.sample;
  }, [
    scene,
    groups,
    mechanics,
    data.view,
    data.snapshot.sample,
    data.snapshot.sampleLevel,
    data.snapshot.sheathLevel,
    data.snapshot.wasteLevel,
    data.snapshot.status,
    data.snapshot.primed,
    data.time,
    data.snapshot.flowRate,
    paths,
  ]);
  return (
    <primitive
      object={scene}
      onClick={(e: { object: T.Object3D; delta: number; stopPropagation: () => void }) => {
        if (e.delta > 4) return;
        let obj: T.Object3D | null = e.object;
        while (obj && !Object.hasOwn(assemblies, obj.name)) obj = obj.parent;
        if (obj) {
          e.stopPropagation();
          data.onPart(assemblies[obj.name as keyof typeof assemblies]);
        }
      }}
    />
  );
}
function SceneLabel({
  position,
  text,
  kind,
}: {
  position: Pt;
  text: string;
  kind: 'cell-tag' | 'part-tag';
}) {
  const anchor = useRef<T.Group>(null),
    element = useRef<HTMLSpanElement | null>(null);
  const { gl } = useThree();
  const projected = useMemo(() => new T.Vector3(), []);
  useLayoutEffect(() => {
    const parent = gl.domElement.parentElement;
    if (!parent) return;
    const el = document.createElement('span');
    el.className = kind + ' world-label';
    el.textContent = text;
    parent.appendChild(el);
    element.current = el;
    return () => {
      element.current = null;
      el.remove();
    };
  }, [gl, text, kind]);
  useFrame(({ camera, size }) => {
    const el = element.current;
    if (!anchor.current || !el) return;
    anchor.current.getWorldPosition(projected).project(camera);
    el.hidden = Math.abs(projected.x) > 1 || Math.abs(projected.y) > 1 || Math.abs(projected.z) > 1;
    el.style.left = ((projected.x + 1) * size.width) / 2 + 'px';
    el.style.top = ((1 - projected.y) * size.height) / 2 + 'px';
  });
  return <group ref={anchor} position={position} />;
}
function Transport({ data, paths }: { data: Props; paths: Paths }) {
  const group = useRef<T.Group>(null),
    dots = useRef<T.InstancedMesh>(null);
  const violetSpot = useRef<T.Mesh>(null),
    blueSpot = useRef<T.Mesh>(null);
  const shared = useMemo(
    () => ({ matrix: new T.Matrix4(), position: new T.Vector3(), scratch: new T.Vector3() }),
    []
  );
  const routes = useMemo(() => {
    const p = paths.sample;
    return {
      feed: curve(fluidLines(paths).sample.slice(0, 8)),
      focus: curve(p.slice(6, 8)),
      violet: curve(p.slice(7, 9)),
      toNozzle: curve(p.slice(8)),
      toBreak: curve(paths.collection.waste.slice(0, 2)),
      out: Object.fromEntries(
        Object.entries(paths.collection).map(([key, points]) => [key, curve(points.slice(1))])
      ),
    };
  }, [paths]);
  const hydraulics = data.snapshot.hydraulics;
  const flow = hydraulics && flowAt(epochAt(hydraulics.epochs, data.time),data.time);
  const currentRadius = flow ? .35 * Math.sqrt(flow.sample / Math.max(1e-9,flow.sample + flow.sheath)) : undefined;
  const coreWorld =
    0.26 *
    (currentRadius ?? data.selected?.transit?.coreRadius ??
      0.35 *
        Math.sqrt(
          (data.snapshot.inlet?.sampleFlow ?? 3) /
            ((data.snapshot.inlet?.sampleFlow ?? 3) + (data.snapshot.inlet?.sheathFlow ?? 9))
        ));
  function location(e: LabEvent, t: number, out: T.Vector3) {
    let a = e.bornAt,
      b = e.focusAt,
      c: T.Curve<T.Vector3> = routes.feed;
    if (t >= e.chargeAt) {
      a = e.chargeAt;
      b = e.arriveAt;
      if (e.droplet?.fieldScale !== undefined)
        return out.set(...flightPoint(e.droplet, (t - a) / (b - a)));
      c = routes.out[destination(e)] ?? routes.out.waste;
    } else if (t >= (e.nozzleAt ?? e.decisionAt)) {
      a = e.nozzleAt ?? e.decisionAt;
      b = e.chargeAt;
      c = routes.toBreak;
    } else if (t >= e.blueAt) {
      a = e.blueAt;
      b = e.nozzleAt ?? e.decisionAt;
      c = routes.toNozzle;
    } else if (t >= e.violetAt) {
      a = e.violetAt;
      b = e.blueAt;
      c = routes.violet;
    } else if (t >= e.focusAt) {
      a = e.focusAt;
      b = e.violetAt;
      c = routes.focus;
    }
    let fraction=(t-a)/Math.max(.001,b-a);
    const h=data.snapshot.hydraulics;
    if(h && e.transit?.hydraulic && h.epochs.length>1 && t>=a && t<b && t<(e.nozzleAt ?? e.blueAt)) {
      const r2=(e.transit.lateral**2+e.transit.radial**2)/e.transit.coreRadius**2;
      fraction=distanceBetween(h.epochs,a,t,r2)/Math.max(1e-9,distanceBetween(h.epochs,a,b,r2));
    }
    c.getPointAt(clamp(fraction),out);
    if (e.transit && t >= e.focusAt && t <= e.decisionAt) {
      const ramp = Math.min(
        1,
        Math.max(0, (t - e.focusAt) / 0.15),
        Math.max(0, (e.decisionAt - t) / 0.1)
      );
      out.x += e.transit.lateral * flowCell.coreScale * ramp;
      out.z += e.transit.radial * flowCell.coreScale * ramp;
    }
  }
  const synced = useRef(performance.now());
  useLayoutEffect(() => {
    synced.current = performance.now();
  }, [data.time, data.snapshot.time]);
  const visible = useRef<LabEvent[]>([]);
  useFrame(() => {
    const extra =
      !data.reduced && !data.playback && ['running', 'draining'].includes(data.snapshot.status)
        ? Math.min(0.055, (performance.now() - synced.current) / 1000) * data.snapshot.speed
        : 0;
    const mainTime = data.snapshot.time + extra;
    const t = data.time;
    if (data.selected) {
      for (const [ref, hit, enabled, beam] of [
        [violetSpot, data.selected.violetAt, data.snapshot.instrument.lasers.violet, flowCell.violet],
        [blueSpot, data.selected.blueAt, data.snapshot.instrument.lasers.blue, flowCell.blue],
      ] as const) {
        if (!ref.current) continue;
        const elapsed = t - hit;
        ref.current.visible = data.layers.beams && enabled && elapsed >= -1e-7 && elapsed < 0.22;
        if (data.selected.transit?.model === 4) {
          ref.current.position.x = beam.center[0] + data.selected.transit.alignment * flowCell.coreScale;
          ref.current.scale.set(beam.lateralSigma / .14, beam.axialSigma * flowCell.spotMagnification / .14, beam.lateralSigma / .14);
        } else ref.current.scale.setScalar(1 + clamp(elapsed / 0.22) * 0.8);
      }
    }
    const active = data.snapshot.active.filter((e) => e.id !== data.selected?.id).slice(-80);
    visible.current = active;
    if (dots.current) {
      dots.current.count = active.length;
      active.forEach((e, i) => {
        location(e, mainTime, shared.position);
        dots.current!.setMatrixAt(i, shared.matrix.makeTranslation(shared.position));
      });
      dots.current.instanceMatrix.needsUpdate = true;
    }
    if (group.current && data.selected) {
      location(data.selected, data.time, group.current.position);
    }
  });
  return (
    <>
      {['Nozzle section', 'Collection', 'Side stream', 'Tube mouth'].includes(data.preset) &&
        data.selected &&
        data.time >= (data.selected.nozzleAt ?? data.selected.decisionAt) &&
        data.time < data.selected.chargeAt && (
          <mesh
            position={[
              paths.collection.waste[0][0],
              (paths.collection.waste[0][1] + paths.collection.waste[1][1]) / 2,
              paths.collection.waste[0][2],
            ]}
          >
            <cylinderGeometry
              args={[
                0.038,
                Math.max(
                  0.009,
                  (0.06 * (data.selected.chargeAt - data.time)) /
                    Math.max(
                      0.017,
                      data.selected.chargeAt - (data.selected.nozzleAt ?? data.selected.decisionAt)
                    )
                ),
                Math.abs(paths.collection.waste[0][1] - paths.collection.waste[1][1]),
                16,
              ]}
            />
            <meshBasicMaterial color="#67bfce" transparent opacity={0.7} />
          </mesh>
        )}
      {data.preset === 'Flow cell' && (
        <group position={paths.sample[7]}>
          <mesh position={[0, 0.1, 0]}>
            <cylinderGeometry args={[0.13, coreWorld, 0.28, 28, 1, true]} />
            <meshBasicMaterial
              color="#38baca"
              transparent
              opacity={0.21}
              depthWrite={false}
              side={T.DoubleSide}
            />
          </mesh>
          <mesh position={[0, -0.15, 0]}>
            <cylinderGeometry args={[coreWorld, coreWorld, 0.25, 24, 1, true]} />
            <meshBasicMaterial color="#32b4d0" transparent opacity={0.26} depthWrite={false} />
          </mesh>
        </group>
      )}
      <instancedMesh
        ref={dots}
        args={[undefined, undefined, 80]}
        frustumCulled={false}
        onClick={(e) => {
          if (e.instanceId !== undefined) {
            const ev = visible.current[e.instanceId];
            if (ev) {
              e.stopPropagation();
              data.onSelect(ev.id);
            }
          }
        }}
      >
        <sphereGeometry args={[0.048, 8, 6]} />
        <meshBasicMaterial color="#147dd6" toneMapped={false} />
      </instancedMesh>
      {data.selected && (
        <>
          <mesh ref={violetSpot} position={paths.sample[7]} visible={false}>
            <sphereGeometry args={[0.14, 16, 12]} />
            <meshBasicMaterial
              transparent
              opacity={0.38}
              depthWrite={false}
              color="#a888ff"
              toneMapped={false}
            />
          </mesh>
          <mesh ref={blueSpot} position={paths.sample[8]} visible={false}>
            <sphereGeometry args={[0.14, 16, 12]} />
            <meshBasicMaterial
              transparent
              opacity={0.38}
              depthWrite={false}
              color="#65d3ff"
              toneMapped={false}
            />
          </mesh>
        </>
      )}
      {data.selected?.addressedDrop && data.selected.droplet &&
        data.selected.addressedDrop.id !== data.selected.droplet.id &&
        data.time >= data.selected.chargeAt && (
          <AddressedDrop drop={data.selected.addressedDrop} time={data.time} />
        )}
      {data.selected && (
        <group ref={group}>
          {data.selected.droplet && data.time >= data.selected.chargeAt && (
            <group>
              <mesh>
                <sphereGeometry args={[0.13, 20, 16]} />
                <meshStandardMaterial
                  color="#8bd6e9"
                  transparent
                  opacity={0.35}
                  depthWrite={false}
                  roughness={0.22}
                />
              </mesh>
              {data.selected.droplet.occupants
                .filter((id) => id !== data.selected!.id)
                .slice(0, 6)
                .map((id, i) => (
                  <mesh
                    key={id}
                    position={[Math.cos(i) * 0.063, 0.015, Math.sin(i) * 0.062]}
                    renderOrder={13}
                  >
                    <sphereGeometry args={[0.033, 10, 8]} />
                    <meshBasicMaterial color="#2374b5" depthTest={false} />
                  </mesh>
                ))}
            </group>
          )}
          <mesh renderOrder={12}>
            <sphereGeometry
              args={[
                data.selected.droplet && data.time >= data.selected.chargeAt ? 0.049 :
                  data.preset === 'Flow cell' && data.selected.transit?.model === 4 ?
                    data.selected.transit.diameter * flowCell.beadDiameter * flowCell.spotMagnification / 2 : 0.07,
                16,
                10,
              ]}
            />
            <meshBasicMaterial
              color="#ffb22d"
              transparent
              opacity={1}
              depthTest={false}
              toneMapped={false}
            />
          </mesh>
          <SceneLabel
            position={[0, 0.22, 0]}
            text={
              'Cell ' +
              data.selected.id +
              (data.selected.droplet && data.time >= data.selected.chargeAt
                ? ' · D' + data.selected.droplet.id
                : '')
            }
            kind="cell-tag"
          />
        </group>
      )}
    </>
  );
}
function AddressedDrop({ drop, time }: { drop: Drop; time: number }) {
  const released = time >= drop.breakAt;
  const position = flightPoint(drop, (time - drop.breakAt) / (drop.landAt - drop.breakAt));
  if (!released) position[1] += Math.min(0.22, (drop.breakAt - time) * 1.1);
  return <group position={position}>
    <mesh><sphereGeometry args={[0.088, 20, 16]} />
      <meshStandardMaterial color="#77bfdf" roughness={0.18} transparent opacity={0.55} depthWrite={false} />
    </mesh>
    {drop.occupants.slice(0, 6).map((id, i) => <mesh key={id} position={[(i % 3 - 1) * 0.026, Math.floor(i / 3) * 0.03, 0.04]}>
      <sphereGeometry args={[0.025, 10, 8]} /><meshBasicMaterial color="#275580" /></mesh>)}
    <SceneLabel position={[0.39, -0.11, 0]} kind="part-tag" text={'D' + drop.id + (released ? ' · q ' + drop.charge : ' · scheduled')} />
  </group>;
}
function FlightTrail({ drop }: { drop: Drop }) {
  const path = useMemo(() => Array.from({ length: 25 }, (_, i) => flightPoint(drop, i / 24)),
    [drop.charge, drop.fieldScale, drop.breakAt, drop.landAt]);
  return <Beam path={path} color="#bf852b" alpha={0.64} radius={0.012} smooth />;
}
const labelPoints: [string, Pt][] = [
  ['Sample loader', [-3.2, 3.55, 1.1]],
  ['Flow cell', [0, 4.07, 0.9]],
  ['Detector bank', [2.4, 4.12, -0.2]],
  ['Collection', [0.2, 1.05, 1.5]],
];
const noDrops = new Map<number, Drop>();
function CollectionSurfaces({data}:{data:Props}) {
  const depth=data.snapshot.inlet?.holderDepth;
  const time=data.jetTime ?? data.time;
  if(depth === undefined) return null;
  const volume={T1:0,T2:0,T3:0,T4:0};
  if(time >= data.snapshot.time) Object.assign(volume,data.snapshot.hydraulics?.outlets);
  else for(const d of data.jetDrops?.values() ?? []) {
    const outlet=d.arrival?.outlet;
    if(outlet && outlet!=='waste' && outlet!=='miss' && d.landAt<=time) volume[outlet]+=d.volume ?? 0;
  }
  for(const d of data.snapshot.testSort ?? []) {
    if(d.outlet && d.outlet!=='waste' && d.outlet!=='miss') volume[d.outlet]+=d.volume ?? 0;
  }
  const {bottom,shoulder,baseRadius,liquidRadius}=collectionGeometry;
  return <group position={data.view === 'Exploded' ? separation.collection : [0,0,0]}>{(['T1','T2','T3','T4'] as const).map((tube,i)=>{
    const top=surfaceHeight(collectionGeometry.startingVolume+volume[tube]);
    const taper=Math.min(top,shoulder);
    const radius=baseRadius+(liquidRadius-baseRadius)*(taper-bottom)/(shoulder-bottom);
    const points=[new T.Vector2(0,bottom),new T.Vector2(baseRadius,bottom),new T.Vector2(radius,taper)];
    if(top>shoulder) points.push(new T.Vector2(radius,top));
    points.push(new T.Vector2(0,top));
    return <mesh key={tube} position={[[ -2,-1,1,2 ][i]*sorterGeometry.tubePitch,0,sorterGeometry.jetZ+depth]}>
      <latheGeometry args={[points,32]}/><meshStandardMaterial color="#4dacc0" transparent opacity={.72} side={T.DoubleSide}/>
    </mesh>;
  })}</group>;
}
function JetTrain({ data }: { data: Props }) {
  const jet = data.snapshot.jet!;
  const frame = jetFrame(Math.min(data.jetTime ?? data.time, data.snapshot.time), jet, data.jetDrops ?? noDrops, data.snapshot.jetHistory, data.snapshot.hydraulics?.epochs);
  const { jetZ } = sorterGeometry;
  const breakY = frame.current.breakY ?? sorterGeometry.breakY;
  const tip = 2.8;
  const profile = Array.from({length: 25}, (_, i) => {
    const h = i / 24;
    const wave = (1 + Math.cos(2 * Math.PI * ((tip - breakY) * h / frame.spacing + frame.phase))) / 2;
    const amplitude = frame.current.drive === undefined ? 1-h : Math.exp(-h*(tip-breakY)/.095);
    return new T.Vector2(.031 + amplitude * (.026 - .055 * wave), (tip-breakY) * h);
  });
  return <group>
    {frame.current.drive !== undefined && <mesh position={[0,tip+.03,jetZ]} rotation={[Math.PI/2,0,0]}><torusGeometry args={[.095,.018,12,32]}/><meshStandardMaterial color="#73878a" metalness={.74} roughness={.28}/></mesh>}
    {frame.current.drive !== undefined && [-1,1].map(side=><group key={side} position={[side*.36,2.54,jetZ]} rotation={[0,0,side*Math.PI/2]}>
      <mesh position={[0,-.06,0]}><boxGeometry args={[.18,.12,.17]}/><meshStandardMaterial color="#35424a" metalness={.6} roughness={.3}/></mesh>
      <mesh><cylinderGeometry args={[.077,.084,.08,24]}/><meshStandardMaterial color="#85939a" metalness={.8} roughness={.24}/></mesh>
      <mesh position={[0,.045,0]} rotation={[Math.PI/2,0,0]}><torusGeometry args={[.063,.008,8,32]}/><meshStandardMaterial color="#253435"/></mesh>
      <mesh position={[0,.047,0]}><cylinderGeometry args={[.056,.058,.014,24]}/><meshStandardMaterial color={side<0?'#a5e2e2':'#314962'} roughness={.13}/></mesh>
    </group>)}
    <mesh position={[0,breakY,jetZ]}><latheGeometry args={[profile, data.low ? 10 : 20]}/>
      <meshStandardMaterial color="#76cad7" transparent opacity={.75} roughness={.2} side={T.DoubleSide} /></mesh>
    {data.selected?.droplet && ['Collection','Tube mouth','Side stream'].includes(data.preset) &&
      Math.abs((data.jetTime ?? data.time)-data.selected.droplet.landAt)<.00001 &&
      <group position={flightPoint(data.selected.droplet,1)}>
        <Billboard><mesh renderOrder={11}><circleGeometry args={[.013,24]}/><meshBasicMaterial color="#ff9100" toneMapped={false} depthTest={false}/></mesh></Billboard>
        <mesh rotation={[-Math.PI/2,0,0]} renderOrder={10}>
        <ringGeometry args={[.042,.054,32]}/><meshBasicMaterial color="#fd9c1d" side={T.DoubleSide} depthTest={false}/>
      </mesh></group>}
    {frame.drops.map(d => <group key={d.id} position={[d.x, d.y, jetZ]}>
      {data.preset === 'Nozzle section' && d.id === frame.latestId && frame.current.drive !== undefined &&
        <Billboard><mesh renderOrder={9}><ringGeometry args={[d.radius*1.32,d.radius*1.42,40]}/><meshBasicMaterial color={frame.current.held?'#bc671e':'#226961'} side={T.DoubleSide} depthTest={false}/></mesh></Billboard>}
      <mesh scale={[1, 1.08, 1]}><sphereGeometry args={[d.radius, 14, 10]}/>
        <meshStandardMaterial color={d.charge ? '#96c1f5' : '#93ccd3'} transparent opacity={.65} roughness={.2}/></mesh>
      {d.occupants.slice(0,6).map((id,i,ids) => <mesh key={id} position={[(i-(ids.length-1)/2)*.019,0,.026]} renderOrder={8}>
        <sphereGeometry args={[.013,10,8]}/><meshBasicMaterial color={id===data.selected?.id ? '#ffb231' : '#2374b5'} depthTest={false}/></mesh>)}
    </group>)}
  </group>;
}
function OpticalSection({ data, paths }: { data: Props; paths: Paths }) {
  const optics = data.snapshot.instrument;
  const window = optics.cartridge ?? '530/24';
  const blue = data.selected?.ideal;
  const power = opticalPower(blue?.B530 ?? 1, blue?.B585 ?? 0, window);
  const incident = Math.max(.0001, power.short + power.long);
  const brightness = (power: number) => Math.sqrt(power / incident);
  const selected = data.channel === 'B530' || data.preset === 'Detector section';
  const branch = paths.detection.B530;
  return <>
    {selected && data.layers.emission && optics.lasers.blue && <>
      <Beam path={branch.slice(0,4)} color="#52b69c" radius={.014} alpha={brightness(power.short+power.long)}/>
      <Beam path={branch.slice(3,5)} color="#52b69c" radius={.014} alpha={brightness(power.short)}/>
      <Beam path={branch.slice(4)} color="#76df99" radius={.015} alpha={brightness(power.filtered*(optics.transmission?.B530 ?? 1))}/>
      <Beam path={[branch[3],paths.detection.B585[3]]} color="#db995a" radius={.009} alpha={brightness(power.long)}/>
    </>}
    {data.preset === 'Detector section' && <>
      <SceneLabel position={[2.53,3.74,.04]} text="Dichroic" kind="part-tag"/>
      <SceneLabel position={[2.88,3.56,-.20]} text={window + ' nm'} kind="part-tag"/>
      <SceneLabel position={[2.41,3.59,-.43]} text="Photocathode" kind="part-tag"/>
      <SceneLabel position={[2.68,3.52,-.89]} text="Dynodes" kind="part-tag"/>
    </>}
  </>;
}
function World({ data }: { data: Props }) {
  const raw = useLoader(T.FileLoader, base + 'paths.json') as string;
  const paths = useMemo(() => JSON.parse(raw) as Paths, [raw]);
  const ports=paths.fluidPorts;
  const {sample: sampleLine, sheath: supply} = useMemo(()=>fluidLines(paths),[paths]);
  const h=data.snapshot.hydraulics;
  const filled=h?h.filled/lineCapacity:1;
  const servicing=h && epochAt(h.epochs,data.time).service!=='acquire';
  const bay=['Fluidics bay','Filter section','Injector section'].includes(data.preset);
  return (
    <>
      <CollectionSurfaces data={data}/>
          <Asset data={data} paths={paths} />
      {data.view === 'Cutaway' && (
        <>
          {data.layers.fluid && (
            <>
              <Beam path={sampleLine} radius={0.026} color="#42b9e1" alpha={0.95} fraction={servicing?0:1} smooth />
              <Beam path={supply} radius={bay ? .035 : .018} color="#6bb8bb" fraction={filled} smooth />
            </>
          )}
          {bay && data.layers.labels && (data.preset==='Filter section' ? <><SceneLabel position={ports.upstreamTap} text="Before filter" kind="part-tag"/><SceneLabel position={ports.downstreamTap} text="After filter" kind="part-tag"/></> : data.preset==='Injector section' ? <><SceneLabel position={ports.valveIn} text="Pinch valve" kind="part-tag"/><SceneLabel position={[0,3.94,.8]} text="Injector" kind="part-tag"/></> : <><SceneLabel position={ports.regulator} text="Air regulator" kind="part-tag"/><SceneLabel position={ports.filterOut} text="Sheath filter" kind="part-tag"/></>)}
          {data.layers.beams && (
            <>
              {data.snapshot.instrument.lasers.violet && (
                <Beam path={paths.excitation['405']} radius={0.024} color="#7952ff" />
              )}
              {data.snapshot.instrument.lasers.blue && (
                <Beam path={paths.excitation['488']} radius={0.024} color="#138adb" />
              )}
            </>
          )}
          {data.layers.emission && (data.channel !== 'B530' || !data.snapshot.instrument.cartridge) && data.preset !== 'Detector section' && (
            <Beam
              path={paths.detection[data.channel]}
              color={detectorColors[data.channel]}
              radius={0.023}
            />
          )}
          {data.selected?.record && data.time >= data.selected.chargeAt && data.layers.fluid && (
            data.selected.droplet?.fieldScale !== undefined ? <FlightTrail drop={data.selected.droplet} /> : <Beam
              path={paths.collection[destination(data.selected)]}
              color="#db9d32"
              alpha={0.6}
              radius={0.012}
              smooth
            />
          )}
          {data.layers.fluid && data.selected?.addressedDrop && data.selected.addressedDrop.id !== data.selected.droplet?.id &&
            data.time >= data.selected.addressedDrop.breakAt && <FlightTrail drop={data.selected.addressedDrop} />}
          {data.preset === 'Nozzle section' && <>
            <SceneLabel position={[0.42, 3.15, 0.84]} text="Piezo collar" kind="part-tag" />
            <SceneLabel position={[-0.50, 3.01, 0.84]} text="Charge contact" kind="part-tag" />
            <SceneLabel position={[0.13, 2.73, 0.84]} text="Nozzle bore" kind="part-tag" />
          </>}
          {data.snapshot.instrument.cartridge && <OpticalSection data={data} paths={paths}/>}
          {data.preset === 'Flow cell' && data.layers.beams && (['violet','blue'] as const).map(k => {
            const beam = flowCell[k];
            return data.snapshot.instrument.lasers[k] && <mesh key={k} position={[
              beam.center[0] + (data.selected?.transit?.alignment ?? data.snapshot.inlet.alignment)*flowCell.coreScale,
              beam.center[1],beam.center[2]
            ]} scale={[beam.lateralSigma, beam.axialSigma*flowCell.spotMagnification, beam.lateralSigma]}>
              <sphereGeometry args={[1,24,12]}/><meshBasicMaterial color={k==='blue'?'#199df3':'#ae79f3'} transparent opacity={.40} depthWrite={false}/>
            </mesh>;
          })}
          {(data.preset === 'Nozzle section' || ['Collection','Side stream','Tube mouth'].includes(data.preset) && data.snapshot.jet?.drive !== undefined) && data.snapshot.jet ? <JetTrain data={data}/> : <Transport data={data} paths={paths}/>}
          {data.layers.labels && !bay &&
            labelPoints.map(([text, pt]) => (
              <SceneLabel key={text} position={pt} text={text} kind="part-tag" />
            ))}
        </>
      )}
    </>
  );
}
class SceneBoundary extends Component<
  { onError: () => void; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onError();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}
function ContextWatch({ onLost }: { onLost: () => void }) {
  const { gl } = useThree();
  useEffect(() => {
    const c = gl.domElement;
    const handler = (e: Event) => {
      e.preventDefault();
      onLost();
    };
    c.addEventListener('webglcontextlost', handler);
    return () => c.removeEventListener('webglcontextlost', handler);
  }, [gl, onLost]);
  return null;
}
export function InstrumentScene(data: Props) {
  const [failed, setFailed] = useState(false);
  if (failed)
    return (
      <div className="process-fallback">
        <h3>Instrument process diagram</h3>
        <p>3D rendering is unavailable. Acquisition and event tracing are active.</p>
        {data.snapshot.instrument.cartridge && <p>405 nm and 488 nm beams → side-collection objective → dichroic →
          {' '}{data.snapshot.instrument.cartridge} nm bandpass → B530 photocathode and dynodes.</p>}
        {data.snapshot.hydraulics && <p>Sheath tank → filter → cuvette. Sample chamber → pinch valve → injector. The pressure taps sit on either side of the sheath filter.</p>}
        <ol>
          {stageNames.map((n, i) => (
            <li
              key={n}
              aria-current={
                data.selected && stageIndex(data.selected, data.time) === i ? 'step' : undefined
              }
            >
              {n}
            </li>
          ))}
        </ol>
        <button onClick={() => setFailed(false)}>Retry 3D view</button>
      </div>
    );
  return (
    <SceneBoundary onError={() => setFailed(true)}>
      <Canvas
        orthographic
        shadows={data.low ? false : 'soft'}
        dpr={data.low ? 1 : [1, 1.5]}
        gl={{ antialias: !data.low, alpha: true, powerPreference: 'high-performance' }}
        camera={{ position: [7, 8, 14], near: 0.01, far: 180, zoom: 55 }}
        onCreated={({ gl }) => {
          gl.toneMapping = T.ACESFilmicToneMapping;
          gl.toneMappingExposure = 0.95;
          gl.shadowMap.autoUpdate = false;
          gl.shadowMap.needsUpdate = true;
          gl.setClearColor(0x000000, 0);
        }}
        fallback={<p>Interactive three-dimensional cutaway. Follow one cell describes the selected particle at each stage.</p>}
      >
        <ContextWatch onLost={() => setFailed(true)} />
        <Lighting low={data.low} />
        <Floor />
        <CameraRig preset={data.preset} reset={data.reset} zoom={data.zoom} view={data.view} />
        <Suspense fallback={null}>
          <World data={data} />
        </Suspense>
      </Canvas>
    </SceneBoundary>
  );
}
