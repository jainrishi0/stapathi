import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Maximize2, RotateCcw, X } from 'lucide-react';
import { computeStaircaseSpec, tessellateArcWall } from '../engine/parametricCadEngine';
import { FloorPlan, FurnitureBlock, RoomOpening, StaircaseEntity } from '../types/vastu';

interface CadInline3DPreviewProps {
  floor: FloorPlan;
  onClose: () => void;
  onOpenFull3D?: () => void;
}

const FRAME_HEX: Record<string, string> = {
  teak: '#7A4F2B',
  walnut: '#4B3425',
  matte_black: '#242926',
  champagne_brass: '#B08D44',
  white_upvc: '#E8E6DF',
};

function createCustomFurnitureMesh(item: FurnitureBlock): THREE.Object3D {
  const h = Math.max(0.5, item.heightFt || 2.5);
  const mat = new THREE.MeshStandardMaterial({
    color: item.colorHex || '#8D6E49',
    roughness: 0.62,
    metalness: 0.08,
  });
  const shapeType = item.shape || 'rect';
  let geom: THREE.BufferGeometry;

  if (shapeType === 'circle') {
    geom = new THREE.CylinderGeometry(
      Math.max(0.4, item.width / 2),
      Math.max(0.4, item.width / 2),
      h,
      24
    );
    geom.scale(1, 1, Math.max(0.4, item.depth / Math.max(0.5, item.width)));
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.y = h / 2;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  const shape = new THREE.Shape();
  const hw = item.width / 2;
  const hd = item.depth / 2;
  if (shapeType === 'l_shape') {
    shape.moveTo(-hw, -hd);
    shape.lineTo(hw, -hd);
    shape.lineTo(hw, -hd + item.depth * 0.45);
    shape.lineTo(-hw + item.width * 0.42, -hd + item.depth * 0.45);
    shape.lineTo(-hw + item.width * 0.42, hd);
    shape.lineTo(-hw, hd);
    shape.closePath();
  } else if (shapeType === 'rounded') {
    const r = Math.min(0.45, hw * 0.25, hd * 0.25);
    shape.moveTo(-hw + r, -hd);
    shape.lineTo(hw - r, -hd);
    shape.quadraticCurveTo(hw, -hd, hw, -hd + r);
    shape.lineTo(hw, hd - r);
    shape.quadraticCurveTo(hw, hd, hw - r, hd);
    shape.lineTo(-hw + r, hd);
    shape.quadraticCurveTo(-hw, hd, -hw, hd - r);
    shape.lineTo(-hw, -hd + r);
    shape.quadraticCurveTo(-hw, -hd, -hw + r, -hd);
  } else if (shapeType === 'polygon') {
    const c = Math.min(hw, hd) * 0.3;
    shape.moveTo(-hw + c, -hd);
    shape.lineTo(hw - c, -hd);
    shape.lineTo(hw, 0);
    shape.lineTo(hw - c, hd);
    shape.lineTo(-hw + c, hd);
    shape.lineTo(-hw, 0);
    shape.closePath();
  } else {
    shape.moveTo(-hw, -hd);
    shape.lineTo(hw, -hd);
    shape.lineTo(hw, hd);
    shape.lineTo(-hw, hd);
    shape.closePath();
  }
  geom = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 2 });
  geom.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geom, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function createStaircaseGroup(st: StaircaseEntity, toX: (v: number) => number, toZ: (v: number) => number): THREE.Group {
  const g = new THREE.Group();
  const spec = computeStaircaseSpec(st);
  const stepMat = new THREE.MeshStandardMaterial({ color: '#D6CBB8', roughness: 0.72 });
  const railMat = new THREE.MeshStandardMaterial({ color: '#B08D44', metalness: 0.65, roughness: 0.32 });
  const riserFt = spec.actualRiserIn / 12;
  const treadFt = (st.treadIn || 10.5) / 12;
  const w = Math.max(2.75, st.widthFt || 3.5);
  const steps = Math.min(28, spec.treadCount);

  if (st.kind === 'spiral') {
    const r = Math.max(2.5, spec.footprintWidthFt / 2);
    for (let i = 0; i < steps; i++) {
      const sign = st.turnDir === 'clockwise' ? -1 : 1;
      const angle = sign * (i / steps) * Math.PI * 1.85;
      const box = new THREE.Mesh(new THREE.BoxGeometry(r * 0.85, riserFt, 0.9), stepMat);
      box.position.set(Math.cos(angle) * r * 0.45, (i + 0.5) * riserFt, Math.sin(angle) * r * 0.45);
      box.rotation.y = -angle;
      g.add(box);
    }
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, st.totalRiseFt, 16), railMat);
    pole.position.set(0, st.totalRiseFt / 2, 0);
    g.add(pole);
  } else {
    const half = Math.ceil(steps / 2);
    for (let i = 0; i < steps; i++) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(treadFt * 1.02, riserFt, w), stepMat);
      if (st.kind === 'straight') {
        box.position.set(i * treadFt, (i + 0.5) * riserFt, 0);
      } else if (st.kind === 'l_shape') {
        if (i < half) {
          box.position.set(i * treadFt, (i + 0.5) * riserFt, 0);
        } else {
          const j = i - half;
          box.rotation.y = Math.PI / 2;
          const dir = st.turnDir === 'clockwise' ? 1 : -1;
          box.position.set(half * treadFt, (i + 0.5) * riserFt, dir * (w / 2 + j * treadFt));
        }
      } else {
        // u_shape
        if (i < half) {
          box.position.set(i * treadFt, (i + 0.5) * riserFt, 0);
        } else {
          const j = i - half;
          const dir = st.turnDir === 'clockwise' ? 1 : -1;
          box.position.set((half - 1 - j) * treadFt, (i + 0.5) * riserFt, dir * (w + 0.4));
        }
      }
      box.castShadow = true;
      box.receiveShadow = true;
      g.add(box);
    }
  }

  g.position.set(toX(st.x + spec.footprintWidthFt / 2), 0.18, toZ(st.y + spec.footprintDepthFt / 2));
  g.rotation.y = -((st.rotationDeg || 0) * Math.PI) / 180;
  return g;
}

