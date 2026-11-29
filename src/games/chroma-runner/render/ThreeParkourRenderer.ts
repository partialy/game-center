import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { GameRenderer } from '../../../platform/games/contracts';
import {
  DEFAULT_STICKMAN_GLTF_URL,
  GltfStickmanController,
  type StickmanLocomotionState,
} from '../../stickman-parkour/gltfStickmanAnimator';
import {
  POLARITY_THEME,
  type ChromaRunnerWorld,
  type ParkourCoin,
  type ParkourPlatform,
  type RunnerPolarity,
} from '../types';

const PLATFORM_DEPTH = 2.65;
const ARCH_SPACING = 18;
const ARCH_COUNT = 10;
const PARTICLE_POOL_SIZE = 56;

interface ParticleSlot {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  scale: number;
  color: THREE.Color;
}

interface PlatformVisual {
  group: THREE.Group;
  bodyMesh: THREE.Mesh;
  topDeckMesh: THREE.Mesh;
  frontRailMesh: THREE.Mesh;
  backRailMesh: THREE.Mesh;
  leftPodMesh: THREE.Mesh;
  rightPodMesh: THREE.Mesh;
  finishBadgeMesh: THREE.Mesh;
  assignedId: number;
}

interface CoinVisual {
  group: THREE.Group;
  assignedId: number;
}

interface StickmanRig {
  root: THREE.Group;
  pelvis: THREE.Group;
  torsoGroup: THREE.Group;
  headGroup: THREE.Group;
  leftShoulder: THREE.Group;
  leftElbow: THREE.Group;
  rightShoulder: THREE.Group;
  rightElbow: THREE.Group;
  leftHip: THREE.Group;
  leftKnee: THREE.Group;
  rightHip: THREE.Group;
  rightKnee: THREE.Group;
  scarfSegments: THREE.Mesh[];
  switchRing: THREE.Mesh;
  bodyMaterials: THREE.MeshStandardMaterial[];
  emissiveMaterials: THREE.MeshStandardMaterial[];
}

function detectSoftwareWebGl(): boolean {
  if (typeof document === 'undefined') return true;
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe/i.test(gpu);
  } catch {
    return false;
  }
}

/** 生成冷青、暖金、白色加速或终点平台的程序化顶面贴图（色彩 + 几何双编码） */
function createPlatformDeckTexture(
  polarity: RunnerPolarity | 'boost' | 'finish',
  maxAnisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  if (polarity === 'boost') {
    // 白色光能加速板：明亮纯白金属底板 + 高对比冰蓝向前双箭头冲刺导轨
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(0, 0, 256, 128);

    // 细腻金属拉丝与纯白中心导轨
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 14, 256, 100);
    ctx.fillStyle = 'rgba(148, 163, 184, 0.22)';
    for (let y = 18; y < 110; y += 8) {
      ctx.fillRect(0, y, 256, 1);
    }

    // 高对比向前冲刺双箭头 >>>（在明亮白底与 ACES 色调映射下依然锐利醒目）
    for (let x = 24; x < 256; x += 64) {
      ctx.strokeStyle = '#0284C7';
      ctx.lineWidth = 9;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(x - 16, 26);
      ctx.lineTo(x + 14, 64);
      ctx.lineTo(x - 16, 102);
      ctx.stroke();

      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(x - 16, 26);
      ctx.lineTo(x + 14, 64);
      ctx.lineTo(x - 16, 102);
      ctx.stroke();
    }

    // 两侧纯白高光边带
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 4, 256, 10);
    ctx.fillRect(0, 114, 256, 10);
  } else {
    // 深枪灰实验室金属底板
    ctx.fillStyle = '#182232';
    ctx.fillRect(0, 0, 256, 128);

    // 拉丝横向微纹理
    ctx.fillStyle = 'rgba(255,255,255,0.035)';
    for (let y = 0; y < 128; y += 4) {
      ctx.fillRect(0, y, 256, 1);
    }

    if (polarity === 'cyan') {
      // 冷青：向前箭头/波纹能量导轨（形状+颜色双重区分）
      ctx.strokeStyle = '#22D3EE';
      ctx.lineWidth = 4;
      for (let x = 24; x < 256; x += 64) {
        ctx.beginPath();
        ctx.moveTo(x - 16, 28);
        ctx.lineTo(x + 10, 64);
        ctx.lineTo(x - 16, 100);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(34, 211, 238, 0.22)';
      ctx.fillRect(0, 6, 256, 8);
      ctx.fillRect(0, 114, 256, 8);
    } else if (polarity === 'gold') {
      // 暖金：菱形/能量核心方阵纹路（与冷青折线明显区分）
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 4;
      for (let x = 32; x < 256; x += 64) {
        ctx.beginPath();
        ctx.moveTo(x, 30);
        ctx.lineTo(x + 22, 64);
        ctx.lineTo(x, 98);
        ctx.lineTo(x - 22, 64);
        ctx.closePath();
        ctx.stroke();

        ctx.fillStyle = 'rgba(245, 158, 11, 0.35)';
        ctx.beginPath();
        ctx.arc(x, 64, 6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(245, 158, 11, 0.24)';
      ctx.fillRect(0, 6, 256, 8);
      ctx.fillRect(0, 114, 256, 8);
    } else {
      // 终点安全平台：冷暖交替能量棋盘标线
      for (let x = 0; x < 256; x += 32) {
        ctx.fillStyle = (x / 32) % 2 === 0 ? '#22D3EE' : '#F59E0B';
        ctx.fillRect(x, 10, 20, 108);
      }
      ctx.fillStyle = 'rgba(11, 16, 26, 0.72)';
      ctx.fillRect(0, 32, 256, 64);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/** 程序化软径向接触阴影贴图 */
function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.28)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/** 构造 12+ 部件的复合关节 3D 火柴人（零单一原始几何占位，支持自然奔跑步态与双色变身） */
function buildArticulatedStickman(): StickmanRig {
  const root = new THREE.Group();
  const pelvis = new THREE.Group();
  pelvis.position.set(0, 0.94, 0);
  root.add(pelvis);

  const matteBodyMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.58,
    metalness: 0.35,
  });
  const limbMat = new THREE.MeshStandardMaterial({
    color: POLARITY_THEME.cyan.colorHexNum,
    roughness: 0.46,
    metalness: 0.14,
    emissive: new THREE.Color(POLARITY_THEME.cyan.emissiveHex),
    emissiveIntensity: 0.3,
  });
  const glowMat = new THREE.MeshStandardMaterial({
    color: POLARITY_THEME.cyan.colorHexNum,
    roughness: 0.28,
    metalness: 0.12,
    emissive: new THREE.Color(POLARITY_THEME.cyan.emissiveHex),
    emissiveIntensity: 0.52,
  });
  const visorMat = new THREE.MeshStandardMaterial({
    color: 0x050a14,
    roughness: 0.12,
    metalness: 0.9,
  });

  // 1. 躯干与胸口光能反应堆
  const torsoGroup = new THREE.Group();
  pelvis.add(torsoGroup);

  const spineMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.115, 0.44, 6, 12), limbMat);
  spineMesh.position.set(0, 0.29, 0);
  spineMesh.castShadow = true;
  torsoGroup.add(spineMesh);

  const chestArmor = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.28, 0.28), matteBodyMat);
  chestArmor.position.set(0.02, 0.36, 0);
  chestArmor.castShadow = true;
  torsoGroup.add(chestArmor);

  const reactorCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.105, 0), glowMat);
  reactorCore.position.set(0.14, 0.36, 0);
  torsoGroup.add(reactorCore);

  // 2. 头部 + 护目镜 + 能量光环
  const headGroup = new THREE.Group();
  headGroup.position.set(0.03, 0.68, 0);
  torsoGroup.add(headGroup);

  const headSphere = new THREE.Mesh(new THREE.SphereGeometry(0.21, 18, 16), limbMat);
  headSphere.castShadow = true;
  headGroup.add(headSphere);

  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.1, 0.26), visorMat);
  visor.position.set(0.12, 0.02, 0);
  headGroup.add(visor);

  const headHalo = new THREE.Mesh(new THREE.TorusGeometry(0.215, 0.024, 8, 20), glowMat);
  headHalo.rotation.x = Math.PI / 2;
  headHalo.position.set(0, 0.06, 0);
  headGroup.add(headHalo);

  // 3. 动态飘动光能围巾（3 段链节）
  const scarfSegments: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i += 1) {
    const seg = new THREE.Mesh(
      new THREE.BoxGeometry(0.32 - i * 0.04, 0.045, 0.14 - i * 0.02),
      glowMat
    );
    seg.position.set(-0.22 - i * 0.26, 0.54 - i * 0.03, 0);
    torsoGroup.add(seg);
    scarfSegments.push(seg);
  }

  // 4. 左右手臂（上臂 + 肘关节 + 前臂）
  const upperArmGeo = new THREE.CapsuleGeometry(0.055, 0.26, 4, 10);
  const lowerArmGeo = new THREE.CapsuleGeometry(0.048, 0.24, 4, 10);
  const jointGeo = new THREE.SphereGeometry(0.064, 10, 10);

  const buildArm = (zOffset: number) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(0, 0.48, zOffset);
    torsoGroup.add(shoulder);

    const upper = new THREE.Mesh(upperArmGeo, limbMat);
    upper.position.set(0, -0.16, 0);
    upper.castShadow = true;
    shoulder.add(upper);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.32, 0);
    shoulder.add(elbow);

    const elbowJoint = new THREE.Mesh(jointGeo, matteBodyMat);
    elbow.add(elbowJoint);

    const lower = new THREE.Mesh(lowerArmGeo, glowMat);
    lower.position.set(0, -0.15, 0);
    lower.castShadow = true;
    elbow.add(lower);

    return { shoulder, elbow };
  };

  const leftArm = buildArm(0.2);
  const rightArm = buildArm(-0.2);

  // 5. 左右双腿（大腿 + 膝关节 + 小腿 + 动能跑鞋）
  const thighGeo = new THREE.CapsuleGeometry(0.07, 0.34, 5, 10);
  const calfGeo = new THREE.CapsuleGeometry(0.058, 0.34, 5, 10);
  const bootGeo = new THREE.BoxGeometry(0.24, 0.1, 0.13);

  const buildLeg = (zOffset: number) => {
    const hip = new THREE.Group();
    hip.position.set(0, 0, zOffset);
    pelvis.add(hip);

    const thigh = new THREE.Mesh(thighGeo, limbMat);
    thigh.position.set(0, -0.22, 0);
    thigh.castShadow = true;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.set(0, -0.44, 0);
    hip.add(knee);

    const kneeJoint = new THREE.Mesh(jointGeo, matteBodyMat);
    knee.add(kneeJoint);

    const calf = new THREE.Mesh(calfGeo, limbMat);
    calf.position.set(0, -0.22, 0);
    calf.castShadow = true;
    knee.add(calf);

    const boot = new THREE.Mesh(bootGeo, glowMat);
    boot.position.set(0.05, -0.44, 0);
    boot.castShadow = true;
    knee.add(boot);

    return { hip, knee };
  };

  const leftLeg = buildLeg(0.13);
  const rightLeg = buildLeg(-0.13);

  // 6. 切色瞬间扩散的光能波纹环
  const switchRingMat = new THREE.MeshBasicMaterial({
    color: POLARITY_THEME.cyan.colorHexNum,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const switchRing = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.62, 24), switchRingMat);
  switchRing.position.set(0, 0.9, 0);
  root.add(switchRing);

  return {
    root,
    pelvis,
    torsoGroup,
    headGroup,
    leftShoulder: leftArm.shoulder,
    leftElbow: leftArm.elbow,
    rightShoulder: rightArm.shoulder,
    rightElbow: rightArm.elbow,
    leftHip: leftLeg.hip,
    leftKnee: leftLeg.knee,
    rightHip: rightLeg.hip,
    rightKnee: rightLeg.knee,
    scarfSegments,
    switchRing,
    bodyMaterials: [limbMat, glowMat],
    emissiveMaterials: [limbMat, glowMat],
  };
}

