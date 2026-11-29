import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { GameRenderer } from '../../../platform/games/contracts';
import {
  LANE_INDICES,
  LANE_WIDTH,
  PLAYER_Z,
  laneToX,
  type ArrowSwordWorld,
  type AttributeGateEntity,
  type EnemyArchetype,
  type EnemyEntity,
  type GateKind,
} from '../types';

const MAX_ARROWS = 120;
const MAX_SWORDS = 48;
const MAX_XP_ORBS = 64;
const MAX_FX_PARTICLES = 180;
const BRIDGE_SEGMENT_COUNT = 26;
const BRIDGE_SEGMENT_LEN = 3.2;
const PILLAR_PAIRS = 14;
const PILLAR_SPACING = 6.4;

interface FxParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  scale: number;
  color: THREE.Color;
}

interface EnemyVisualRig {
  archetype: EnemyArchetype;
  root: THREE.Group;
  bodyGroup: THREE.Group;
  weaponPivot: THREE.Group | null;
  hpBg: THREE.Mesh;
  hpFill: THREE.Mesh;
  flashMaterials: THREE.MeshStandardMaterial[];
  baseEmissives: THREE.Color[];
}

interface GateVisualRig {
  root: THREE.Group;
  leftPillar: THREE.Mesh;
  rightPillar: THREE.Mesh;
  archBar: THREE.Mesh;
  curtain: THREE.Mesh;
  signMesh: THREE.Mesh;
  signMaterial: THREE.MeshBasicMaterial;
  curtainMaterial: THREE.MeshBasicMaterial;
  pillarMaterial: THREE.MeshStandardMaterial;
  currentCacheKey: string;
}

interface HazardVisualRig {
  root: THREE.Group;
  boulder: THREE.Mesh;
  ring: THREE.Mesh;
}

export class ThreeArrowSwordRenderer implements GameRenderer<ArrowSwordWorld> {
  private container: HTMLElement | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private pmremGenerator: THREE.PMREMGenerator | null = null;
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private isSoftwareGl = false;
  private contextLost = false;
  private aspect = 0.56;

  // 共享几何与材质（统一 dispose）
  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly gateSignTextureCache = new Map<string, THREE.CanvasTexture>();

  // 桥面与环境 InstancedMesh
  private bridgeTileMesh: THREE.InstancedMesh | null = null;
  private laneTrimMesh: THREE.InstancedMesh | null = null;
  private parapetMesh: THREE.InstancedMesh | null = null;
  private torchFlameMesh: THREE.InstancedMesh | null = null;

  // 英雄复合模型
  private heroGroup: THREE.Group | null = null;
  private heroBodyPivot: THREE.Group | null = null;
  private heroLeftLeg: THREE.Mesh | null = null;
  private heroRightLeg: THREE.Mesh | null = null;
  private heroBowGroup: THREE.Group | null = null;
  private heroCloak: THREE.Mesh | null = null;
  private heroOrbitSwords: THREE.Group[] = [];
  private heroFlashMaterials: THREE.MeshStandardMaterial[] = [];

  // 投射物与粒子 InstancedMesh
  private arrowMesh: THREE.InstancedMesh | null = null;
  private swordMesh: THREE.InstancedMesh | null = null;
  private xpOrbMesh: THREE.InstancedMesh | null = null;
  private fxMesh: THREE.InstancedMesh | null = null;
  private readonly particles: FxParticle[] = [];
  private readonly seenFxIds = new Set<number>();

  // 动态实体可视化映射
  private readonly enemyRigs = new Map<number, EnemyVisualRig>();
  private readonly gateRigs = new Map<number, GateVisualRig>();
  private readonly hazardRigs = new Map<number, HazardVisualRig>();

  // 车道红光预警条（3 车道固定复用）
  private readonly telegraphStrips: THREE.Mesh[] = [];
  private readonly telegraphMaterials: THREE.MeshBasicMaterial[] = [];

  // 预分配矩阵/颜色，零热路径 GC
  private readonly dummyObj = new THREE.Object3D();
  private readonly tmpColor = new THREE.Color();
  private readonly whiteEmissive = new THREE.Color(0xffffff);
  private readonly frostTint = new THREE.Color(0x38bdf8);
  private visualTime = 0;

  private onContextLostBound = (e: Event) => {
    e.preventDefault();
    this.contextLost = true;
  };
  private onContextRestoredBound = () => {
    this.contextLost = false;
  };

  mount(container: HTMLElement): void {
    this.dispose();
    this.container = container;
    this.contextLost = false;
    this.seenFxIds.clear();

    const width = Math.max(1, container.clientWidth || window.innerWidth);
    const height = Math.max(1, container.clientHeight || window.innerHeight);
    this.aspect = width / height;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.shadowMap.enabled = false; // 接触阴影圆盘替代双通道阴影贴图，锁定 60+ FPS

    // 检测软件 WebGL（SwiftShader / llvmpipe）以平衡分辨率与事件循环调度
    try {
      const gl = renderer.getContext();
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      const unmasked = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
      this.isSoftwareGl = /SwiftShader|llvmpipe|softpipe/i.test(unmasked);
    } catch {
      this.isSoftwareGl = false;
    }

    const dpr = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.addEventListener('webglcontextlost', this.onContextLostBound);
    renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestoredBound);