function createWallWithOptionalArchMesh(
  len: number,
  height: number,
  thick: number,
  ops: RoomOpening[],
  mat: THREE.Material
): THREE.Group {
  const grp = new THREE.Group();
  const shape = new THREE.Shape();
  shape.moveTo(-len / 2, 0);
  shape.lineTo(len / 2, 0);
  shape.lineTo(len / 2, height);
  shape.lineTo(-len / 2, height);
  shape.closePath();

  const frameGroup = new THREE.Group();
  for (const op of ops) {
    const cx = Math.max(-len / 2 + 1, Math.min(len / 2 - 1, op.offsetFt - len / 2));
    const ow = Math.min(len - 0.6, Math.max(1.2, op.widthFt));
    const oh = Math.min(height - 0.4, op.heightFt || (op.kind === 'door' ? 7 : 4.5));
    const sill = op.kind === 'window' ? Math.min(height - oh - 0.2, op.sillHeightFt ?? 3) : 0;
    const x0 = cx - ow / 2;
    const x1 = cx + ow / 2;
    if (x0 <= -len / 2 + 0.1 || x1 >= len / 2 - 0.1) continue;

    const hole = new THREE.Path();
    if (op.leafStyle === 'arch') {
      const r = Math.min(ow / 2, oh * 0.45);
      const springY = sill + oh - r;
      hole.moveTo(x0, sill);
      hole.lineTo(x1, sill);
      hole.lineTo(x1, springY);
      hole.absarc(cx, springY, r, 0, Math.PI, false);
      hole.lineTo(x0, sill);
    } else {
      hole.moveTo(x0, sill);
      hole.lineTo(x1, sill);
      hole.lineTo(x1, sill + oh);
      hole.lineTo(x0, sill + oh);
      hole.closePath();
    }
    shape.holes.push(hole);

    // Thin brass/wood trim frame
    const fColor = FRAME_HEX[op.frameFinish || 'teak'] || '#7A4F2B';
    const fMat = new THREE.MeshStandardMaterial({ color: fColor, roughness: 0.45, metalness: op.frameFinish === 'champagne_brass' ? 0.6 : 0.1 });
    const jambL = new THREE.Mesh(new THREE.BoxGeometry(0.14, oh, thick + 0.08), fMat);
    jambL.position.set(x0, sill + oh / 2, 0);
    const jambR = new THREE.Mesh(new THREE.BoxGeometry(0.14, oh, thick + 0.08), fMat);
    jambR.position.set(x1, sill + oh / 2, 0);
    frameGroup.add(jambL, jambR);
    if (op.kind === 'window') {
      const glass = new THREE.Mesh(
        new THREE.BoxGeometry(ow, oh, 0.06),
        new THREE.MeshPhysicalMaterial({ color: '#CBE4E8', transparent: true, opacity: 0.42, roughness: 0.08 })
      );
      glass.position.set(cx, sill + oh / 2, 0);
      frameGroup.add(glass);
    }
  }

  const geom = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false });
  geom.translate(0, 0, -thick / 2);
  const mesh = new THREE.Mesh(geom, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  grp.add(mesh, frameGroup);
  return grp;
}

