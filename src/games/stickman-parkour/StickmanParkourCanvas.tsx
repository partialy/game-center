import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  DEFAULT_STICKMAN_GLTF_URL,
  GltfStickmanController,
  type StickmanLocomotionState,
} from './gltfStickmanAnimator';

export interface StickmanParkourSceneContext {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  trackRoot: THREE.Group;
  stickmanRoot: THREE.Group;
  getAnimationMixer: () => THREE.AnimationMixer | null;
  getAnimationClips: () => readonly THREE.AnimationClip[];
}

export interface StickmanParkourCanvasProps {
  /** 伪 2.5D 赛道向屏幕纵深倾斜的角度（度），默认 15° */
  tiltDeg?: number;
  /** 火柴人当前奔跑速度（m/s），驱动角色位移与 AnimationMixer.timeScale 平滑同步，默认 11.5 */
  runnerSpeed?: number;
  /** 包含跑步动作序列的 glTF/GLB 模型路径，默认 '/models/stickman-runner.glb' */
  modelUrl?: string;
  /** 当前角色动作状态，默认 'run' */
  locomotionState?: StickmanLocomotionState;
  /** 容器自定义样式类 */
  className?: string;
  /** Three.js 场景初始化完成后的回调（便于外部挂载扩展逻辑） */
  onReady?: (context: StickmanParkourSceneContext) => void;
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

/**
 * 基础 Three.js 伪 2.5D 火柴人跑酷容器组件：
 * - 集成 WebGLRenderer、PerspectiveCamera 与 RoomEnvironment PBR 照明
 * - 将 2D 跑酷平面绕 Y 轴向屏幕纵深倾斜 15°（可配置）
 * - 通过 GLTFLoader 导入含跑步动作序列的 glTF 模型，并使用 AnimationMixer + AnimationClip 循环播放且与角色速度平滑同步
 * - 完整响应容器 ResizeObserver 与窗口 resize 事件，并在卸载时彻底释放 GPU 资源
 */
export function StickmanParkourCanvas({
  tiltDeg = 15,
  runnerSpeed = 11.5,
  modelUrl = DEFAULT_STICKMAN_GLTF_URL,
  locomotionState = 'run',
  className = 'w-full h-full',
  onReady,
}: StickmanParkourCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const tiltRef = useRef(tiltDeg);
  const speedRef = useRef(runnerSpeed);
  const stateRef = useRef<StickmanLocomotionState>(locomotionState);
  const onReadyRef = useRef(onReady);

  tiltRef.current = tiltDeg;
  speedRef.current = runnerSpeed;
  stateRef.current = locomotionState;
  onReadyRef.current = onReady;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGl();
    let disposed = false;
    let contextLost = false;
    let cancelNextFrame: (() => void) | null = null;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: false,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.shadowMap.enabled = false;

    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.setAttribute('data-testid', 'stickman-parkour-webgl-canvas');
    renderer.domElement.setAttribute('data-stickman-gltf-loaded', 'false');

    const handleContextLost = (event: Event) => {
      event.preventDefault();
      contextLost = true;
    };
    const handleContextRestored = () => {
      contextLost = false;
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost, false);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored, false);

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0e1626);
    scene.fog = new THREE.FogExp2(0x0e1626, 0.015);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTexture;
    pmrem.dispose();

    const initRect = container.getBoundingClientRect();
    const initW = Math.max(240, Math.floor(initRect.width || window.innerWidth || 960));
    const initH = Math.max(180, Math.floor(initRect.height || window.innerHeight || 540));

    const camera = new THREE.PerspectiveCamera(44, initW / initH, 0.2, 200);
    renderer.setSize(initW, initH, false);

    const hemiLight = new THREE.HemisphereLight(0x88ccff, 0x162033, 0.95);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 1.65);
    keyLight.position.set(10, 18, 12);
    keyLight.castShadow = false;
    scene.add(keyLight);
    scene.add(keyLight.target);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.6);
    rimLight.position.set(-8, 8, -12);
    scene.add(rimLight);

    // 伪 2.5D 倾斜跑道根容器（默认绕 Y 轴倾斜 15° 向屏幕纵深延伸）
    const trackRoot = new THREE.Group();
    trackRoot.rotation.y = THREE.MathUtils.degToRad(tiltRef.current);
    scene.add(trackRoot);

    // 通过 GLTFLoader 导入带跑步 AnimationClip 的火柴人模型，由 AnimationMixer 驱动循环播放
    const stickmanController = new GltfStickmanController();
    trackRoot.add(stickmanController.root);
    stickmanController.load(modelUrl, ({ runClip }) => {
      renderer.domElement.setAttribute('data-stickman-gltf-loaded', 'true');
      renderer.domElement.setAttribute('data-stickman-clip', runClip?.name ?? 'none');
    });

    const runnerLight = new THREE.PointLight(0x22d3ee, 2.8, 10, 1.8);
    runnerLight.position.set(0.5, 1.5, 1.1);
    trackRoot.add(runnerLight);

    // 循环跑道段（展示 15° 纵深与青/白加速实验室平台视觉）
    const sharedGeos: THREE.BufferGeometry[] = [];
    const sharedMats: THREE.Material[] = [];

    const segLength = 12;
    const segCount = 8;
    const bodyGeo = new THREE.BoxGeometry(segLength - 0.6, 0.6, 2.4);
    const railGeo = new THREE.BoxGeometry(segLength - 0.5, 0.14, 0.12);
    const pillarGeo = new THREE.BoxGeometry(0.65, 16, 0.75);
    sharedGeos.push(bodyGeo, railGeo, pillarGeo);

    const matHull = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.64,
      metalness: 0.48,
    });
    const matBoostHull = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.3,
      metalness: 0.35,
      emissive: new THREE.Color(0xbae6fd),
      emissiveIntensity: 0.35,
    });
    const matRailCyan = new THREE.MeshStandardMaterial({
      color: 0x22d3ee,
      roughness: 0.2,
      metalness: 0.2,
      emissive: new THREE.Color(0x22d3ee),
      emissiveIntensity: 0.9,
    });
    const matRailWhite = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.16,
      metalness: 0.2,
      emissive: new THREE.Color(0xe0f2fe),
      emissiveIntensity: 0.95,
    });
    const matPillar = new THREE.MeshStandardMaterial({
      color: 0x162033,
      roughness: 0.7,
      metalness: 0.45,
    });
    sharedMats.push(matHull, matBoostHull, matRailCyan, matRailWhite, matPillar);

    const runwaySegments: THREE.Group[] = [];
    for (let i = 0; i < segCount; i += 1) {
      const seg = new THREE.Group();
      const isWhiteBoost = i % 3 === 2;
      const body = new THREE.Mesh(bodyGeo, isWhiteBoost ? matBoostHull : matHull);
      body.position.set(0, -0.32, 0);
      body.receiveShadow = true;
      seg.add(body);

      const railMat = isWhiteBoost ? matRailWhite : matRailCyan;
      const frontRail = new THREE.Mesh(railGeo, railMat);
      frontRail.position.set(0, -0.05, 1.24);
      seg.add(frontRail);

      const backRail = new THREE.Mesh(railGeo, railMat);
      backRail.position.set(0, -0.05, -1.24);
      seg.add(backRail);

      const backPillar = new THREE.Mesh(pillarGeo, matPillar);
      backPillar.position.set(0, 2.0, -6.4);
      seg.add(backPillar);

      trackRoot.add(seg);
      runwaySegments.push(seg);
    }

    const handleResize = () => {
      if (disposed || !container) return;
      const rect = container.getBoundingClientRect();
      const w = Math.max(240, Math.floor(rect.width || window.innerWidth || 960));
      const h = Math.max(180, Math.floor(rect.height || window.innerHeight || 540));
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.5));
      renderer.setSize(w, h, false);
    };

    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => handleResize()) : null;
    resizeObserver?.observe(container);
    window.addEventListener('resize', handleResize);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    onReadyRef.current?.({
      renderer,
      scene,
      camera,
      trackRoot,
      stickmanRoot: stickmanController.root,
      getAnimationMixer: () => stickmanController.animationMixer,
      getAnimationClips: () => stickmanController.animationClips,
    });

    let runnerX = 0;
    let lastTimestamp = performance.now();
    const lookTarget = new THREE.Vector3();

    const scheduleNext = (cb: () => void): (() => void) => {
      if (!isSoftwareGl) {
        const rafId = window.requestAnimationFrame(cb);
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
        if (rafId !== null) window.cancelAnimationFrame(rafId);
        if (timerId !== null) window.clearTimeout(timerId);
      };
    };

    const tick = () => {
      if (disposed) return;

      const now = performance.now();
      const dt = Math.max(0.001, Math.min(0.05, (now - lastTimestamp) / 1000));
      lastTimestamp = now;

      if (!contextLost) {
        const speed = Math.max(0, speedRef.current);
        runnerX += speed * dt;

        const tiltRad = THREE.MathUtils.degToRad(tiltRef.current);
        trackRoot.rotation.y = tiltRad;

        // 循环定位跑道段
        const baseSeg = Math.floor((runnerX - segLength * 2) / segLength);
        for (let i = 0; i < runwaySegments.length; i += 1) {
          runwaySegments[i].position.set((baseSeg + i) * segLength, 0, 0);
        }

        // 更新 glTF 火柴人位置，并由 AnimationMixer 同步跑步循环动画与角色速度
        stickmanController.root.position.set(runnerX, 0, 0);
        stickmanController.update({
          dt,
          speed,
          state: stateRef.current,
        });

        runnerLight.position.set(runnerX + 0.6, 1.5, 1.15);

        // 透视相机随倾斜 15° 跑道平滑推进
        const cosT = Math.cos(tiltRad);
        const sinT = Math.sin(tiltRad);
        const lookTrackX = runnerX + 6.5;
        const camTrackX = runnerX + 4.8;

        camera.position.set(camTrackX * cosT, 3.8, -camTrackX * sinT + 17.5);
        lookTarget.set(lookTrackX * cosT, 1.4, -lookTrackX * sinT);
        camera.lookAt(lookTarget);

        keyLight.position.set(lookTarget.x + 4, 16, lookTarget.z + 10);
        keyLight.target.position.copy(lookTarget);
        keyLight.target.updateMatrixWorld();

        renderer.render(scene, camera);
      }

      cancelNextFrame = scheduleNext(tick);
    };

    tick();

    return () => {
      disposed = true;
      cancelNextFrame?.();
      resizeObserver?.disconnect();
      window.removeEventListener('resize', handleResize);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);

      stickmanController.dispose();
      for (const geo of sharedGeos) geo.dispose();
      for (const mat of sharedMats) mat.dispose();
      envTexture.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [modelUrl]);

  return (
    <div
      ref={containerRef}
      data-testid="stickman-parkour-container"
      className={className}
      style={{ position: 'relative', overflow: 'hidden' }}
    />
  );
}