/**
 * 《光能跃迁》Three.js WebGL PBR 伪 2.5D 渲染引擎：
 * - 将纯 2D 模拟坐标映射至向屏幕内倾斜 ~15° 的 3D 光能实验室轨道
 * - 完整落实 RoomEnvironment PBR 反射、暖主光 + 冷半球光 + 匹配指数雾、12+ 部件火柴人自然步态
 * - 自动探测软件 WebGL（SwiftShader 等）并通过 fenceSync + afterDraw 节拍确保零卡死
 */
export class ThreeParkourRenderer implements GameRenderer<ChromaRunnerWorld> {
  private container: HTMLElement | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private envTexture: THREE.Texture | null = null;

  private isSoftwareGl = false;
  private disposed = false;
  private contextLost = false;

  // 场景核心组
  private trackRoot = new THREE.Group();
  private stickman!: StickmanRig;
  private gltfStickman: GltfStickmanController | null = null;
  private contactShadowMesh!: THREE.Mesh;
  private runnerPointLight!: THREE.PointLight;
  private keyLight!: THREE.DirectionalLight;

  // 对象池与场景装饰（长廊拱门使用 4 个 InstancedMesh 批处理，将 90 次绘制调用压降至 4 次）
  private platformPool: PlatformVisual[] = [];
  private coinPool: CoinVisual[] = [];
  private archMetalInst: THREE.InstancedMesh | null = null;
  private archPanelInst: THREE.InstancedMesh | null = null;
  private archStripCyanInst: THREE.InstancedMesh | null = null;
  private archStripGoldInst: THREE.InstancedMesh | null = null;
  private lastArchBaseIndex = Number.NaN;
  private finishPortalGroup: THREE.Group | null = null;
  private finishPortalX: number | null = null;

  // 粒子系统（InstancedMesh，零 GC 分配）
  private particleMesh!: THREE.InstancedMesh;
  private particles: ParticleSlot[] = [];
  private processedFxIds = new Set<number>();

  // 共享材质与贴图
  private cyanDeckTex: THREE.CanvasTexture | null = null;
  private goldDeckTex: THREE.CanvasTexture | null = null;
  private boostDeckTex: THREE.CanvasTexture | null = null;
  private finishDeckTex: THREE.CanvasTexture | null = null;
  private shadowTex: THREE.CanvasTexture | null = null;

  private matHull!: THREE.MeshStandardMaterial;
  private matHullBoost!: THREE.MeshStandardMaterial;
  private matDeckCyan!: THREE.MeshStandardMaterial;
  private matDeckGold!: THREE.MeshStandardMaterial;
  private matDeckBoost!: THREE.MeshStandardMaterial;
  private matDeckFinish!: THREE.MeshStandardMaterial;
  private matRailCyan!: THREE.MeshStandardMaterial;
  private matRailGold!: THREE.MeshStandardMaterial;
  private matRailBoost!: THREE.MeshStandardMaterial;
  private matRailFinish!: THREE.MeshStandardMaterial;
  private matCoinGold!: THREE.MeshStandardMaterial;
  private matCoinInner!: THREE.MeshStandardMaterial;
  private matArchMetal!: THREE.MeshStandardMaterial;
  private matArchStripCyan!: THREE.MeshStandardMaterial;
  private matArchStripGold!: THREE.MeshStandardMaterial;

  // 共享几何体（统一 dispose）
  private sharedGeometries: THREE.BufferGeometry[] = [];
  private sharedMaterials: THREE.Material[] = [];

  // 预分配每帧临时对象（零 GC）
  private readonly tmpVecA = new THREE.Vector3();
  private readonly tmpVecB = new THREE.Vector3();
  private readonly tmpMat4 = new THREE.Matrix4();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpColor = new THREE.Color();
  private readonly currentPolarityColor = new THREE.Color(POLARITY_THEME.cyan.colorHexNum);
  private readonly targetPolarityColor = new THREE.Color(POLARITY_THEME.cyan.colorHexNum);

  private camFollowX = 0;
  private camFollowY = 0;
  private camInitialized = false;
  private shakeTrauma = 0;
  private lastTiltDeg = -1;
  private animTime = 0;
  private boostTrailTimer = 0;
  private wasFlipSpinning = false;