export const CadInline3DPreview: React.FC<CadInline3DPreviewProps> = ({
  floor,
  onClose,
  onOpenFull3D,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);

  const resetCam = () => {
    const span = Math.max(floor.widthFt, floor.heightFt, 30);
    if (cameraRef.current && controlsRef.current) {
      cameraRef.current.position.set(span * 0.65, span * 0.72, span * 0.78);
      controlsRef.current.target.set(0, 2.5, 0);
      controlsRef.current.update();
    }
  };

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const width = el.clientWidth || 380;
    const height = el.clientHeight || 360;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#EFEBE1');

    const span = Math.max(floor.widthFt, floor.heightFt, 30);
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.2, 600);
    camera.position.set(span * 0.65, span * 0.72, span * 0.78);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'default' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    el.innerHTML = '';
    el.appendChild(renderer.domElement);

    const handleLost = (e: Event) => { e.preventDefault(); setContextLost(true); };
    const handleRestored = () => setContextLost(false);
    renderer.domElement.addEventListener('webglcontextlost', handleLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleRestored);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI / 2 - 0.05;
    controls.target.set(0, 2.5, 0);
    controlsRef.current = controls;

    // Studio Lighting
    scene.add(new THREE.HemisphereLight('#FFFDF7', '#5E6862', 1.15));
    const keyLight = new THREE.DirectionalLight('#FFF3DC', 1.35);
    keyLight.position.set(span * 0.8, span * 1.1, span * 0.5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    scene.add(keyLight);

    const toX = (ft: number) => ft - floor.widthFt / 2;
    const toZ = (ft: number) => ft - floor.heightFt / 2;

    // Base Drafting Slab
    const slab = new THREE.Mesh(
      new THREE.BoxGeometry(floor.widthFt + 4, 0.25, floor.heightFt + 4),
      new THREE.MeshStandardMaterial({ color: '#DED8C8', roughness: 0.9 })
    );
    slab.position.y = 0;
    slab.receiveShadow = true;
    scene.add(slab);

    const wallMat = new THREE.MeshStandardMaterial({ color: '#FAF8F2', roughness: 0.85 });
    const curveMat = new THREE.MeshStandardMaterial({ color: '#F3EFE4', roughness: 0.78 });
    const wallH = 8.0;

    // Rooms, arched/standard openings, and custom furniture
    for (const r of floor.rooms || []) {
      const fMat = new THREE.MeshStandardMaterial({
        color: r.wallColourHex || '#F1ECE0',
        roughness: 0.82,
      });
      const floorTile = new THREE.Mesh(new THREE.BoxGeometry(r.width, 0.14, r.height), fMat);
      floorTile.position.set(toX(r.x + r.width / 2), 0.18, toZ(r.y + r.height / 2));
      floorTile.receiveShadow = true;
      scene.add(floorTile);

      const opsByWall = (w: 'N' | 'E' | 'S' | 'W') => (r.openings || []).filter((o) => o.wall === w);
      const wt = 0.42;
      const wallN = createWallWithOptionalArchMesh(r.width, wallH, wt, opsByWall('N'), wallMat);
      wallN.position.set(toX(r.x + r.width / 2), 0.22, toZ(r.y));
      const wallS = createWallWithOptionalArchMesh(r.width, wallH, wt, opsByWall('S'), wallMat);
      wallS.position.set(toX(r.x + r.width / 2), 0.22, toZ(r.y + r.height));
      const wallW = createWallWithOptionalArchMesh(r.height, wallH, wt, opsByWall('W'), wallMat);
      wallW.position.set(toX(r.x), 0.22, toZ(r.y + r.height / 2));
      wallW.rotation.y = Math.PI / 2;
      const wallE = createWallWithOptionalArchMesh(r.height, wallH, wt, opsByWall('E'), wallMat);
      wallE.position.set(toX(r.x + r.width), 0.22, toZ(r.y + r.height / 2));
      wallE.rotation.y = Math.PI / 2;
      scene.add(wallN, wallS, wallW, wallE);

      for (const f of r.furniture || []) {
        const mesh = createCustomFurnitureMesh(f);
        mesh.position.set(
          toX(r.x + f.x + f.width / 2),
          0.25,
          toZ(r.y + f.y + f.depth / 2)
        );
        mesh.rotation.y = -((f.rotationDeg || 0) * Math.PI) / 180;
        scene.add(mesh);
      }
    }

    // Parametric Straight & Curved Arc Walls
    for (const w of floor.walls || []) {
      const { points } = tessellateArcWall(w, w.arcMid ? 22 : 1);
      const thick = Math.max(0.28, (w.thicknessIn || 6) / 12);
      const wh = Math.min(wallH + 1.5, w.heightFt || wallH);
      for (let i = 0; i < points.length - 1; i++) {
        const a = points[i];
        const b = points[i + 1];
        const segLen = Math.hypot(b.x - a.x, b.y - a.y);
        if (segLen < 0.08) continue;
        const segMesh = new THREE.Mesh(
          new THREE.BoxGeometry(segLen + thick * 0.22, wh, thick),
          w.arcMid ? curveMat : wallMat
        );
        segMesh.position.set(toX((a.x + b.x) / 2), wh / 2 + 0.22, toZ((a.y + b.y) / 2));
        segMesh.rotation.y = -Math.atan2(b.y - a.y, b.x - a.x);
        segMesh.castShadow = true;
        segMesh.receiveShadow = true;
        scene.add(segMesh);
      }
    }

    // Columns
    const colMat = new THREE.MeshStandardMaterial({ color: '#64706A', roughness: 0.72 });
    for (const col of floor.columns || []) {
      const ch = col.heightFt || wallH + 0.6;
      const g =
        col.shape === 'circle'
          ? new THREE.CylinderGeometry(col.widthFt / 2, col.widthFt / 2, ch, 20)
          : new THREE.BoxGeometry(col.widthFt, ch, col.depthFt);
      const m = new THREE.Mesh(g, colMat);
      m.position.set(toX(col.x), ch / 2 + 0.22, toZ(col.y));
      m.castShadow = true;
      scene.add(m);
    }

    // Shafts
    const shMat = new THREE.MeshStandardMaterial({ color: '#394B43', transparent: true, opacity: 0.58 });
    for (const sh of floor.shafts || []) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(sh.widthFt, wallH + 1, sh.depthFt), shMat);
      m.position.set(toX(sh.x + sh.widthFt / 2), (wallH + 1) / 2 + 0.22, toZ(sh.y + sh.depthFt / 2));
      scene.add(m);
    }

    // Parametric Staircases
    for (const st of floor.staircases || []) {
      scene.add(createStaircaseGroup(st, toX, toZ));
    }

    let raf = 0;
    const animate = () => {
      raf = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    const ro = new ResizeObserver(() => {
      const nw = el.clientWidth || 320;
      const nh = el.clientHeight || 300;
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    });
    ro.observe(el);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      renderer.domElement.removeEventListener('webglcontextlost', handleLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleRestored);
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((mm) => mm.dispose());
          else obj.material.dispose();
        }
      });
      renderer.dispose();
    };
  }, [floor]);

  return (
    <div className="bg-[#161210] border border-[#9E533B]/40 rounded-sm overflow-hidden flex flex-col h-full min-h-[380px]">
      <div className="px-3 py-2 flex items-center justify-between border-b border-[#9E533B]/30">
        <span className="text-[10px] font-mono uppercase tracking-[0.15em] text-[#DF8565]">
          Live 3D Sync · Parametric Extrusion
        </span>
        <div className="flex items-center gap-1.5">
          <button onClick={resetCam} title="Reset Camera" className="text-[#B5A89C] hover:text-white p-0.5 cursor-pointer">
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          {onOpenFull3D && (
            <button onClick={onOpenFull3D} title="Open Full 3D Studio" className="text-[#B5A89C] hover:text-[#DF8565] p-0.5 cursor-pointer">
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button onClick={onClose} title="Close 3D Split" className="text-[#B5A89C] hover:text-white p-0.5 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
      <div className="relative flex-1 min-h-[320px]">
        <div ref={containerRef} className="w-full h-full" />
        {contextLost && (
          <div className="absolute inset-0 bg-[#161210]/90 flex items-center justify-center text-xs font-mono text-[#DF8565]">
            WebGL context paused — resize or reopen 3D Split to restore.
          </div>
        )}
      </div>
    </div>
  );
};