    container.innerHTML = '';
    container.appendChild(renderer.domElement);
    this.renderer = renderer;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x283a58);
    scene.fog = new THREE.FogExp2(0xc49f7b, 0.0112);
    this.scene = scene;

    // 黄金黄昏石城光照 + RoomEnvironment PMREM 金属反射
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    this.pmremGenerator = pmrem;
    this.envRenderTarget = envTarget;

    const hemiLight = new THREE.HemisphereLight(0x9bc7f0, 0x5c4636, 0.92);
    scene.add(hemiLight);

    const sunKey = new THREE.DirectionalLight(0xffe4b8, 2.05);
    sunKey.position.set(16, 26, 14);
    scene.add(sunKey);

    const rimLight = new THREE.DirectionalLight(0x74b9ff, 0.78);
    rimLight.position.set(-14, 12, -26);
    scene.add(rimLight);

    const camera = new THREE.PerspectiveCamera(this.computeFov(this.aspect), this.aspect, 0.25, 160);
    this.camera = camera;
    this.applyCameraPose(0, 0, 0);

    // 构建静态与实例化场景元素
    this.buildSkyAndCitadelBackdrop(scene);
    this.buildBridgeInstancedMeshes(scene);
    this.buildTelegraphStrips(scene);
    this.buildHeroRig(scene);
    this.buildProjectileAndFxPools(scene);
  }

  private computeFov(aspect: number): number {
    if (aspect < 0.72) {
      // 手机竖屏：视野自然覆盖三车道与远处属性门/Boss，英雄位于下三分之一黄金位
      return 58;
    }
    if (aspect < 1.0) {
      return 52;
    }
    return 48;
  }

  private applyCameraPose(heroX: number, shake: number, time: number): void {
    if (!this.camera) return;
    const isPortrait = this.aspect < 0.78;
    const baseY = isPortrait ? 9.6 : 8.5;
    const baseZ = isPortrait ? 12.6 : 11.6;
    const lookZ = isPortrait ? -12.2 : -10.8;
    const shakeX = shake > 0.01 ? Math.sin(time * 58) * shake * 0.22 : 0;
    const shakeY = shake > 0.01 ? Math.cos(time * 49) * shake * 0.16 : 0;

    this.camera.position.set(heroX * 0.28 + shakeX, baseY + shakeY, baseZ);
    this.camera.lookAt(heroX * 0.14, 1.15, lookZ);
  }

  resize(cssWidth: number, cssHeight: number, dpr: number): void {
    if (!this.renderer || !this.camera) return;
    const w = Math.max(1, cssWidth);
    const h = Math.max(1, cssHeight);
    this.aspect = w / h;
    const safeDpr = this.isSoftwareGl ? 1 : Math.min(dpr || 1, 1.5);
    this.renderer.setPixelRatio(safeDpr);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = this.aspect;
    this.camera.fov = this.computeFov(this.aspect);
    this.camera.updateProjectionMatrix();
  }

  scheduleNextFrame(cb: () => void): () => void {
    let cancelled = false;
    let rafId = 0;
    let timerId = 0;

    if (this.isSoftwareGl) {
      rafId = window.requestAnimationFrame(() => {
        if (cancelled) return;
        timerId = window.setTimeout(() => {
          if (!cancelled) cb();
        }, 0);
      });
    } else {
      rafId = window.requestAnimationFrame(() => {
        if (!cancelled) cb();
      });
    }

    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      if (timerId) window.clearTimeout(timerId);
    };
  }

  render(
    _ctx: CanvasRenderingContext2D | null,
    world: ArrowSwordWorld,
    realDtSeconds: number,
    interpolationAlpha = 1
  ): void {
    if (!this.renderer || !this.scene || !this.camera || this.contextLost) return;

    const dt = Math.min(0.05, Math.max(0, realDtSeconds));
    const frozen = world.pendingChoices.length > 0 || world.outcome !== 'playing';
    if (!frozen) {
      this.visualTime += dt;
    }

    const alpha = frozen ? 1 : Math.max(0, Math.min(1, interpolationAlpha));
    const heroX = THREE.MathUtils.lerp(world.hero.prevX, world.hero.x, alpha);

    // 1. 相机平滑跟踪与微震动
    this.applyCameraPose(heroX, world.cameraShake, this.visualTime);

    // 2. 更新石桥地砖、车道引导石与两侧火炬立柱（随 distance 无缝循环滚动）
    this.updateBridgeScroll(world.distance);

    // 3. 更新英雄复合模型、跑步步态、拉弓后坐力与环绕灵剑
    this.updateHeroVisual(world, heroX);

    // 4. 更新属性门（带高清中文字牌）
    this.syncGates(world, alpha);

    // 5. 更新怪物与 Boss（复合 3D 模型 + 头顶血条 + 预警车道）
    this.syncEnemiesAndTelegraphs(world, alpha);

    // 6. 更新 Boss 巨石/震荡波危险物
    this.syncHazards(world, alpha);

    // 7. 更新实例化箭矢、飞剑与经验球
    this.updateInstancedProjectiles(world, alpha);
    this.updateInstancedXpOrbs(world, alpha);

    // 8. 更新受击/击杀/升级粒子脉冲
    this.updateFxParticles(world, frozen ? 0 : dt);

    this.renderer.render(this.scene, this.camera);
  }

  private track<T extends { dispose(): void }>(item: T): T {
    this.disposables.push(item);
    return item;
  }

  private buildSkyAndCitadelBackdrop(scene: THREE.Scene): void {
    // 黄金夕阳天空穹顶（无缝垂直渐变，与雾色融为一体）
    const skyCanvas = document.createElement('canvas');
    skyCanvas.width = 4;
    skyCanvas.height = 256;
    const sctx = skyCanvas.getContext('2d');
    if (sctx) {
      const grad = sctx.createLinearGradient(0, 0, 0, 256);
      grad.addColorStop(0.0, '#1B2B4B');
      grad.addColorStop(0.32, '#355A82');
      grad.addColorStop(0.54, '#8BB0C6');
      grad.addColorStop(0.66, '#E8C088');
      grad.addColorStop(0.78, '#C89B6E');
      grad.addColorStop(1.0, '#3D2E28');
      sctx.fillStyle = grad;
      sctx.fillRect(0, 0, 4, 256);
    }
    const skyTex = this.track(new THREE.CanvasTexture(skyCanvas));
    skyTex.colorSpace = THREE.SRGBColorSpace;
    const skyGeo = this.track(new THREE.SphereGeometry(115, 24, 16));
    const skyMat = this.track(
      new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false })
    );
    const skyDome = new THREE.Mesh(skyGeo, skyMat);
    scene.add(skyDome);

    // 远景峡谷云海与远处落日古堡剪影（拉远纵深，释放大片晴空与夕阳地平线）
    const valleyGeo = this.track(new THREE.PlaneGeometry(240, 240));
    const valleyMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x524640,
        roughness: 0.94,
        metalness: 0.04,
      })
    );
    const valley = new THREE.Mesh(valleyGeo, valleyMat);
    valley.rotation.x = -Math.PI / 2;
    valley.position.set(0, -11.5, -52);
    scene.add(valley);

    // 两侧低矮峡谷山脊剪影，自然托衬石桥悬空高度
    const ridgeMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x6f5b52,
        roughness: 0.92,
        metalness: 0.05,
      })
    );
    const ridgeSpecs = [
      { x: -34, y: -5.5, z: -48, rx: 14, ry: 9, rz: 26 },
      { x: 35, y: -5.0, z: -52, rx: 15, ry: 10, rz: 28 },
      { x: -42, y: -3.5, z: -84, rx: 22, ry: 14, rz: 22 },
      { x: 42, y: -3.0, z: -86, rx: 22, ry: 15, rz: 24 },
    ];
    for (const r of ridgeSpecs) {
      const cone = this.track(new THREE.ConeGeometry(r.rx, r.ry * 2, 5));
      const mesh = new THREE.Mesh(cone, ridgeMat);
      mesh.position.set(r.x, r.y, r.z);
      mesh.rotation.y = r.x * 0.1;
      scene.add(mesh);
    }

    // 远方石城主堡群（置于 z = -98..-108 远景，优雅轮廓不压迫前景）
    const citadelMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x5e6980,
        roughness: 0.86,
        metalness: 0.12,
      })
    );
    const spireRoofMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x3b4863,
        roughness: 0.7,
        metalness: 0.22,
      })
    );
    const towerSpecs = [
      { x: 0, y: 1.5, z: -104, w: 9, h: 24, d: 9, roofH: 9 },
      { x: -13, y: -1.0, z: -100, w: 6.5, h: 18, d: 6.5, roofH: 6.5 },
      { x: 13.5, y: -0.5, z: -101, w: 6.8, h: 19, d: 6.8, roofH: 7 },
      { x: -24, y: -3.0, z: -94, w: 5.5, h: 14, d: 5.5, roofH: 5 },
      { x: 24, y: -2.8, z: -95, w: 5.8, h: 14.5, d: 5.8, roofH: 5.2 },
    ];
    for (const t of towerSpecs) {
      const box = this.track(new THREE.BoxGeometry(t.w, t.h, t.d));
      const mesh = new THREE.Mesh(box, citadelMat);
      mesh.position.set(t.x, t.y, t.z);
      scene.add(mesh);

      const roofGeo = this.track(new THREE.ConeGeometry(t.w * 0.72, t.roofH, 4));
      const roof = new THREE.Mesh(roofGeo, spireRoofMat);
      roof.position.set(t.x, t.y + t.h * 0.5 + t.roofH * 0.5, t.z);
      roof.rotation.y = Math.PI / 4;
      scene.add(roof);
    }
  }

  private buildBridgeInstancedMeshes(scene: THREE.Scene): void {
    // 宽厚石桥基座（静止基底，提供坚实质感）
    const baseGeo = this.track(new THREE.BoxGeometry(LANE_WIDTH * 3 + 1.8, 1.4, 92));
    const baseMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x5c5550,
        roughness: 0.88,
        metalness: 0.08,
      })
    );
    const bridgeBase = new THREE.Mesh(baseGeo, baseMat);
    bridgeBase.position.set(0, -0.78, -32);
    scene.add(bridgeBase);

    // 三车道石砖 InstancedMesh（交替明暗砂岩色，清晰标示三条车道与前进速度感）
    const tileGeo = this.track(new THREE.BoxGeometry(LANE_WIDTH - 0.14, 0.18, BRIDGE_SEGMENT_LEN - 0.14));
    const tileMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.78,
        metalness: 0.06,
      })
    );
    const totalTiles = BRIDGE_SEGMENT_COUNT * 3;
    const tileInst = new THREE.InstancedMesh(tileGeo, tileMat, totalTiles);
    tileInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(tileInst);
    this.bridgeTileMesh = tileInst;

    // 车道分隔金铜镶边条
    const trimGeo = this.track(new THREE.BoxGeometry(0.11, 0.09, BRIDGE_SEGMENT_LEN - 0.4));
    const trimMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xc8a468,
        roughness: 0.45,
        metalness: 0.52,
      })
    );
    const trimInst = new THREE.InstancedMesh(trimGeo, trimMat, BRIDGE_SEGMENT_COUNT * 2);
    trimInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(trimInst);
    this.laneTrimMesh = trimInst;

    // 两侧城垛立柱与火盆火苗
    const pillarGeo = this.track(new THREE.BoxGeometry(0.95, 2.35, 0.95));
    const pillarMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x766c62,
        roughness: 0.82,
        metalness: 0.1,
      })
    );
    const parapetInst = new THREE.InstancedMesh(pillarGeo, pillarMat, PILLAR_PAIRS * 2);
    parapetInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(parapetInst);
    this.parapetMesh = parapetInst;

    const flameGeo = this.track(new THREE.ConeGeometry(0.32, 0.85, 6));
    const flameMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xffb347,
      })
    );
    const flameInst = new THREE.InstancedMesh(flameGeo, flameMat, PILLAR_PAIRS * 2);
    flameInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(flameInst);
    this.torchFlameMesh = flameInst;

    // 两侧低矮石护栏长条
    const railGeo = this.track(new THREE.BoxGeometry(0.62, 0.85, 92));
    const railMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x696057,
        roughness: 0.86,
        metalness: 0.08,
      })
    );
    const railOffsetX = LANE_WIDTH * 1.5 + 0.56;
    for (const sign of [-1, 1]) {
      const rail = new THREE.Mesh(railGeo, railMat);
      rail.position.set(sign * railOffsetX, 0.35, -32);
      scene.add(rail);
    }
  }

  private updateBridgeScroll(distance: number): void {
    if (!this.bridgeTileMesh || !this.laneTrimMesh || !this.parapetMesh || !this.torchFlameMesh) {
      return;
    }
    const scrollOffset = distance % BRIDGE_SEGMENT_LEN;
    const baseRow = Math.floor(distance / BRIDGE_SEGMENT_LEN);

    let tileIdx = 0;
    let trimIdx = 0;
    for (let row = 0; row < BRIDGE_SEGMENT_COUNT; row += 1) {
      const z = 8 - row * BRIDGE_SEGMENT_LEN + scrollOffset;
      const worldRowIdx = baseRow + row;

      for (let li = 0; li < 3; li += 1) {
        const lane = LANE_INDICES[li];
        this.dummyObj.position.set(laneToX(lane), -0.09, z);
        this.dummyObj.rotation.set(0, 0, 0);
        this.dummyObj.scale.set(1, 1, 1);
        this.dummyObj.updateMatrix();
        this.bridgeTileMesh.setMatrixAt(tileIdx, this.dummyObj.matrix);

        // 交替棋盘暖石色，中路略浅、侧路略稳重，极易辨识三车道
        const checker = (worldRowIdx + li) % 2 === 0;
        if (lane === 0) {
          this.tmpColor.setHex(checker ? 0xc2b299 : 0xb3a186);
        } else {
          this.tmpColor.setHex(checker ? 0xa99982 : 0x998973);
        }
        this.bridgeTileMesh.setColorAt(tileIdx, this.tmpColor);
        tileIdx += 1;
      }

      for (const divX of [-LANE_WIDTH * 0.5, LANE_WIDTH * 0.5]) {
        this.dummyObj.position.set(divX, 0.01, z);
        this.dummyObj.rotation.set(0, 0, 0);
        this.dummyObj.scale.set(1, 1, 1);
        this.dummyObj.updateMatrix();
        this.laneTrimMesh.setMatrixAt(trimIdx, this.dummyObj.matrix);
        trimIdx += 1;
      }
    }
    this.bridgeTileMesh.instanceMatrix.needsUpdate = true;
    if (this.bridgeTileMesh.instanceColor) {
      this.bridgeTileMesh.instanceColor.needsUpdate = true;
    }
    this.laneTrimMesh.instanceMatrix.needsUpdate = true;

    // 两侧立柱与摇曳火炬
    const pillarScroll = distance % PILLAR_SPACING;
    const pillarX = LANE_WIDTH * 1.5 + 0.72;
    let pIdx = 0;
    for (let i = 0; i < PILLAR_PAIRS; i += 1) {
      const z = 7 - i * PILLAR_SPACING + pillarScroll;
      for (const sign of [-1, 1]) {
        this.dummyObj.position.set(sign * pillarX, 1.15, z);
        this.dummyObj.rotation.set(0, 0, 0);
        this.dummyObj.scale.set(1, 1, 1);
        this.dummyObj.updateMatrix();
        this.parapetMesh.setMatrixAt(pIdx, this.dummyObj.matrix);

        const flicker = 0.85 + 0.25 * Math.sin(this.visualTime * 11 + i * 1.7 + sign);
        this.dummyObj.position.set(sign * pillarX, 2.68, z);
        this.dummyObj.rotation.set(0, this.visualTime * 2 + i, 0);
        this.dummyObj.scale.set(0.95, flicker, 0.95);
        this.dummyObj.updateMatrix();
        this.torchFlameMesh.setMatrixAt(pIdx, this.dummyObj.matrix);
        pIdx += 1;
      }
    }
    this.parapetMesh.instanceMatrix.needsUpdate = true;
    this.torchFlameMesh.instanceMatrix.needsUpdate = true;
  }

  private buildTelegraphStrips(scene: THREE.Scene): void {
    const stripGeo = this.track(new THREE.PlaneGeometry(LANE_WIDTH - 0.25, 28));
    for (let i = 0; i < 3; i += 1) {
      const lane = LANE_INDICES[i];
      const mat = this.track(
        new THREE.MeshBasicMaterial({
          color: 0xff2e4c,
          transparent: true,
          opacity: 0,
          depthWrite: false,
        })
      );
      const mesh = new THREE.Mesh(stripGeo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(laneToX(lane), 0.05, -13);
      mesh.visible = false;
      scene.add(mesh);
      this.telegraphStrips.push(mesh);
      this.telegraphMaterials.push(mat);
    }
  }

  private buildHeroRig(scene: THREE.Scene): void {
    const root = new THREE.Group();
    root.position.set(0, 0, PLAYER_Z);

    // 脚底接地接触阴影
    const shadowGeo = this.track(new THREE.CircleGeometry(0.86, 20));
    const shadowMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0x0b0d14,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      })
    );
    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.03;
    root.add(shadow);

    const bodyPivot = new THREE.Group();
    root.add(bodyPivot);

    const armorMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x244675,
        roughness: 0.35,
        metalness: 0.58,
      })
    );
    const goldMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xf5b841,
        roughness: 0.25,
        metalness: 0.78,
        emissive: new THREE.Color(0x523406),
        emissiveIntensity: 0.35,
      })
    );
    const cloakMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x1e3a6d,
        roughness: 0.65,
        metalness: 0.15,
      })
    );
    const bootMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x2b2833,
        roughness: 0.72,
        metalness: 0.2,
      })
    );
    this.heroFlashMaterials = [armorMat, goldMat, cloakMat];

    // 双腿
    const legGeo = this.track(new THREE.CapsuleGeometry(0.14, 0.42, 4, 8));
    const leftLeg = new THREE.Mesh(legGeo, bootMat);
    leftLeg.position.set(-0.22, 0.42, 0);
    bodyPivot.add(leftLeg);
    this.heroLeftLeg = leftLeg;

    const rightLeg = new THREE.Mesh(legGeo, bootMat);
    rightLeg.position.set(0.22, 0.42, 0);
    bodyPivot.add(rightLeg);
    this.heroRightLeg = rightLeg;

    // 胸甲躯干
    const torsoGeo = this.track(new THREE.CylinderGeometry(0.32, 0.26, 0.78, 10));
    const torso = new THREE.Mesh(torsoGeo, armorMat);
    torso.position.set(0, 1.08, 0);
    bodyPivot.add(torso);

    // 金色肩甲
    const pauldronGeo = this.track(new THREE.SphereGeometry(0.22, 10, 8));
    for (const sign of [-1, 1]) {
      const p = new THREE.Mesh(pauldronGeo, goldMat);
      p.scale.set(1.15, 0.8, 1.0);
      p.position.set(sign * 0.42, 1.38, 0);
      bodyPivot.add(p);
    }

    // 游侠兜帽头盔
    const headGeo = this.track(new THREE.SphereGeometry(0.29, 12, 10));
    const head = new THREE.Mesh(headGeo, armorMat);
    head.position.set(0, 1.68, 0);
    bodyPivot.add(head);

    const hoodTipGeo = this.track(new THREE.ConeGeometry(0.28, 0.42, 8));
    const hoodTip = new THREE.Mesh(hoodTipGeo, cloakMat);
    hoodTip.position.set(0, 1.82, 0.14);
    hoodTip.rotation.x = 0.55;
    bodyPivot.add(hoodTip);

    // 渐宽斗篷披风（上窄下宽，居中垂落于英雄背部，奔跑时自然飘动）
    const cloakGeo = this.track(new THREE.CylinderGeometry(0.24, 0.46, 0.96, 8, 1, false, 0, Math.PI));
    const cloak = new THREE.Mesh(cloakGeo, cloakMat);
    cloak.position.set(0, 1.0, 0.22);
    cloak.rotation.set(0.24, -Math.PI / 2, 0);
    bodyPivot.add(cloak);
    this.heroCloak = cloak;

    // 背部箭筒 + 金羽箭尾
    const quiverGeo = this.track(new THREE.CylinderGeometry(0.11, 0.09, 0.58, 8));
    const quiverMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.75, metalness: 0.15 })
    );
    const quiver = new THREE.Mesh(quiverGeo, quiverMat);
    quiver.position.set(0.24, 1.24, 0.26);
    quiver.rotation.z = -0.32;
    bodyPivot.add(quiver);

    const fletchGeo = this.track(new THREE.ConeGeometry(0.06, 0.22, 5));
    const fletch = new THREE.Mesh(fletchGeo, goldMat);
    fletch.position.set(0.32, 1.56, 0.26);
    fletch.rotation.z = -0.32;
    bodyPivot.add(fletch);

    // 前持反曲光弓
    const bowGroup = new THREE.Group();
    bowGroup.position.set(0, 1.24, -0.52);
    const bowArcGeo = this.track(new THREE.TorusGeometry(0.56, 0.055, 8, 18, Math.PI * 1.15));
    const bowArc = new THREE.Mesh(bowArcGeo, goldMat);
    bowArc.rotation.set(Math.PI / 2, 0, -Math.PI * 0.575);
    bowGroup.add(bowArc);

    const stringGeo = this.track(new THREE.CylinderGeometry(0.014, 0.014, 1.06, 5));
    const stringMat = this.track(new THREE.MeshBasicMaterial({ color: 0xfff3c4 }));
    const bowString = new THREE.Mesh(stringGeo, stringMat);
    bowString.rotation.z = Math.PI / 2;
    bowString.position.z = 0.2;
    bowGroup.add(bowString);

    bodyPivot.add(bowGroup);
    this.heroBowGroup = bowGroup;

    // 最多 6 柄环绕英雄悬浮的湛蓝灵剑（随 swordCount 动态显隐）
    const bladeGeo = this.track(new THREE.ConeGeometry(0.1, 0.92, 4));
    const bladeMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: new THREE.Color(0x0ea5e9),
        emissiveIntensity: 0.72,
        roughness: 0.18,
        metalness: 0.68,
      })
    );
    const guardGeo = this.track(new THREE.BoxGeometry(0.32, 0.07, 0.09));
    this.heroOrbitSwords = [];
    for (let i = 0; i < 6; i += 1) {
      const swGroup = new THREE.Group();
      const blade = new THREE.Mesh(bladeGeo, bladeMat);
      blade.rotation.x = -Math.PI / 2;
      blade.position.z = -0.35;
      swGroup.add(blade);
      const guard = new THREE.Mesh(guardGeo, goldMat);
      guard.position.z = 0.08;
      swGroup.add(guard);
      swGroup.visible = false;
      root.add(swGroup);
      this.heroOrbitSwords.push(swGroup);
    }

    scene.add(root);
    this.heroGroup = root;
    this.heroBodyPivot = bodyPivot;
  }

  private updateHeroVisual(world: ArrowSwordWorld, heroX: number): void {
    if (!this.heroGroup || !this.heroBodyPivot) return;
    const h = world.hero;
    this.heroGroup.position.set(heroX, 0, PLAYER_Z);

    const stride = h.runPhase;
    const bob = Math.abs(Math.sin(stride)) * 0.12;
    this.heroBodyPivot.position.y = bob;
    this.heroBodyPivot.rotation.z = h.tiltRoll;
    this.heroBodyPivot.rotation.x = 0.08;

    if (this.heroLeftLeg && this.heroRightLeg) {
      this.heroLeftLeg.rotation.x = Math.sin(stride) * 0.65;
      this.heroRightLeg.rotation.x = -Math.sin(stride) * 0.65;
    }
    if (this.heroCloak) {
      this.heroCloak.rotation.x = 0.25 + Math.sin(stride * 1.4) * 0.12;
    }
    if (this.heroBowGroup) {
      this.heroBowGroup.position.z = -0.52 + h.bowRecoil * 0.16;
      const scale = 1 + h.bowRecoil * 0.08;
      this.heroBowGroup.scale.set(scale, 1, 1);
    }

    // 受击红闪
    const hurtFlash = h.hurtFlashTimer > 0 && Math.floor(h.hurtFlashTimer * 24) % 2 === 0;
    for (const mat of this.heroFlashMaterials) {
      if (hurtFlash) {
        mat.emissive.setHex(0xef4444);
        mat.emissiveIntensity = 0.9;
      } else {
        mat.emissive.setHex(0x1e293b);
        mat.emissiveIntensity = 0.18;
      }
    }

    // 环绕英雄浮空的灵剑阵列
    const visibleSwords = Math.min(this.heroOrbitSwords.length, world.stats.swordCount);
    for (let i = 0; i < this.heroOrbitSwords.length; i += 1) {
      const sw = this.heroOrbitSwords[i];
      if (i >= visibleSwords) {
        sw.visible = false;
        continue;
      }
      sw.visible = true;
      const sideIdx = i % 2 === 0 ? -1 : 1;
      const tier = Math.floor(i / 2);
      const sx = sideIdx * (0.92 + tier * 0.36);
      const sy = 1.48 + tier * 0.34 + Math.sin(this.visualTime * 4.5 + i * 1.3) * 0.14;
      const sz = 0.15 + tier * 0.22;
      sw.position.set(sx, sy, sz);
      sw.rotation.z = sideIdx * -0.12 + Math.sin(this.visualTime * 3 + i) * 0.08;
    }
  }

  private buildProjectileAndFxPools(scene: THREE.Scene): void {
    // 黄金发光箭矢（细长尖锥，指向 -Z）
    const arrowGeo = this.track(new THREE.ConeGeometry(0.11, 1.35, 6));
    arrowGeo.rotateX(-Math.PI / 2);
    const arrowMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
      })
    );
    const arrowInst = new THREE.InstancedMesh(arrowGeo, arrowMat, MAX_ARROWS);
    arrowInst.count = 0;
    arrowInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(arrowInst);
    this.arrowMesh = arrowInst;

    // 湛蓝飞剑（宽大棱形剑芒）
    const swordGeo = this.track(new THREE.ConeGeometry(0.22, 1.95, 4));
    swordGeo.rotateX(-Math.PI / 2);
    const swordMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: new THREE.Color(0x0ea5e9),
        emissiveIntensity: 0.9,
        roughness: 0.15,
        metalness: 0.72,
      })
    );
    const swordInst = new THREE.InstancedMesh(swordGeo, swordMat, MAX_SWORDS);
    swordInst.count = 0;
    swordInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(swordInst);
    this.swordMesh = swordInst;

    // 经验宝石（发光八面体）
    const orbGeo = this.track(new THREE.OctahedronGeometry(0.24, 0));
    const orbMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x34d399,
        emissive: new THREE.Color(0x10b981),
        emissiveIntensity: 0.95,
        roughness: 0.2,
        metalness: 0.35,
      })
    );
    const orbInst = new THREE.InstancedMesh(orbGeo, orbMat, MAX_XP_ORBS);
    orbInst.count = 0;
    orbInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(orbInst);
    this.xpOrbMesh = orbInst;

    // 粒子脉冲池
    const fxGeo = this.track(new THREE.OctahedronGeometry(0.16, 0));
    const fxMat = this.track(new THREE.MeshBasicMaterial({ color: 0xffffff }));
    const fxInst = new THREE.InstancedMesh(fxGeo, fxMat, MAX_FX_PARTICLES);
    fxInst.count = 0;
    fxInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(fxInst);
    this.fxMesh = fxInst;

    this.particles.length = 0;
    for (let i = 0; i < MAX_FX_PARTICLES; i += 1) {
      this.particles.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        life: 0.3,
        scale: 1,
        color: new THREE.Color(0xfbbf24),
      });
    }
  }

  private getGateSignTexture(
    kind: GateKind,
    title: string,
    effectText: string,
    secondaryText?: string
  ): THREE.CanvasTexture {
    const key = `${kind}|${title}|${effectText}|${secondaryText ?? ''}`;
    const cached = this.gateSignTextureCache.get(key);
    if (cached) return cached;

    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 320;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      // 高对比度圆角牌底（蓝=正向强化，金=史诗强化，红=高风险交换）
      const bgTop =
        kind === 'epic' ? '#6B440A' : kind === 'tradeoff' ? '#6B1325' : '#0D386B';
      const bgBot =
        kind === 'epic' ? '#2A1903' : kind === 'tradeoff' ? '#2A0810' : '#061B38';
      const border =
        kind === 'epic' ? '#FBBF24' : kind === 'tradeoff' ? '#FB7185' : '#38BDF8';
      const titleColor =
        kind === 'epic' ? '#FDE68A' : kind === 'tradeoff' ? '#FDA4AF' : '#BAE6FD';

      const grad = ctx.createLinearGradient(0, 0, 0, 320);
      grad.addColorStop(0, bgTop);
      grad.addColorStop(1, bgBot);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.roundRect(14, 14, 484, 292, 32);
      ctx.fill();

      ctx.lineWidth = 14;
      ctx.strokeStyle = border;
      ctx.stroke();

      // 顶部标题
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = titleColor;
      ctx.font = '700 40px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.fillText(title, 256, 72);

      // 主属性超大字（从 45m 外清晰锐利）
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '900 78px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.fillText(effectText, 256, secondaryText ? 164 : 194);

      if (secondaryText) {
        const isNegative = secondaryText.includes('-');
        ctx.fillStyle = isNegative ? '#FCA5A5' : '#FDE68A';
        ctx.font = '800 46px "PingFang SC", "Microsoft YaHei", sans-serif';
        ctx.fillText(secondaryText, 256, 248);
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.renderer ? Math.min(4, this.renderer.capabilities.getMaxAnisotropy()) : 1;
    this.gateSignTextureCache.set(key, tex);
    return tex;
  }

  private createGateRig(gate: AttributeGateEntity): GateVisualRig {
    const root = new THREE.Group();
    const isEpic = gate.kind === 'epic';
    const isRisk = gate.kind === 'tradeoff';
    const accentHex = isEpic ? 0xf59e0b : isRisk ? 0xf43f5e : 0x38bdf8;
    const pillarHex = isEpic ? 0xd97706 : isRisk ? 0x9f1239 : 0x1d4ed8;

    const pillarMat = new THREE.MeshStandardMaterial({
      color: pillarHex,
      emissive: new THREE.Color(accentHex),
      emissiveIntensity: 0.35,
      roughness: 0.35,
      metalness: 0.55,
    });
    const pillarGeo = this.track(new THREE.BoxGeometry(0.22, 2.55, 0.24));
    const leftPillar = new THREE.Mesh(pillarGeo, pillarMat);
    leftPillar.position.set(-1.02, 1.28, 0);
    root.add(leftPillar);

    const rightPillar = new THREE.Mesh(pillarGeo, pillarMat);
    rightPillar.position.set(1.02, 1.28, 0);
    root.add(rightPillar);

    const archGeo = this.track(new THREE.BoxGeometry(2.28, 0.22, 0.28));
    const archBar = new THREE.Mesh(archGeo, pillarMat);
    archBar.position.set(0, 2.58, 0);
    root.add(archBar);

    const curtainGeo = this.track(new THREE.PlaneGeometry(1.88, 2.38));
    const curtainMat = new THREE.MeshBasicMaterial({
      color: accentHex,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const curtain = new THREE.Mesh(curtainGeo, curtainMat);
    curtain.position.set(0, 1.22, 0);
    root.add(curtain);

    const signGeo = this.track(new THREE.PlaneGeometry(2.32, 1.52));
    const tex = this.getGateSignTexture(
      gate.kind,
      gate.title,
      gate.effectText,
      gate.secondaryText
    );
    const signMat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
    });
    const signMesh = new THREE.Mesh(signGeo, signMat);
    signMesh.position.set(0, 3.18, 0.08);
    root.add(signMesh);

    return {
      root,
      leftPillar,
      rightPillar,
      archBar,
      curtain,
      signMesh,
      signMaterial: signMat,
      curtainMaterial: curtainMat,
      pillarMaterial: pillarMat,
      currentCacheKey: `${gate.kind}|${gate.title}|${gate.effectText}|${gate.secondaryText ?? ''}`,
    };
  }

  private syncGates(world: ArrowSwordWorld, alpha: number): void {
    if (!this.scene) return;
    const activeIds = new Set<number>();

    for (const g of world.gates) {
      activeIds.add(g.id);
      let rig = this.gateRigs.get(g.id);
      if (!rig) {
        rig = this.createGateRig(g);
        this.scene.add(rig.root);
        this.gateRigs.set(g.id, rig);
      }

      const z = THREE.MathUtils.lerp(g.prevZ, g.z, alpha);
      rig.root.position.set(g.x, 0, z);

      if (g.resolved) {
        const progress = Math.min(1, g.resolveTimer / 0.45);
        const s = g.chosen ? 1 + progress * 0.35 : Math.max(0.05, 1 - progress * 0.9);
        rig.root.scale.set(s, s, s);
        rig.curtainMaterial.opacity = Math.max(0, 0.35 * (1 - progress));
        rig.signMaterial.opacity = Math.max(0, 1 - progress * 1.4);
      } else {
        const pulse = 0.24 + 0.09 * Math.sin(this.visualTime * 5 + g.id);
        rig.root.scale.set(1, 1, 1);
        rig.curtainMaterial.opacity = pulse;
        rig.signMaterial.opacity = 1;
        rig.signMesh.position.y = 3.16 + Math.sin(this.visualTime * 3.2 + g.id) * 0.08;
      }
    }

    for (const [id, rig] of this.gateRigs.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(rig.root);
        rig.signMaterial.dispose();
        rig.curtainMaterial.dispose();
        rig.pillarMaterial.dispose();
        this.gateRigs.delete(id);
      }
    }
  }

  private createEnemyRig(enemy: EnemyEntity): EnemyVisualRig {
    const root = new THREE.Group();
    const bodyGroup = new THREE.Group();
    root.add(bodyGroup);

    const flashMaterials: THREE.MeshStandardMaterial[] = [];
    const baseEmissives: THREE.Color[] = [];
    let weaponPivot: THREE.Group | null = null;

    const addFlashMat = (mat: THREE.MeshStandardMaterial) => {
      flashMaterials.push(mat);
      baseEmissives.push(mat.emissive.clone());
      return mat;
    };

    // 脚底接地阴影
    const shadowRadius = enemy.isBoss ? 1.85 : enemy.archetype === 'goblin' ? 0.95 : 0.82;
    const shadowMesh = new THREE.Mesh(
      this.track(new THREE.CircleGeometry(shadowRadius, 18)),
      this.track(
        new THREE.MeshBasicMaterial({
          color: 0x090b10,
          transparent: true,
          opacity: 0.45,
          depthWrite: false,
        })
      )
    );
    shadowMesh.rotation.x = -Math.PI / 2;
    shadowMesh.position.y = 0.03;
    root.add(shadowMesh);

    if (enemy.archetype === 'slime') {
      const mainMat = addFlashMat(
        new THREE.MeshStandardMaterial({
          color: 0x22c55e,
          emissive: new THREE.Color(0x0b4a24),
          emissiveIntensity: 0.35,
          roughness: 0.25,
          metalness: 0.12,
        })
      );
      const dome = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.76, 14, 12)), mainMat);
      dome.scale.set(1.08, 0.84, 1.05);
      dome.position.y = 0.64;
      bodyGroup.add(dome);

      const eyeMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
      const eyeGeo = this.track(new THREE.SphereGeometry(0.13, 8, 8));
      for (const sign of [-1, 1]) {
        const eye = new THREE.Mesh(eyeGeo, eyeMat);
        eye.position.set(sign * 0.26, 0.72, 0.65);
        bodyGroup.add(eye);
      }

      const spikeMat = addFlashMat(
        new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.4, metalness: 0.15 })
      );
      const spikeGeo = this.track(new THREE.ConeGeometry(0.16, 0.42, 6));
      const topSpike = new THREE.Mesh(spikeGeo, spikeMat);
      topSpike.position.set(0, 1.32, 0);
      bodyGroup.add(topSpike);
    } else if (enemy.archetype === 'goblin') {
      const skinMat = addFlashMat(
        new THREE.MeshStandardMaterial({
          color: 0xd9463e,
          emissive: new THREE.Color(0x3f100e),
          emissiveIntensity: 0.22,
          roughness: 0.55,
          metalness: 0.2,
        })
      );
      const steelMat = addFlashMat(
        new THREE.MeshStandardMaterial({
          color: 0x94a3b8,
          roughness: 0.32,
          metalness: 0.74,
        })
      );
      const torso = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.42, 0.38, 0.92, 10)), skinMat);
      torso.position.y = 0.85;
      bodyGroup.add(torso);

      const head = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.35, 10, 10)), skinMat);
      head.position.y = 1.52;
      bodyGroup.add(head);

      // 金属头盔角
      const hornGeo = this.track(new THREE.ConeGeometry(0.09, 0.36, 6));
      for (const sign of [-1, 1]) {
        const horn = new THREE.Mesh(hornGeo, steelMat);
        horn.position.set(sign * 0.28, 1.82, 0.05);
        horn.rotation.z = -sign * 0.45;
        bodyGroup.add(horn);
      }

      // 前置大圆盾
      const shield = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.56, 0.56, 0.14, 14)), steelMat);
      shield.rotation.x = Math.PI / 2;
      shield.position.set(-0.28, 0.94, 0.56);
      bodyGroup.add(shield);

      // 战矛
      const spearPivot = new THREE.Group();
      spearPivot.position.set(0.52, 1.05, 0.12);
      const spear = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.05, 0.05, 1.55, 6)), steelMat);
      spear.rotation.x = Math.PI / 2.4;
      spearPivot.add(spear);
      bodyGroup.add(spearPivot);
      weaponPivot = spearPivot;
    } else if (enemy.archetype === 'charger') {
      const darkArmor = addFlashMat(
        new THREE.MeshStandardMaterial({
          color: 0x3b2c44,
          emissive: new THREE.Color(0x521b0c),
          emissiveIntensity: 0.32,
          roughness: 0.38,
          metalness: 0.55,
        })
      );
      const emberMat = addFlashMat(
        new THREE.MeshStandardMaterial({
          color: 0xf97316,
          emissive: new THREE.Color(0xea580c),
          emissiveIntensity: 0.78,
          roughness: 0.3,
          metalness: 0.4,
        })
      );

      const hull = new THREE.Mesh(this.track(new THREE.BoxGeometry(1.15, 0.92, 1.45)), darkArmor);
      hull.position.y = 0.8;
      bodyGroup.add(hull);

      const hornGeo = this.track(new THREE.ConeGeometry(0.16, 0.75, 6));
      for (const sign of [-1, 1]) {
        const horn = new THREE.Mesh(hornGeo, emberMat);
        horn.position.set(sign * 0.42, 1.08, 0.85);
        horn.rotation.x = Math.PI * 0.42;
        bodyGroup.add(horn);
      }

      const crest = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.32, 0.36, 1.0)), emberMat);
      crest.position.set(0, 1.38, 0);
      bodyGroup.add(crest);
    } else {
      // 巨型守关 Boss（角盔铁甲魔将 + 巨锤）
      const bossArmor = addFlashMat(
        new THREE.MeshStandardMaterial({
          color: enemy.bossTier >= 2 ? 0x3a183b : 0x4b4340,
          emissive: new THREE.Color(0x3a0f1d),
          emissiveIntensity: 0.32,
          roughness: 0.34,
          metalness: 0.68,
        })
      );
      const magmaMat = addFlashMat(
        new THREE.MeshStandardMaterial({
          color: 0xf97316,
          emissive: new THREE.Color(0xef4444),
          emissiveIntensity: 0.95,
          roughness: 0.25,
          metalness: 0.3,
        })
      );
      const hornMat = addFlashMat(
        new THREE.MeshStandardMaterial({
          color: 0xe2d6c3,
          roughness: 0.45,
          metalness: 0.25,
        })
      );

      // 粗壮双腿
      const legGeo = this.track(new THREE.CylinderGeometry(0.38, 0.42, 1.25, 10));
      for (const sign of [-1, 1]) {
        const leg = new THREE.Mesh(legGeo, bossArmor);
        leg.position.set(sign * 0.68, 0.64, 0);
        bodyGroup.add(leg);
      }

      // 巨硕重甲躯干
      const chest = new THREE.Mesh(this.track(new THREE.CylinderGeometry(1.18, 0.92, 1.85, 12)), bossArmor);
      chest.position.y = 2.02;
      bodyGroup.add(chest);

      // 胸口熔岩弱点核
      const core = new THREE.Mesh(this.track(new THREE.OctahedronGeometry(0.46, 0)), magmaMat);
      core.position.set(0, 2.05, 1.02);
      bodyGroup.add(core);

      // 尖刺肩甲
      const shoulderGeo = this.track(new THREE.SphereGeometry(0.68, 12, 10));
      for (const sign of [-1, 1]) {
        const sh = new THREE.Mesh(shoulderGeo, bossArmor);
        sh.position.set(sign * 1.48, 2.7, 0);
        bodyGroup.add(sh);
      }

      // 魔角战盔
      const head = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.62, 12, 10)), bossArmor);
      head.position.set(0, 3.35, 0.12);
      bodyGroup.add(head);

      const eyeGeo = this.track(new THREE.BoxGeometry(0.24, 0.12, 0.14));
      for (const sign of [-1, 1]) {
        const eye = new THREE.Mesh(eyeGeo, magmaMat);
        eye.position.set(sign * 0.22, 3.38, 0.68);
        bodyGroup.add(eye);
      }

      const bossHornGeo = this.track(new THREE.ConeGeometry(0.22, 1.28, 8));
      for (const sign of [-1, 1]) {
        const horn = new THREE.Mesh(bossHornGeo, hornMat);
        horn.position.set(sign * 0.72, 3.92, 0.12);
        horn.rotation.z = -sign * 0.68;
        bodyGroup.add(horn);
      }

      // 巨型战锤武器臂
      const hammerPivot = new THREE.Group();
      hammerPivot.position.set(1.62, 2.25, 0.25);
      const handle = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.12, 0.12, 2.4, 8)), bossArmor);
      handle.position.y = -0.6;
      hammerPivot.add(handle);
      const hammerHead = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.95, 0.78, 1.25)), magmaMat);
      hammerHead.position.y = -1.75;
      hammerPivot.add(hammerHead);
      bodyGroup.add(hammerPivot);
      weaponPivot = hammerPivot;
    }

    // 头顶简洁高对比血条（常规怪与 Boss 均清晰可读）
    const barW = enemy.isBoss ? 2.8 : 1.35;
    const barY = enemy.isBoss ? 4.8 : enemy.archetype === 'goblin' ? 2.35 : 1.85;
    const hpBg = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(barW + 0.08, 0.22)),
      this.track(new THREE.MeshBasicMaterial({ color: 0x111827, side: THREE.DoubleSide }))
    );
    hpBg.position.set(0, barY, 0);
    root.add(hpBg);

    const hpFillMat = new THREE.MeshBasicMaterial({
      color: enemy.isBoss ? 0xf43f5e : 0xef4444,
      side: THREE.DoubleSide,
    });
    const hpFill = new THREE.Mesh(this.track(new THREE.PlaneGeometry(barW, 0.14)), hpFillMat);
    hpFill.position.set(0, barY, 0.02);
    root.add(hpFill);

    return {
      archetype: enemy.archetype,
      root,
      bodyGroup,
      weaponPivot,
      hpBg,
      hpFill,
      flashMaterials,
      baseEmissives,
    };
  }

  private syncEnemiesAndTelegraphs(world: ArrowSwordWorld, alpha: number): void {
    if (!this.scene) return;
    const activeIds = new Set<number>();
    const laneDangerIntensity = [0, 0, 0];

    for (const e of world.enemies) {
      activeIds.add(e.id);
      let rig = this.enemyRigs.get(e.id);
      if (!rig) {
        rig = this.createEnemyRig(e);
        this.scene.add(rig.root);
        this.enemyRigs.set(e.id, rig);
      }

      const x = THREE.MathUtils.lerp(e.prevX, e.x, alpha);
      const z = THREE.MathUtils.lerp(e.prevZ, e.z, alpha);
      rig.root.position.set(x, 0, z);

      if (!e.alive) {
        // 击杀坍缩消散过渡
        const frac = Math.max(0.05, e.koTimer / 0.38);
        rig.bodyGroup.scale.set(1.25 - frac * 0.25, frac, 1.25 - frac * 0.25);
        rig.hpBg.visible = false;
        rig.hpFill.visible = false;
      } else {
        rig.hpBg.visible = true;
        rig.hpFill.visible = true;
        const hpRatio = Math.max(0.001, Math.min(1, e.hp / Math.max(1, e.maxHp)));
        const barW = e.isBoss ? 2.8 : 1.35;
        rig.hpFill.scale.x = hpRatio;
        rig.hpFill.position.x = -(1 - hpRatio) * barW * 0.5;

        // 走路弹跳/威压动画
        if (e.archetype === 'slime') {
          const hop = Math.abs(Math.sin(this.visualTime * 6.5 + e.id));
          rig.bodyGroup.position.y = hop * 0.26;
          rig.bodyGroup.scale.set(1 + (1 - hop) * 0.1, 0.92 + hop * 0.16, 1 + (1 - hop) * 0.1);
        } else if (e.isBoss) {
          rig.bodyGroup.position.y = Math.abs(Math.sin(this.visualTime * 3.6)) * 0.14;
          rig.bodyGroup.scale.set(1, 1, 1);
          if (rig.weaponPivot) {
            if (e.telegraphTimer > 0) {
              // 蓄力举起巨锤
              const charge = 1 - e.telegraphTimer / Math.max(0.1, e.telegraphDuration);
              rig.weaponPivot.rotation.x = -charge * 2.1;
            } else {
              rig.weaponPivot.rotation.x = Math.sin(this.visualTime * 4) * 0.25;
            }
          }
        } else {
          rig.bodyGroup.position.y = Math.abs(Math.sin(this.visualTime * 8 + e.id)) * 0.1;
          rig.bodyGroup.scale.set(1, 1, 1);
        }

        // 受击白闪 / 寒冰蓝霜着色
        const isFlashing = e.hitFlashTimer > 0;
        const isSlowed = e.slowTimer > 0;
        for (let m = 0; m < rig.flashMaterials.length; m += 1) {
          const mat = rig.flashMaterials[m];
          if (isFlashing) {
            mat.emissive.copy(this.whiteEmissive);
            mat.emissiveIntensity = 0.85;
          } else if (isSlowed) {
            mat.emissive.copy(this.frostTint);
            mat.emissiveIntensity = 0.55;
          } else {
            mat.emissive.copy(rig.baseEmissives[m]);
            mat.emissiveIntensity = 0.32;
          }
        }

        // 收集当前预警危险车道
        if (e.telegraphTimer > 0 && e.telegraphLanes.length > 0) {
          const urgency = 1 - e.telegraphTimer / Math.max(0.1, e.telegraphDuration);
          for (const lane of e.telegraphLanes) {
            const idx = lane + 1;
            laneDangerIntensity[idx] = Math.max(laneDangerIntensity[idx], 0.35 + urgency * 0.55);
          }
        }
      }
    }

    // 同步 3 条车道红光预警条
    for (let i = 0; i < 3; i += 1) {
      const level = laneDangerIntensity[i];
      const strip = this.telegraphStrips[i];
      const mat = this.telegraphMaterials[i];
      if (!strip || !mat) continue;
      if (level > 0.01) {
        strip.visible = true;
        const pulse = 0.65 + 0.35 * Math.sin(this.visualTime * 22);
        mat.opacity = Math.min(0.62, level * 0.52 * pulse);
      } else {
        strip.visible = false;
      }
    }

    // 清理已移除怪物
    for (const [id, rig] of this.enemyRigs.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(rig.root);
        for (const m of rig.flashMaterials) m.dispose();
        (rig.hpFill.material as THREE.Material).dispose();
        this.enemyRigs.delete(id);
      }
    }
  }

  private syncHazards(world: ArrowSwordWorld, alpha: number): void {
    if (!this.scene) return;
    const activeIds = new Set<number>();

    for (const h of world.hazards) {
      activeIds.add(h.id);
      let rig = this.hazardRigs.get(h.id);
      if (!rig) {
        const root = new THREE.Group();
        const boulder = new THREE.Mesh(
          this.track(new THREE.DodecahedronGeometry(0.88, 0)),
          new THREE.MeshStandardMaterial({
            color: 0x3b2626,
            emissive: new THREE.Color(0xef4444),
            emissiveIntensity: 0.72,
            roughness: 0.55,
            metalness: 0.25,
          })
        );
        boulder.position.y = 0.92;
        root.add(boulder);

        const ring = new THREE.Mesh(
          this.track(new THREE.TorusGeometry(0.96, 0.16, 8, 18)),
          new THREE.MeshBasicMaterial({ color: 0xfb7185 })
        );
        ring.rotation.x = Math.PI / 2;
        ring.position.y = 0.28;
        root.add(ring);

        this.scene.add(root);
        rig = { root, boulder, ring };
        this.hazardRigs.set(h.id, rig);
      }

      const z = THREE.MathUtils.lerp(h.prevZ, h.z, alpha);
      rig.root.position.set(h.x, 0, z);
      rig.boulder.visible = h.kind === 'boulder';
      rig.boulder.rotation.x += 0.18;
      rig.boulder.rotation.y += 0.08;
      rig.ring.visible = true;
      const pulse = 1 + Math.sin(this.visualTime * 16 + h.id) * 0.12;
      rig.ring.scale.set(pulse, pulse, 1);
    }

    for (const [id, rig] of this.hazardRigs.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(rig.root);
        (rig.boulder.material as THREE.Material).dispose();
        (rig.ring.material as THREE.Material).dispose();
        this.hazardRigs.delete(id);
      }
    }
  }

  private updateInstancedProjectiles(world: ArrowSwordWorld, alpha: number): void {
    if (!this.arrowMesh || !this.swordMesh) return;
    let arrowCount = 0;
    let swordCount = 0;

    for (const p of world.projectiles) {
      const x = THREE.MathUtils.lerp(p.prevX, p.x, alpha);
      const z = THREE.MathUtils.lerp(p.prevZ, p.z, alpha);

      if (p.kind === 'arrow' && arrowCount < MAX_ARROWS) {
        this.dummyObj.position.set(x, p.y, z);
        this.dummyObj.rotation.set(0, Math.atan2(-p.vx, -p.vz), 0);
        const s = p.isCrit ? 1.35 : 1.0;
        this.dummyObj.scale.set(s, s, s);
        this.dummyObj.updateMatrix();
        this.arrowMesh.setMatrixAt(arrowCount, this.dummyObj.matrix);
        this.tmpColor.setHex(
          p.isCrit
            ? 0xfef08a
            : world.stats.frostLevel > 0
            ? 0x7dd3fc
            : 0xfbbf24
        );
        this.arrowMesh.setColorAt(arrowCount, this.tmpColor);
        arrowCount += 1;
      } else if (p.kind === 'sword' && swordCount < MAX_SWORDS) {
        this.dummyObj.position.set(x, p.y, z);
        this.dummyObj.rotation.set(0, 0, this.visualTime * 10 + p.id);
        const s = p.isCrit ? 1.28 : 1.05;
        this.dummyObj.scale.set(s, s, s);
        this.dummyObj.updateMatrix();
        this.swordMesh.setMatrixAt(swordCount, this.dummyObj.matrix);
        swordCount += 1;
      }
    }

    this.arrowMesh.count = arrowCount;
    this.arrowMesh.instanceMatrix.needsUpdate = true;
    if (this.arrowMesh.instanceColor) {
      this.arrowMesh.instanceColor.needsUpdate = true;
    }

    this.swordMesh.count = swordCount;
    this.swordMesh.instanceMatrix.needsUpdate = true;
  }

  private updateInstancedXpOrbs(world: ArrowSwordWorld, alpha: number): void {
    if (!this.xpOrbMesh) return;
    let count = 0;

    for (const orb of world.xpOrbs) {
      if (count >= MAX_XP_ORBS) break;
      const x = THREE.MathUtils.lerp(orb.prevX, orb.x, alpha);
      const z = THREE.MathUtils.lerp(orb.prevZ, orb.z, alpha);
      const bob = Math.sin(this.visualTime * 9 + orb.id) * 0.16;

      this.dummyObj.position.set(x, orb.y + bob, z);
      this.dummyObj.rotation.set(this.visualTime * 4, this.visualTime * 5 + orb.id, 0);
      this.dummyObj.scale.set(1, 1, 1);
      this.dummyObj.updateMatrix();
      this.xpOrbMesh.setMatrixAt(count, this.dummyObj.matrix);
      count += 1;
    }

    this.xpOrbMesh.count = count;
    this.xpOrbMesh.instanceMatrix.needsUpdate = true;
  }

  private spawnBurst(
    x: number,
    y: number,
    z: number,
    count: number,
    colorHex: number,
    speed: number
  ): void {
    let spawned = 0;
    for (let i = 0; i < this.particles.length && spawned < count; i += 1) {
      const p = this.particles[i];
      if (p.active) continue;
      p.active = true;
      p.x = x;
      p.y = y;
      p.z = z;
      const theta = (spawned / Math.max(1, count)) * Math.PI * 2 + Math.random() * 0.7;
      const spd = speed * (0.55 + Math.random() * 0.75);
      p.vx = Math.cos(theta) * spd;
      p.vy = 1.8 + Math.random() * 3.8;
      p.vz = Math.sin(theta) * spd;
      p.age = 0;
      p.life = 0.25 + Math.random() * 0.22;
      p.scale = 0.7 + Math.random() * 0.65;
      p.color.setHex(colorHex);
      spawned += 1;
    }
  }

  private updateFxParticles(world: ArrowSwordWorld, dt: number): void {
    if (!this.fxMesh) return;

    // 将模拟层新产生的脉冲转为 3D 爆发粒子
    for (const ev of world.fx) {
      if (this.seenFxIds.has(ev.id)) continue;
      this.seenFxIds.add(ev.id);
      if (this.seenFxIds.size > 400) {
        this.seenFxIds.clear();
      }
      if (ev.kind === 'crit') {
        this.spawnBurst(ev.x, ev.y, ev.z, 8, 0xfef08a, 5.2);
      } else if (ev.kind === 'lightning') {
        this.spawnBurst(ev.x, ev.y, ev.z, 7, 0x38bdf8, 6.0);
      } else if (ev.kind === 'kill') {
        this.spawnBurst(ev.x, ev.y, ev.z, 12, 0x34d399, 6.4);
      } else if (ev.kind === 'gate_good') {
        this.spawnBurst(ev.x, ev.y, ev.z, 14, 0x38bdf8, 6.2);
      } else if (ev.kind === 'gate_risk') {
        this.spawnBurst(ev.x, ev.y, ev.z, 14, 0xf43f5e, 6.2);
      } else if (ev.kind === 'levelup') {
        this.spawnBurst(ev.x, ev.y, ev.z, 20, 0xfbbf24, 7.5);
      } else if (ev.kind === 'hurt' || ev.kind === 'boss_slam') {
        this.spawnBurst(ev.x, ev.y, ev.z, 12, 0xef4444, 6.5);
      } else {
        this.spawnBurst(ev.x, ev.y, ev.z, 4, 0xfbbf24, 3.8);
      }
    }

    let count = 0;
    for (let i = 0; i < this.particles.length; i += 1) {
      const p = this.particles[i];
      if (!p.active) continue;
      if (dt > 0) {
        p.age += dt;
        if (p.age >= p.life) {
          p.active = false;
          continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.vy -= 11 * dt;
      }
      const s = p.scale * Math.max(0.05, 1 - p.age / p.life);
      this.dummyObj.position.set(p.x, Math.max(0.08, p.y), p.z);
      this.dummyObj.rotation.set(p.age * 8, p.age * 6, 0);
      this.dummyObj.scale.set(s, s, s);
      this.dummyObj.updateMatrix();
      this.fxMesh.setMatrixAt(count, this.dummyObj.matrix);
      this.fxMesh.setColorAt(count, p.color);
      count += 1;
    }

    this.fxMesh.count = count;
    this.fxMesh.instanceMatrix.needsUpdate = true;
    if (this.fxMesh.instanceColor) {
      this.fxMesh.instanceColor.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const rig of this.enemyRigs.values()) {
      for (const m of rig.flashMaterials) m.dispose();
      (rig.hpFill.material as THREE.Material).dispose();
    }
    this.enemyRigs.clear();

    for (const rig of this.gateRigs.values()) {
      rig.signMaterial.dispose();
      rig.curtainMaterial.dispose();
      rig.pillarMaterial.dispose();
    }
    this.gateRigs.clear();

    for (const rig of this.hazardRigs.values()) {
      (rig.boulder.material as THREE.Material).dispose();
      (rig.ring.material as THREE.Material).dispose();
    }
    this.hazardRigs.clear();

    for (const tex of this.gateSignTextureCache.values()) {
      tex.dispose();
    }
    this.gateSignTextureCache.clear();

    for (const d of this.disposables) {
      d.dispose();
    }
    this.disposables.length = 0;
    this.telegraphStrips.length = 0;
    this.telegraphMaterials.length = 0;
    this.heroOrbitSwords = [];
    this.heroFlashMaterials = [];

    if (this.envRenderTarget) {
      this.envRenderTarget.dispose();
      this.envRenderTarget = null;
    }
    if (this.pmremGenerator) {
      this.pmremGenerator.dispose();
      this.pmremGenerator = null;
    }
    if (this.renderer) {
      this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLostBound);
      this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestoredBound);
      this.renderer.dispose();
      if (this.renderer.domElement.parentElement) {
        this.renderer.domElement.parentElement.removeChild(this.renderer.domElement);
      }
      this.renderer = null;
    }
    this.scene = null;
    this.camera = null;
    this.container = null;
  }
}