  private readonly handleContextLost = (event: Event) => {
    event.preventDefault();
    this.contextLost = true;
  };

  private readonly handleContextRestored = () => {
    this.contextLost = false;
  };

  mount(container: HTMLElement): void {
    this.container = container;
    this.disposed = false;
    this.isSoftwareGl = detectSoftwareWebGl();

    const renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: false,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.5));
    // 角色已配备贴地软接触阴影与棚拍 PBR 环境光，关闭高开销二次阴影贴图渲染通道以确保稳定 60+ FPS
    renderer.shadowMap.enabled = false;

    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.setAttribute('data-testid', 'chroma-runner-webgl-canvas');
    renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost, false);
    renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored, false);

    container.innerHTML = '';
    container.appendChild(renderer.domElement);
    this.renderer = renderer;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0e1626);
    scene.fog = new THREE.FogExp2(0x0e1626, 0.0135);
    this.scene = scene;

    // 强制全设备构建 RoomEnvironment 棚拍环境贴图，保障金属拉丝与金币反射质感
    const pmrem = new THREE.PMREMGenerator(renderer);
    this.envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = this.envTexture;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(44, 16 / 9, 0.2, 220);
    camera.position.set(5, 4.2, 16.5);
    camera.lookAt(5.5, 1.4, -2.5);
    this.camera = camera;

    // 冷暖平衡三点光能实验室布光
    const hemiLight = new THREE.HemisphereLight(0x88ccff, 0x162033, 0.95);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 1.65);
    keyLight.position.set(10, 18, 12);
    keyLight.castShadow = false;
    scene.add(keyLight);
    scene.add(keyLight.target);
    this.keyLight = keyLight;

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.65);
    rimLight.position.set(-8, 9, -14);
    scene.add(rimLight);

    // 跑道倾斜根容器（围绕 Y 轴向内偏转 ~15°，呈现伪 2.5D 纵深推进视角）
    this.trackRoot = new THREE.Group();
    scene.add(this.trackRoot);

    this.initMaterialsAndTextures(renderer.capabilities.getMaxAnisotropy());
    this.initHeroStickman();
    this.initPoolsAndLabCorridor();

    if (!this.isSoftwareGl) {
      renderer.compile(scene, camera);
    }
  }

  private initMaterialsAndTextures(maxAnisotropy: number): void {
    const cappedAniso = Math.min(8, Math.max(1, maxAnisotropy));
    this.cyanDeckTex = createPlatformDeckTexture('cyan', cappedAniso);
    this.goldDeckTex = createPlatformDeckTexture('gold', cappedAniso);
    this.boostDeckTex = createPlatformDeckTexture('boost', cappedAniso);
    this.finishDeckTex = createPlatformDeckTexture('finish', cappedAniso);
    this.shadowTex = createContactShadowTexture();

    this.matHull = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.68,
      metalness: 0.52,
    });
    this.matHullBoost = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.36,
      metalness: 0.35,
      emissive: new THREE.Color(0x94a3b8),
      emissiveIntensity: 0.22,
    });
    this.matDeckCyan = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.cyanDeckTex,
      roughness: 0.34,
      metalness: 0.4,
      emissive: new THREE.Color(0x0a5d73),
      emissiveIntensity: 0.65,
    });
    this.matDeckGold = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.goldDeckTex,
      roughness: 0.34,
      metalness: 0.4,
      emissive: new THREE.Color(0x7c4306),
      emissiveIntensity: 0.68,
    });
    this.matDeckBoost = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.boostDeckTex,
      roughness: 0.24,
      metalness: 0.2,
      emissive: new THREE.Color(0xe2e8f0),
      emissiveIntensity: 0.52,
    });
    this.matDeckFinish = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.finishDeckTex,
      roughness: 0.28,
      metalness: 0.55,
      emissive: new THREE.Color(0x285568),
      emissiveIntensity: 0.55,
    });

    this.matRailCyan = new THREE.MeshStandardMaterial({
      color: 0x06b6d4,
      roughness: 0.2,
      metalness: 0.2,
      emissive: new THREE.Color(POLARITY_THEME.cyan.emissiveHex),
      emissiveIntensity: 0.92,
    });
    this.matRailGold = new THREE.MeshStandardMaterial({
      color: 0xd97706,
      roughness: 0.2,
      metalness: 0.2,
      emissive: new THREE.Color(POLARITY_THEME.gold.emissiveHex),
      emissiveIntensity: 0.92,
    });
    this.matRailBoost = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.14,
      metalness: 0.18,
      emissive: new THREE.Color(0xe0f2fe),
      emissiveIntensity: 0.98,
    });
    this.matRailFinish = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.18,
      metalness: 0.28,
      emissive: new THREE.Color(0x38bdf8),
      emissiveIntensity: 0.95,
    });

    this.matCoinGold = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      roughness: 0.18,
      metalness: 0.92,
      emissive: new THREE.Color(0xb45309),
      emissiveIntensity: 0.45,
    });
    this.matCoinInner = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      roughness: 0.14,
      metalness: 0.78,
      emissive: new THREE.Color(0xf59e0b),
      emissiveIntensity: 0.9,
    });

    this.matArchMetal = new THREE.MeshStandardMaterial({
      color: 0x162033,
      roughness: 0.72,
      metalness: 0.48,
    });
    this.matArchStripCyan = new THREE.MeshStandardMaterial({
      color: 0x22d3ee,
      roughness: 0.22,
      metalness: 0.2,
      emissive: new THREE.Color(0x22d3ee),
      emissiveIntensity: 0.95,
    });
    this.matArchStripGold = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      roughness: 0.22,
      metalness: 0.2,
      emissive: new THREE.Color(0xf59e0b),
      emissiveIntensity: 0.95,
    });

    this.sharedMaterials.push(
      this.matHull,
      this.matHullBoost,
      this.matDeckCyan,
      this.matDeckGold,
      this.matDeckBoost,
      this.matDeckFinish,
      this.matRailCyan,
      this.matRailGold,
      this.matRailBoost,
      this.matRailFinish,
      this.matCoinGold,
      this.matCoinInner,
      this.matArchMetal,
      this.matArchStripCyan,
      this.matArchStripGold
    );
  }

  private initHeroStickman(): void {
    // 1. 构建轻量首帧兜底火柴人（glTF 异步加载完成前确保零空白帧）与共享切色波纹环
    this.stickman = buildArticulatedStickman();
    this.trackRoot.add(this.stickman.root);

    // 2. 通过 GLTFLoader 导入含跑步 AnimationClip 的 glTF 火柴人，并由 AnimationMixer 驱动循环与速度同步
    const gltfCtrl = new GltfStickmanController();
    gltfCtrl.root.visible = false;
    this.trackRoot.add(gltfCtrl.root);
    this.gltfStickman = gltfCtrl;

    this.renderer?.domElement.setAttribute('data-stickman-gltf-loaded', 'false');
    gltfCtrl.load(DEFAULT_STICKMAN_GLTF_URL, ({ runClip }) => {
      if (this.disposed) return;
      // 加载完成后平滑切换为 glTF 模型驱动，保留切色光环独立显示
      gltfCtrl.root.visible = true;
      gltfCtrl.applyPolarityStyle(this.currentPolarityColor, 0);
      this.stickman.pelvis.visible = false;
      this.renderer?.domElement.setAttribute('data-stickman-gltf-loaded', 'true');
      this.renderer?.domElement.setAttribute('data-stickman-clip', runClip?.name ?? 'none');
    });

    // 跟随角色极性动态照亮周边平台的点光源
    this.runnerPointLight = new THREE.PointLight(POLARITY_THEME.cyan.colorHexNum, 3.2, 11, 1.8);
    this.runnerPointLight.position.set(0, 1.4, 0.9);
    this.trackRoot.add(this.runnerPointLight);

    // 脚下软接触阴影圆片（避免浮空感，提升落点空间感）
    const shadowGeo = new THREE.CircleGeometry(0.65, 24);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: this.shadowTex,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    this.sharedGeometries.push(shadowGeo);
    this.sharedMaterials.push(shadowMat);

    this.contactShadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    this.contactShadowMesh.rotation.x = -Math.PI / 2;
    this.contactShadowMesh.position.set(0, 0.02, 0);
    this.trackRoot.add(this.contactShadowMesh);
  }

  private initPoolsAndLabCorridor(): void {
    // 1. 分段光能平台对象池（5 部件复合结构：合金底座 + 纹理顶板 + 前后光能导轨 + 底面锚定推进舱）
    const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
    const podGeo = new THREE.CylinderGeometry(0.24, 0.16, 0.42, 8);
    this.sharedGeometries.push(unitBoxGeo, podGeo);

    for (let i = 0; i < 32; i += 1) {
      const group = new THREE.Group();
      group.visible = false;

      const bodyMesh = new THREE.Mesh(unitBoxGeo, this.matHull);
      bodyMesh.receiveShadow = true;
      bodyMesh.castShadow = true;
      group.add(bodyMesh);

      const topDeckMesh = new THREE.Mesh(unitBoxGeo, this.matDeckCyan);
      topDeckMesh.receiveShadow = true;
      group.add(topDeckMesh);

      const frontRailMesh = new THREE.Mesh(unitBoxGeo, this.matRailCyan);
      group.add(frontRailMesh);

      const backRailMesh = new THREE.Mesh(unitBoxGeo, this.matRailCyan);
      group.add(backRailMesh);

      const leftPodMesh = new THREE.Mesh(podGeo, this.matHull);
      group.add(leftPodMesh);

      const rightPodMesh = new THREE.Mesh(podGeo, this.matHull);
      group.add(rightPodMesh);

      const finishBadgeMesh = new THREE.Mesh(unitBoxGeo, this.matRailFinish);
      finishBadgeMesh.visible = false;
      group.add(finishBadgeMesh);

      this.trackRoot.add(group);
      this.platformPool.push({
        group,
        bodyMesh,
        topDeckMesh,
        frontRailMesh,
        backRailMesh,
        leftPodMesh,
        rightPodMesh,
        finishBadgeMesh,
        assignedId: -1,
      });
    }

    // 2. 旋转 3D 光能金币对象池（2 部件复合硬币：精简几何且仅渲染可视窗口内金币）
    const coinOuterGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.11, 12);
    coinOuterGeo.rotateX(Math.PI / 2);
    const coinInnerGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.145, 8);
    coinInnerGeo.rotateX(Math.PI / 2);
    this.sharedGeometries.push(coinOuterGeo, coinInnerGeo);

    for (let i = 0; i < 40; i += 1) {
      const group = new THREE.Group();
      group.visible = false;

      const outer = new THREE.Mesh(coinOuterGeo, this.matCoinGold);
      const inner = new THREE.Mesh(coinInnerGeo, this.matCoinInner);
      group.add(outer, inner);

      this.trackRoot.add(group);
      this.coinPool.push({ group, assignedId: -1 });
    }

    // 3. 光能实验室长廊背景架构（使用 4 个 InstancedMesh 批处理全部 10 组拱门，大幅降低 WebGL Draw Calls）
    const wallBayMat = new THREE.MeshStandardMaterial({
      color: 0x18253a,
      roughness: 0.52,
      metalness: 0.55,
      emissive: new THREE.Color(0x0c1b2e),
      emissiveIntensity: 0.45,
    });
    this.sharedMaterials.push(wallBayMat);

    // 每组拱门 5 根金属主构件（后柱 + 上下墙梁 + 顶梁 + 深渊导管）-> 1 个 InstancedMesh
    this.archMetalInst = new THREE.InstancedMesh(unitBoxGeo, this.matArchMetal, ARCH_COUNT * 5);
    this.archMetalInst.frustumCulled = false;
    this.trackRoot.add(this.archMetalInst);

    // 每组拱门 1 块实验室观察舱壁板 -> 1 个 InstancedMesh
    this.archPanelInst = new THREE.InstancedMesh(unitBoxGeo, wallBayMat, ARCH_COUNT);
    this.archPanelInst.frustumCulled = false;
    this.trackRoot.add(this.archPanelInst);

    // 冷青与暖金交替光带（各 5 组 × 3 条 = 15 实例）-> 2 个 InstancedMesh
    const halfArches = Math.ceil(ARCH_COUNT / 2);
    this.archStripCyanInst = new THREE.InstancedMesh(
      unitBoxGeo,
      this.matArchStripCyan,
      halfArches * 3
    );
    this.archStripCyanInst.frustumCulled = false;
    this.trackRoot.add(this.archStripCyanInst);

    this.archStripGoldInst = new THREE.InstancedMesh(
      unitBoxGeo,
      this.matArchStripGold,
      halfArches * 3
    );
    this.archStripGoldInst.frustumCulled = false;
    this.trackRoot.add(this.archStripGoldInst);
    this.lastArchBaseIndex = Number.NaN;

    // 4. 3D 能量粒子 InstancedMesh 池（金币飞溅 / 切色火花 / 落地尘光 / 异色碎裂）
    const shardGeo = new THREE.OctahedronGeometry(0.14, 0);
    const shardMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
    });
    this.sharedGeometries.push(shardGeo);
    this.sharedMaterials.push(shardMat);

    this.particleMesh = new THREE.InstancedMesh(shardGeo, shardMat, PARTICLE_POOL_SIZE);
    this.particleMesh.frustumCulled = false;
    this.trackRoot.add(this.particleMesh);

    this.particles = [];
    for (let i = 0; i < PARTICLE_POOL_SIZE; i += 1) {
      this.particles.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        age: 0,
        maxAge: 0.4,
        scale: 1,
        color: new THREE.Color(0xffffff),
      });
      this.tmpMat4.makeScale(0, 0, 0);
      this.particleMesh.setMatrixAt(i, this.tmpMat4);
      this.particleMesh.setColorAt(i, this.tmpColor.setHex(0x22d3ee));
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    if (this.particleMesh.instanceColor) {
      this.particleMesh.instanceColor.needsUpdate = true;
    }
  }

  private ensureFinishPortal(targetX: number, floorY: number): void {
    if (this.finishPortalGroup && this.finishPortalX === targetX) {
      this.finishPortalGroup.visible = true;
      this.finishPortalGroup.position.set(targetX, floorY, 0);
      return;
    }
    if (!this.finishPortalGroup) {
      const portal = new THREE.Group();
      const postGeo = new THREE.BoxGeometry(0.45, 5.4, 0.45);
      const archGeo = new THREE.BoxGeometry(0.55, 0.55, PLATFORM_DEPTH + 1.1);
      const beamFieldGeo = new THREE.PlaneGeometry(PLATFORM_DEPTH + 0.3, 4.9);
      this.sharedGeometries.push(postGeo, archGeo, beamFieldGeo);

      const frontPost = new THREE.Mesh(postGeo, this.matRailCyan);
      frontPost.position.set(0, 2.7, PLATFORM_DEPTH / 2 + 0.35);
      portal.add(frontPost);

      const backPost = new THREE.Mesh(postGeo, this.matRailGold);
      backPost.position.set(0, 2.7, -(PLATFORM_DEPTH / 2 + 0.35));
      portal.add(backPost);

      const topArch = new THREE.Mesh(archGeo, this.matRailFinish);
      topArch.position.set(0, 5.4, 0);
      portal.add(topArch);

      const fieldMat = new THREE.MeshBasicMaterial({
        color: 0x67e8f9,
        transparent: true,
        opacity: 0.22,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      this.sharedMaterials.push(fieldMat);
      const field = new THREE.Mesh(beamFieldGeo, fieldMat);
      field.rotation.y = Math.PI / 2;
      field.position.set(0, 2.6, 0);
      portal.add(field);

      this.trackRoot.add(portal);
      this.finishPortalGroup = portal;
    }
    this.finishPortalX = targetX;
    this.finishPortalGroup.visible = true;
    this.finishPortalGroup.position.set(targetX, floorY, 0);
  }

  resize(cssWidth: number, cssHeight: number, dpr: number): void {
    if (!this.renderer || !this.camera || this.disposed) return;
    const w = Math.max(240, Math.floor(cssWidth));
    const h = Math.max(180, Math.floor(cssHeight));
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(dpr, 1.5));
    this.renderer.setSize(w, h, false);
  }

  /**
   * 硬件 WebGL 直连原生 requestAnimationFrame（满血 60/120/144 FPS）；
   * 软件 WebGL（SwiftShader 等）通过 rAF 同步合成器提交后让出一次宏任务，既不卡死主线程也不会像 fenceSync 那样阻塞等待交换链提交。
   */
  scheduleNextFrame(cb: () => void): () => void {
    if (!this.isSoftwareGl || !this.renderer) {
      const rafId = window.requestAnimationFrame(() => cb());
      return () => window.cancelAnimationFrame(rafId);
    }

    let rafId: number | null = null;
    let timerId: number | null = null;
    let cancelled = false;

    rafId = window.requestAnimationFrame(() => {
      rafId = null;
      if (cancelled) return;
      timerId = window.setTimeout(() => {
        timerId = null;
        if (!cancelled) cb();
      }, 0);
    });

    return () => {
      cancelled = true;
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
    };
  }

  render(
    _ctx: CanvasRenderingContext2D | null,
    world: ChromaRunnerWorld,
    realDtSeconds: number,
    interpolationAlpha = 1
  ): void {
    if (!this.renderer || !this.scene || !this.camera || this.disposed || this.contextLost) {
      return;
    }

    const dt = Math.max(0, Math.min(0.05, realDtSeconds));
    const alpha = Math.max(0, Math.min(1, interpolationAlpha));
    this.animTime += dt;

    const r = world.runner;
    const renderX = THREE.MathUtils.lerp(r.prevX, r.x, alpha);
    const renderY = THREE.MathUtils.lerp(r.prevY, r.y, alpha);

    // 白色加速板箭头贴图向前流动，增强加速识别度
    if (this.boostDeckTex) {
      this.boostDeckTex.offset.x = (this.boostDeckTex.offset.x - dt * 1.45) % 1;
    }

    // 1. 同步伪 2.5D 向屏幕内倾斜角（默认 +15°，角色向右前方斜入屏幕纵深前进）
    if (this.lastTiltDeg !== world.cameraTiltDeg) {
      this.lastTiltDeg = world.cameraTiltDeg;
      this.trackRoot.rotation.y = THREE.MathUtils.degToRad(world.cameraTiltDeg);
    }

    // 2. 同步可视窗口内的分段平台、终点传送门、金币对象池与 InstancedMesh 长廊
    this.syncPlatforms(world.platforms, renderX);
    this.syncCoins(world.coins, renderX);
    this.syncLabArches(renderX);

    const finishPlat = world.platforms.find((p) => p.isFinish);
    if (finishPlat && world.targetMeters !== null) {
      this.ensureFinishPortal(Math.max(finishPlat.xStart + 2.5, world.targetMeters), finishPlat.y);
    } else if (this.finishPortalGroup) {
      this.finishPortalGroup.visible = false;
    }

    // 3. 同步火柴人插值位置、AnimationMixer 动画、颜色切换与接触阴影
    this.syncStickman(world, dt, renderX, renderY);

    // 4. 触发并更新 3D 能量爆发粒子
    this.consumeFxEvents(world);
    this.updateParticles(dt);

    // 5. 平滑阻尼追焦摄像机与主光（始终聚焦前方 2~3 段倾斜平台）
    this.updateCameraAndLights(world, dt, renderX, renderY);

    this.renderer.render(this.scene, this.camera);
  }

  private syncPlatforms(platforms: ParkourPlatform[], runnerX: number): void {
    const minX = runnerX - 14;
    const maxX = runnerX + 58;
    let poolIdx = 0;

    for (let i = 0; i < platforms.length && poolIdx < this.platformPool.length; i += 1) {
      const p = platforms[i];
      if (p.xEnd < minX || p.xStart > maxX) continue;

      const v = this.platformPool[poolIdx++];
      v.group.visible = true;
      if (v.assignedId === p.id) {
        continue;
      }
      v.assignedId = p.id;

      const len = Math.max(0.5, p.xEnd - p.xStart);
      const cx = (p.xStart + p.xEnd) * 0.5;
      v.group.position.set(cx, p.y, 0);

      // 合金厚底座（白色加速平台使用亮银白底座强化辨识度）
      const hullMat = p.isSpeedBoost ? this.matHullBoost : this.matHull;
      if (v.bodyMesh.material !== hullMat) {
        v.bodyMesh.material = hullMat;
      }
      const bodyH = Math.max(0.35, p.thickness - 0.14);
      v.bodyMesh.scale.set(len, bodyH, PLATFORM_DEPTH - 0.16);
      v.bodyMesh.position.set(0, -0.14 - bodyH * 0.5, 0);

      // 纹理能量顶板
      v.topDeckMesh.scale.set(len, 0.14, PLATFORM_DEPTH);
      v.topDeckMesh.position.set(0, -0.07, 0);
      const deckMat = p.isFinish
        ? this.matDeckFinish
        : p.isSpeedBoost
        ? this.matDeckBoost
        : p.color === 'cyan'
        ? this.matDeckCyan
        : this.matDeckGold;
      if (v.topDeckMesh.material !== deckMat) {
        v.topDeckMesh.material = deckMat;
      }

      // 前后发光能量边轨
      const railMat = p.isFinish
        ? this.matRailFinish
        : p.isSpeedBoost
        ? this.matRailBoost
        : p.color === 'cyan'
        ? this.matRailCyan
        : this.matRailGold;
      v.frontRailMesh.material = railMat;
      v.backRailMesh.material = railMat;
      v.frontRailMesh.scale.set(len + 0.06, 0.16, 0.12);
      v.frontRailMesh.position.set(0, -0.06, PLATFORM_DEPTH * 0.5 + 0.04);
      v.backRailMesh.scale.set(len + 0.06, 0.16, 0.12);
      v.backRailMesh.position.set(0, -0.06, -(PLATFORM_DEPTH * 0.5 + 0.04));

      // 底面悬浮锚点推进舱
      const podOffset = Math.min(len * 0.34, len * 0.5 - 0.65);
      v.leftPodMesh.position.set(-Math.max(0.4, podOffset), -p.thickness - 0.18, 0);
      v.rightPodMesh.position.set(Math.max(0.4, podOffset), -p.thickness - 0.18, 0);
      v.finishBadgeMesh.visible = false;
    }

    for (let i = poolIdx; i < this.platformPool.length; i += 1) {
      if (this.platformPool[i].group.visible) {
        this.platformPool[i].group.visible = false;
        this.platformPool[i].assignedId = -1;
      }
    }
  }

  private syncCoins(coins: ParkourCoin[], runnerX: number): void {
    const minX = runnerX - 10;
    const maxX = runnerX + 54;
    let idx = 0;
    for (let i = 0; i < coins.length && idx < this.coinPool.length; i += 1) {
      const c = coins[i];
      if (c.collected || c.x < minX) continue;
      if (c.x > maxX) break;
      const v = this.coinPool[idx++];
      v.group.visible = true;
      v.assignedId = c.id;
      const bob = Math.sin(this.animTime * 4.2 + c.phaseOffset) * 0.14;
      v.group.position.set(c.x, c.y + bob, 0);
      v.group.rotation.y = this.animTime * 3.1 + c.phaseOffset;
    }
    for (let i = idx; i < this.coinPool.length; i += 1) {
      if (this.coinPool[i].group.visible) {
        this.coinPool[i].group.visible = false;
        this.coinPool[i].assignedId = -1;
      }
    }
  }

  private setInstBox(
    mesh: THREE.InstancedMesh,
    index: number,
    px: number,
    py: number,
    pz: number,
    sx: number,
    sy: number,
    sz: number
  ): void {
    this.tmpVecA.set(px, py, pz);
    this.tmpScale.set(sx, sy, sz);
    this.tmpQuat.identity();
    this.tmpMat4.compose(this.tmpVecA, this.tmpQuat, this.tmpScale);
    mesh.setMatrixAt(index, this.tmpMat4);
  }

  private syncLabArches(runnerX: number): void {
    if (
      !this.archMetalInst ||
      !this.archPanelInst ||
      !this.archStripCyanInst ||
      !this.archStripGoldInst
    ) {
      return;
    }
    const baseIndex = Math.floor((runnerX - 24) / ARCH_SPACING);
    if (baseIndex === this.lastArchBaseIndex) {
      return;
    }
    this.lastArchBaseIndex = baseIndex;

    let metalIdx = 0;
    let cyanIdx = 0;
    let goldIdx = 0;

    for (let i = 0; i < ARCH_COUNT; i += 1) {
      const worldSlot = baseIndex + i;
      const archX = worldSlot * ARCH_SPACING;

      // 5 根金属主结构
      this.setInstBox(this.archMetalInst, metalIdx++, archX, 1.5, -7.2, 0.85, 22, 0.95);
      this.setInstBox(
        this.archMetalInst,
        metalIdx++,
        archX + ARCH_SPACING * 0.5,
        5.4,
        -7.6,
        ARCH_SPACING + 0.4,
        0.52,
        0.45
      );
      this.setInstBox(
        this.archMetalInst,
        metalIdx++,
        archX + ARCH_SPACING * 0.5,
        -2.6,
        -7.6,
        ARCH_SPACING + 0.4,
        0.52,
        0.45
      );
      this.setInstBox(this.archMetalInst, metalIdx++, archX, 12.2, -2.5, 0.85, 1.0, 14.5);
      this.setInstBox(
        this.archMetalInst,
        metalIdx++,
        archX,
        -10.5,
        -5.2,
        ARCH_SPACING + 0.5,
        0.28,
        0.55
      );

      // 观察舱壁板
      this.setInstBox(
        this.archPanelInst,
        i,
        archX + ARCH_SPACING * 0.5,
        1.8,
        -8.1,
        ARCH_SPACING * 0.58,
        2.4,
        0.18
      );

      // 交替冷青 / 暖金发光装饰带
      const isCyan = (worldSlot & 1) === 0;
      const stripMesh = isCyan ? this.archStripCyanInst : this.archStripGoldInst;
      const baseStrip = isCyan ? cyanIdx : goldIdx;
      if (isCyan) {
        cyanIdx += 3;
      } else {
        goldIdx += 3;
      }
      this.setInstBox(stripMesh, baseStrip, archX + 0.38, 1.5, -6.65, 0.24, 17, 0.24);
      this.setInstBox(
        stripMesh,
        baseStrip + 1,
        archX + ARCH_SPACING * 0.5,
        5.05,
        -7.35,
        (ARCH_SPACING + 0.5) * 0.75,
        0.28 * 0.22,
        0.55 * 0.22
      );
      this.setInstBox(
        stripMesh,
        baseStrip + 2,
        archX,
        -10.32,
        -5.2,
        ARCH_SPACING + 0.5,
        0.28 * 0.25,
        0.55 * 0.25
      );
    }

    this.archMetalInst.instanceMatrix.needsUpdate = true;
    this.archPanelInst.instanceMatrix.needsUpdate = true;
    this.archStripCyanInst.instanceMatrix.needsUpdate = true;
    this.archStripGoldInst.instanceMatrix.needsUpdate = true;
  }

  private syncStickman(
    world: ChromaRunnerWorld,
    dt: number,
    renderX: number,
    renderY: number
  ): void {
    const r = world.runner;
    const rig = this.stickman;
    const gltfCtrl = this.gltfStickman;
    const useGltf = Boolean(gltfCtrl?.isLoaded);

    // 死亡后隐藏火柴人本体（由粒子碎裂替代）
    rig.root.visible = r.alive;
    rig.root.position.set(renderX, renderY, 0);
    if (gltfCtrl) {
      gltfCtrl.root.visible = r.alive && useGltf;
      gltfCtrl.root.position.set(renderX, renderY, 0);
    }

    // 双色材质丝滑切换（<= 70ms 极速响应）
    const theme = POLARITY_THEME[r.color];
    this.targetPolarityColor.setHex(theme.colorHexNum);
    const colorAlpha = 1 - Math.exp(-26 * Math.max(dt, 0.001));
    this.currentPolarityColor.lerp(this.targetPolarityColor, colorAlpha);

    if (useGltf && gltfCtrl) {
      gltfCtrl.applyPolarityStyle(this.currentPolarityColor, r.boostBlend);
    } else {
      for (const mat of rig.emissiveMaterials) {
        mat.emissive.copy(this.currentPolarityColor);
      }
      for (const mat of rig.bodyMaterials) {
        mat.color.copy(this.currentPolarityColor);
      }
      // 加速状态下小幅增强自发光能量质感，同时保留冷青/暖金极性清晰可辨
      const boostGlow = r.boostBlend * 0.24;
      if (rig.emissiveMaterials[0]) rig.emissiveMaterials[0].emissiveIntensity = 0.3 + boostGlow;
      if (rig.emissiveMaterials[1]) rig.emissiveMaterials[1].emissiveIntensity = 0.52 + boostGlow * 1.25;
    }
    this.runnerPointLight.color.copy(this.currentPolarityColor);
    this.runnerPointLight.position.set(renderX + 0.6, renderY + 1.5, 1.15);

    // 加速尾迹流光粒子
    if (r.alive && r.boostBlend > 0.12) {
      this.boostTrailTimer += dt;
      if (this.boostTrailTimer >= 0.055) {
        this.boostTrailTimer = 0;
        this.spawnBurst(renderX - 0.35, renderY + 0.65, 2, 0xe0f2fe, 2.2, 0.24);
      }
    } else {
      this.boostTrailTimer = 0;
    }

    // 切色瞬间光环脉冲
    const ringMat = rig.switchRing.material as THREE.MeshBasicMaterial;
    if (r.switchFlash > 0.02) {
      const prog = 1 - r.switchFlash;
      rig.switchRing.visible = true;
      rig.switchRing.scale.setScalar(1 + prog * 2.2);
      ringMat.color.copy(this.currentPolarityColor);
      ringMat.opacity = r.switchFlash * 0.8;
    } else {
      rig.switchRing.visible = false;
    }

    // 落地弹性缩放同步至角色根节点
    const squashY = 1 - r.landingSquash * 0.2;
    const squashXZ = 1 + r.landingSquash * 0.12;
    rig.root.scale.set(squashXZ, squashY, squashXZ);
    if (gltfCtrl) {
      gltfCtrl.root.scale.set(squashXZ, squashY, squashXZ);
    }

    // glTF 加载就绪后：完全由 AnimationMixer + AnimationClip 驱动循环跑步与空中状态，并与角色速度平滑同步
    if (useGltf && gltfCtrl) {
      let locomotionState: StickmanLocomotionState = 'run';
      if (!r.grounded) {
        if (r.fastFalling) {
          locomotionState = 'fast_fall';
        } else if (r.flipSpinning) {
          locomotionState = 'flip';
        } else {
          locomotionState = r.vy > 0 ? 'jump_rise' : 'jump_fall';
        }
      }
      gltfCtrl.update({
        dt,
        speed: r.vx,
        state: locomotionState,
        boostBlend: r.boostBlend,
        flipAngle: r.flipAngle,
      });
    } else {
      this.updateFallbackProceduralPose(world, dt);
    }

    // 脚下接触阴影圆片（按距地面高度动态缩放透明度）
    if (r.alive && world.shadowFloorY !== null) {
      const heightAboveFloor = Math.max(0, renderY - world.shadowFloorY);
      const vis = Math.max(0, 1 - heightAboveFloor / 6.5);
      this.contactShadowMesh.visible = vis > 0.04;
      this.contactShadowMesh.position.set(renderX, world.shadowFloorY + 0.025, 0);
      const s = 0.55 + vis * 0.65;
      this.contactShadowMesh.scale.set(s * 1.25, s * 0.85, 1);
      (this.contactShadowMesh.material as THREE.MeshBasicMaterial).opacity = vis * 0.58;
    } else {
      this.contactShadowMesh.visible = false;
    }
  }

  /** glTF 模型首帧异步加载期间的轻量兜底关节姿态更新 */
  private updateFallbackProceduralPose(world: ChromaRunnerWorld, dt: number): void {
    const r = world.runner;
    const rig = this.stickman;
    const dampDt = Math.max(dt, 1 / 60);
    const limbLambda = r.grounded ? 18 : 13;
    const coreLambda = 14;

    let targetPelvisY = 0.94;
    let targetPelvisZ = -0.16;
    let targetPelvisYaw = 0;
    let targetTorsoZ = -0.08;
    let targetTorsoYaw = 0;
    let targetHeadZ = 0.18;
    let targetLeftHip = 0;
    let targetLeftKnee = -0.22;
    let targetRightHip = 0;
    let targetRightKnee = -0.22;
    let targetLeftShoulder = 0;
    let targetLeftElbow = 0.6;
    let targetRightShoulder = 0;
    let targetRightElbow = 0.6;

    if (r.grounded) {
      // 平滑冲刺跑步周期：无尖点起伏、无硬截断膝屈、加入自然骨盆/肩部反扭动
      const p = r.stridePhase;
      const boostLean = r.boostBlend * 0.1;
      const strideAmp = 0.78 + r.boostBlend * 0.12;

      targetPelvisY = 0.94 + (0.5 - 0.5 * Math.cos(2 * p)) * 0.065;
      targetPelvisZ = -0.16 - boostLean;
      targetPelvisYaw = -Math.sin(p) * 0.07;
      targetTorsoZ = -0.08 - Math.cos(2 * p) * 0.025 - boostLean * 0.55;
      targetTorsoYaw = Math.sin(p) * 0.13;
      targetHeadZ = 0.18 + boostLean * 0.7;

      const leftSwing = Math.sin(p) * strideAmp;
      const rightSwing = Math.sin(p + Math.PI) * strideAmp;
      const leftKneeCurve = 0.5 + 0.5 * Math.sin(p - 1.25);
      const rightKneeCurve = 0.5 + 0.5 * Math.sin(p + Math.PI - 1.25);

      targetLeftHip = leftSwing;
      targetLeftKnee = -(0.14 + leftKneeCurve * leftKneeCurve * 1.12);
      targetRightHip = rightSwing;
      targetRightKnee = -(0.14 + rightKneeCurve * rightKneeCurve * 1.12);

      // 双臂自然反相摆动与平滑屈肘
      const leftElbowCurve = 0.5 + 0.5 * Math.sin(p + Math.PI);
      const rightElbowCurve = 0.5 + 0.5 * Math.sin(p);
      targetLeftShoulder = Math.sin(p + Math.PI) * 0.68;
      targetLeftElbow = 0.52 + leftElbowCurve * 0.66;
      targetRightShoulder = Math.sin(p) * 0.68;
      targetRightElbow = 0.52 + rightElbowCurve * 0.66;
    } else if (r.fastFalling) {
      // 空中速降俯冲姿态：双臂后掠、双腿并拢微屈
      targetPelvisY = 0.94;
      targetPelvisZ = -0.38;
      targetTorsoZ = -0.14;
      targetHeadZ = 0.3;
      targetLeftHip = 0.24;
      targetLeftKnee = -0.62;
      targetRightHip = -0.08;
      targetRightKnee = -0.45;
      targetLeftShoulder = -1.15;
      targetLeftElbow = 0.28;
      targetRightShoulder = -1.0;
      targetRightElbow = 0.28;
    } else if (r.flipSpinning) {
      // 二段跳空中团身前空翻
      targetPelvisY = 0.98;
      targetTorsoZ = -0.32;
      targetHeadZ = 0.1;
      targetLeftHip = 1.08;
      targetLeftKnee = -1.45;
      targetRightHip = 0.92;
      targetRightKnee = -1.38;
      targetLeftShoulder = 0.85;
      targetLeftElbow = 1.15;
      targetRightShoulder = 0.78;
      targetRightElbow = 1.08;
    } else {
      // 普通起跳 / 滞空舒展姿态（按垂直速度平滑连续过渡，无升降突变）
      const airT = THREE.MathUtils.clamp((r.vy + 10) / 22, 0, 1);
      targetPelvisY = 0.96;
      targetPelvisZ = THREE.MathUtils.lerp(-0.22, -0.09, airT);
      targetTorsoZ = THREE.MathUtils.lerp(-0.14, -0.05, airT);
      targetHeadZ = 0.14;
      targetLeftHip = THREE.MathUtils.lerp(0.32, 0.68, airT);
      targetLeftKnee = THREE.MathUtils.lerp(-0.48, -0.96, airT);
      targetRightHip = THREE.MathUtils.lerp(-0.22, -0.52, airT);
      targetRightKnee = THREE.MathUtils.lerp(-0.62, -0.34, airT);
      targetLeftShoulder = THREE.MathUtils.lerp(-0.55, 0.78, airT);
      targetLeftElbow = 0.48;
      targetRightShoulder = THREE.MathUtils.lerp(0.38, -0.64, airT);
      targetRightElbow = 0.52;
    }

    // 结束前空翻时把骨盆角度归整到 [-π, π]，确保平滑衔接跑步倾角
    if (this.wasFlipSpinning && !r.flipSpinning) {
      rig.pelvis.rotation.z = 0;
    }
    this.wasFlipSpinning = r.flipSpinning;

    rig.pelvis.position.y = THREE.MathUtils.damp(rig.pelvis.position.y, targetPelvisY, coreLambda, dampDt);
    rig.pelvis.rotation.z = r.flipSpinning
      ? -r.flipAngle
      : THREE.MathUtils.damp(rig.pelvis.rotation.z, targetPelvisZ, coreLambda, dampDt);
    rig.pelvis.rotation.y = THREE.MathUtils.damp(rig.pelvis.rotation.y, targetPelvisYaw, coreLambda, dampDt);
    rig.torsoGroup.rotation.z = THREE.MathUtils.damp(rig.torsoGroup.rotation.z, targetTorsoZ, coreLambda, dampDt);
    rig.torsoGroup.rotation.y = THREE.MathUtils.damp(rig.torsoGroup.rotation.y, targetTorsoYaw, coreLambda, dampDt);
    rig.headGroup.rotation.z = THREE.MathUtils.damp(rig.headGroup.rotation.z, targetHeadZ, coreLambda, dampDt);

    rig.leftHip.rotation.z = THREE.MathUtils.damp(rig.leftHip.rotation.z, targetLeftHip, limbLambda, dampDt);
    rig.leftKnee.rotation.z = THREE.MathUtils.damp(rig.leftKnee.rotation.z, targetLeftKnee, limbLambda, dampDt);
    rig.rightHip.rotation.z = THREE.MathUtils.damp(rig.rightHip.rotation.z, targetRightHip, limbLambda, dampDt);
    rig.rightKnee.rotation.z = THREE.MathUtils.damp(rig.rightKnee.rotation.z, targetRightKnee, limbLambda, dampDt);

    rig.leftShoulder.rotation.z = THREE.MathUtils.damp(rig.leftShoulder.rotation.z, targetLeftShoulder, limbLambda, dampDt);
    rig.leftElbow.rotation.z = THREE.MathUtils.damp(rig.leftElbow.rotation.z, targetLeftElbow, limbLambda, dampDt);
    rig.rightShoulder.rotation.z = THREE.MathUtils.damp(rig.rightShoulder.rotation.z, targetRightShoulder, limbLambda, dampDt);
    rig.rightElbow.rotation.z = THREE.MathUtils.damp(rig.rightElbow.rotation.z, targetRightElbow, limbLambda, dampDt);

    // 光能围巾柔和波浪飘动（频率与幅度阻尼平滑，无高频抽动）
    const scarfFreq = 7.8 + r.boostBlend * 4.2;
    for (let i = 0; i < rig.scarfSegments.length; i += 1) {
      const seg = rig.scarfSegments[i];
      const wave = Math.sin(this.animTime * scarfFreq - i * 0.95) * (0.032 + i * 0.022);
      const targetY = 0.53 - i * 0.032 + wave;
      const targetRot = wave * 1.25 + (r.grounded ? 0.04 : THREE.MathUtils.clamp(-r.vy * 0.012, -0.22, 0.22));
      seg.position.y = THREE.MathUtils.damp(seg.position.y, targetY, 14, dampDt);
      seg.rotation.z = THREE.MathUtils.damp(seg.rotation.z, targetRot, 14, dampDt);
    }
  }

  private consumeFxEvents(world: ChromaRunnerWorld): void {
    if (world.fxEvents.length === 0 && this.processedFxIds.size > 0) {
      this.processedFxIds.clear();
      return;
    }
    for (const fx of world.fxEvents) {
      if (this.processedFxIds.has(fx.id)) continue;
      this.processedFxIds.add(fx.id);

      const hex = POLARITY_THEME[fx.color].colorHexNum;
      if (fx.kind === 'coin') {
        this.spawnBurst(fx.x, fx.y, 6, 0xfacc15, 3.8, 0.36);
      } else if (fx.kind === 'switch') {
        this.spawnBurst(fx.x, fx.y, 7, hex, 4.4, 0.34);
      } else if (fx.kind === 'double_jump') {
        this.spawnBurst(fx.x, fx.y, 8, hex, 3.6, 0.36);
      } else if (fx.kind === 'boost') {
        this.spawnBurst(fx.x, fx.y, 12, 0xe0f2fe, 5.4, 0.44);
        this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.16);
      } else if (fx.kind === 'land') {
        this.spawnBurst(fx.x, fx.y, 6, hex, 2.8, 0.3);
        this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.22);
      } else if (fx.kind === 'death') {
        this.spawnBurst(fx.x, fx.y, 24, hex, 8.2, 0.72);
        this.shakeTrauma = 1.0;
      }
    }
    if (this.processedFxIds.size > 120) {
      this.processedFxIds.clear();
    }
  }

  private spawnBurst(
    x: number,
    y: number,
    count: number,
    colorHex: number,
    speed: number,
    maxAge: number
  ): void {
    let spawned = 0;
    for (let i = 0; i < this.particles.length && spawned < count; i += 1) {
      const p = this.particles[i];
      if (p.active) continue;
      p.active = true;
      p.age = 0;
      p.maxAge = maxAge * (0.75 + Math.random() * 0.45);
      p.scale = 0.65 + Math.random() * 0.75;
      p.pos.set(x, y, (Math.random() - 0.5) * 0.6);
      const angle = (Math.PI * 2 * spawned) / count + (Math.random() - 0.5) * 0.5;
      const spd = speed * (0.55 + Math.random() * 0.65);
      p.vel.set(Math.cos(angle) * spd, Math.sin(angle) * spd + 1.8, (Math.random() - 0.5) * spd * 0.6);
      p.color.setHex(colorHex);
      spawned += 1;
    }
  }

  private updateParticles(dt: number): void {
    let anyChanged = false;
    for (let i = 0; i < this.particles.length; i += 1) {
      const p = this.particles[i];
      if (!p.active) continue;
      anyChanged = true;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        this.tmpMat4.makeScale(0, 0, 0);
        this.particleMesh.setMatrixAt(i, this.tmpMat4);
        continue;
      }
      p.vel.y -= 18 * dt;
      p.pos.addScaledVector(p.vel, dt);
      const life = 1 - p.age / p.maxAge;
      const s = p.scale * life;
      this.tmpScale.set(s, s, s);
      this.tmpQuat.setFromAxisAngle(this.tmpVecA.set(0.4, 1, 0.2).normalize(), p.age * 8);
      this.tmpMat4.compose(p.pos, this.tmpQuat, this.tmpScale);
      this.particleMesh.setMatrixAt(i, this.tmpMat4);
      this.particleMesh.setColorAt(i, p.color);
    }
    if (anyChanged) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
      if (this.particleMesh.instanceColor) {
        this.particleMesh.instanceColor.needsUpdate = true;
      }
    }
  }

  private updateCameraAndLights(
    world: ChromaRunnerWorld,
    dt: number,
    renderX: number,
    renderY: number
  ): void {
    if (!this.camera) return;
    const r = world.runner;

    // 当重开导致 x 瞬间回 0 时立即复位摄像机，避免长距离拉回闪烁
    if (!this.camInitialized || Math.abs(renderX - this.camFollowX) > 20) {
      this.camFollowX = renderX;
      this.camFollowY = renderY;
      this.camInitialized = true;
    } else {
      const dampDt = Math.max(dt, 0.001);
      // 水平方向直接同步插值位置（彻底消除追焦相位抖动），垂直方向柔和阻尼跟随
      this.camFollowX = renderX;
      this.camFollowY = THREE.MathUtils.damp(this.camFollowY, renderY, 6.2, dampDt);
    }

    // 根据跑道倾斜角把角色跟随锚点从局部轨道坐标变换到世界坐标
    const tiltRad = THREE.MathUtils.degToRad(world.cameraTiltDeg);
    const cosT = Math.cos(tiltRad);
    const sinT = Math.sin(tiltRad);

    // 摄像机焦点放在角色前方 +8.6m 处，使火柴人处于画面左 1/4~1/3，前方 2~3 段 15° 纵深双色平台与缺口一览无遗
    const wideAspectPullback = this.camera.aspect > 1.8 ? (this.camera.aspect - 1.8) * 5.2 : 0;
    const lookTrackX = this.camFollowX + 8.6;
    const lookWorldX = lookTrackX * cosT;
    const lookWorldZ = -lookTrackX * sinT;
    const lookWorldY = this.camFollowY + 1.55;

    // 摄像机位于焦点斜前上方，略带垂直俯视以清晰辨认平台深度、色彩与顶面纹路
    const camTrackX = this.camFollowX + 6.6;
    const camWorldX = camTrackX * cosT;
    const camWorldZ = -camTrackX * sinT + 20.6 + wideAspectPullback;
    const camWorldY = this.camFollowY + 4.25;

    // 落地与死亡微震动（trauma^2 衰减）
    let shakeX = 0;
    let shakeY = 0;
    if (this.shakeTrauma > 0.01) {
      const mag = this.shakeTrauma * this.shakeTrauma * 0.32;
      shakeX = Math.sin(this.animTime * 47) * mag;
      shakeY = Math.cos(this.animTime * 53) * mag;
      this.shakeTrauma = Math.max(0, this.shakeTrauma - dt * 2.6);
    }

    this.camera.position.set(camWorldX + shakeX, camWorldY + shakeY, camWorldZ);
    this.tmpVecB.set(lookWorldX, lookWorldY, lookWorldZ);
    this.camera.lookAt(this.tmpVecB);

    // 随速度与白色加速平台平滑拓宽 FOV 强化冲刺张力
    const targetFov = THREE.MathUtils.clamp(
      44 + (world.currentSpeed - 10) * 0.38 + r.boostBlend * 4.8,
      44,
      55
    );
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 4.5, Math.max(dt, 0.001));
      this.camera.updateProjectionMatrix();
    }

    // 主方向光紧跟角色世界坐标
    this.keyLight.position.set(lookWorldX + 4, lookWorldY + 15, lookWorldZ + 11);
    this.keyLight.target.position.set(lookWorldX, lookWorldY - 1, lookWorldZ);
    this.keyLight.target.updateMatrixWorld();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    for (const geo of this.sharedGeometries) {
      geo.dispose();
    }
    this.sharedGeometries.length = 0;

    for (const mat of this.sharedMaterials) {
      mat.dispose();
    }
    this.sharedMaterials.length = 0;

    this.gltfStickman?.dispose();
    this.gltfStickman = null;

    if (this.stickman) {
      this.stickman.root.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          mesh.geometry?.dispose();
          if (Array.isArray(mesh.material)) {
            mesh.material.forEach((m) => m.dispose());
          } else {
            mesh.material?.dispose();
          }
        }
      });
    }

    this.cyanDeckTex?.dispose();
    this.goldDeckTex?.dispose();
    this.boostDeckTex?.dispose();
    this.finishDeckTex?.dispose();
    this.shadowTex?.dispose();
    this.envTexture?.dispose();

    if (this.renderer) {
      this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
      this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);
      this.renderer.dispose();
      this.renderer.domElement.remove();
      this.renderer = null;
    }

    this.scene = null;
    this.camera = null;
    this.container = null;
    this.platformPool = [];
    this.coinPool = [];
    this.archMetalInst = null;
    this.archPanelInst = null;
    this.archStripCyanInst = null;
    this.archStripGoldInst = null;
    this.finishPortalGroup = null;
  }
}
