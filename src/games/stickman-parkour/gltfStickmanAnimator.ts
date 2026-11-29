import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';

export const DEFAULT_STICKMAN_GLTF_URL = '/models/stickman-runner.glb';

export type StickmanLocomotionState = 'run' | 'jump_rise' | 'jump_fall' | 'fast_fall' | 'flip';

export interface StickmanAnimationUpdateParams {
  dt: number;
  speed: number;
  state: StickmanLocomotionState;
  boostBlend?: number;
  flipAngle?: number;
}

export interface StickmanGltfLoadedInfo {
  model: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  clips: THREE.AnimationClip[];
  runClip: THREE.AnimationClip | null;
}

/**
 * 从 glTF 动画列表中选择最匹配的跑步 AnimationClip（优先精确匹配 'Run'，其次模糊匹配，最后回退首段动作）。
 */
export function selectRunAnimationClip(
  clips: readonly THREE.AnimationClip[]
): THREE.AnimationClip | null {
  if (!clips.length) return null;
  const exact = THREE.AnimationClip.findByName(clips as THREE.AnimationClip[], 'Run');
  if (exact) return exact;
  const matched = clips.find((clip) => /run|sprint|jog|walk/i.test(clip.name));
  return matched ?? clips[0] ?? null;
}

/**
 * 将角色实时奔跑速度（m/s）平滑映射为 AnimationAction.timeScale：
 * - 速度趋近 0 时动画平滑停步
 * - 随难度与白色加速平台线性提速，并在高速上限做柔和封顶，避免腿部高频抽动
 * - 自动按 clipDurationSeconds 归一化，兼容任意时长的外部 glTF 跑步动作序列
 */
export function computeRunTimeScale(speed: number, clipDurationSeconds = 1.0): number {
  if (!Number.isFinite(speed) || speed <= 0.12) {
    return 0;
  }
  const safeDuration =
    Number.isFinite(clipDurationSeconds) && clipDurationSeconds > 0.1 ? clipDurationSeconds : 1.0;
  const cyclesPerSecond = THREE.MathUtils.clamp(speed * 0.105, 0.55, 1.88);
  return cyclesPerSecond * safeDuration;
}

/**
 * glTF 2.0 火柴人角色与 Three.js AnimationMixer / AnimationClip 控制器：
 * - 通过 GLTFLoader 异步导入带跑步与跳跃动作序列的 glTF/GLB 模型
 * - 使用 AnimationMixer + AnimationAction 驱动跑步循环（LoopRepeat）及空中姿态平滑权重融合
 * - 使用指数阻尼（THREE.MathUtils.damp）让播放速率 timeScale 与角色速度丝滑同步
 */
export class GltfStickmanController {
  readonly root = new THREE.Group();
  readonly flipPivot = new THREE.Group();

  private readonly loader = new GLTFLoader();
  private model: THREE.Object3D | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private clips: THREE.AnimationClip[] = [];
  private runClip: THREE.AnimationClip | null = null;

  private actions: Partial<Record<StickmanLocomotionState, THREE.AnimationAction>> = {};
  private actionWeights: Record<StickmanLocomotionState, number> = {
    run: 1,
    jump_rise: 0,
    jump_fall: 0,
    fast_fall: 0,
    flip: 0,
  };

  private limbMaterials: THREE.MeshStandardMaterial[] = [];
  private glowMaterials: THREE.MeshStandardMaterial[] = [];
  private currentTimeScale = 1.1;
  private loaded = false;
  private disposed = false;

  constructor() {
    this.flipPivot.position.set(0, 0.94, 0);
    this.root.add(this.flipPivot);
  }

  get isLoaded(): boolean {
    return this.loaded;
  }

  get animationMixer(): THREE.AnimationMixer | null {
    return this.mixer;
  }

  get animationClips(): readonly THREE.AnimationClip[] {
    return this.clips;
  }

  get activeRunClipName(): string | null {
    return this.runClip?.name ?? null;
  }

  get timeScale(): number {
    return this.currentTimeScale;
  }

  load(
    modelUrl: string = DEFAULT_STICKMAN_GLTF_URL,
    onLoaded?: (info: StickmanGltfLoadedInfo) => void,
    onError?: (err: unknown) => void
  ): void {
    this.loader.load(
      modelUrl,
      (gltf) => {
        if (this.disposed) {
          this.disposeObjectTree(gltf.scene);
          return;
        }
        this.attachLoadedGltf(gltf);
        if (this.model && this.mixer) {
          onLoaded?.({
            model: this.model,
            mixer: this.mixer,
            clips: this.clips,
            runClip: this.runClip,
          });
        }
      },
      undefined,
      (err) => {
        if (!this.disposed) {
          onError?.(err);
        }
      }
    );
  }

  private attachLoadedGltf(gltf: GLTF): void {
    const model = gltf.scene;
    model.position.set(0, -0.94, 0);

    const limbMats: THREE.MeshStandardMaterial[] = [];
    const glowMats: THREE.MeshStandardMaterial[] = [];
    const allStandardMats: THREE.MeshStandardMaterial[] = [];
    const seenMat = new Set<THREE.Material>();

    model.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const mesh = obj as THREE.Mesh;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        if (!mat || seenMat.has(mat)) continue;
        seenMat.add(mat);
        if (mat instanceof THREE.MeshStandardMaterial) {
          allStandardMats.push(mat);
          if (mat.name === 'StickmanLimb') {
            limbMats.push(mat);
          } else if (mat.name === 'StickmanGlow') {
            glowMats.push(mat);
          }
        }
      }
    });

    // 若外部传入了自定义 glTF 模型（未按 StickmanLimb/StickmanGlow 命名），兜底收集标准材质以支持双色染色
    this.limbMaterials = limbMats.length > 0 ? limbMats : allStandardMats;
    this.glowMaterials = glowMats.length > 0 ? glowMats : [];

    this.flipPivot.add(model);
    this.model = model;
    this.clips = gltf.animations;

    const mixer = new THREE.AnimationMixer(model);
    this.mixer = mixer;

    const runClip = selectRunAnimationClip(gltf.animations);
    this.runClip = runClip;

    const bindLoopAction = (
      state: StickmanLocomotionState,
      clip: THREE.AnimationClip | null,
      initialWeight: number
    ) => {
      if (!clip) return;
      const action = mixer.clipAction(clip);
      action.setLoop(THREE.LoopRepeat, Infinity);
      action.clampWhenFinished = false;
      action.enabled = true;
      action.setEffectiveWeight(initialWeight);
      action.play();
      this.actions[state] = action;
    };

    bindLoopAction('run', runClip, 1);
    bindLoopAction('jump_rise', THREE.AnimationClip.findByName(gltf.animations, 'JumpRise'), 0);
    bindLoopAction('jump_fall', THREE.AnimationClip.findByName(gltf.animations, 'JumpFall'), 0);
    bindLoopAction('fast_fall', THREE.AnimationClip.findByName(gltf.animations, 'FastFall'), 0);
    bindLoopAction('flip', THREE.AnimationClip.findByName(gltf.animations, 'FlipTuck'), 0);

    // 立即评估一帧，确保挂载瞬间就处于自然的奔跑起始姿态
    mixer.update(0);
    this.loaded = true;
  }

  /** 将冷青 / 暖金极性色与加速流光同步至 glTF 模型材质 */
  applyPolarityStyle(color: THREE.Color, boostBlend = 0): void {
    const boostGlow = THREE.MathUtils.clamp(boostBlend, 0, 1) * 0.24;
    for (const mat of this.limbMaterials) {
      mat.color.copy(color);
      mat.emissive.copy(color);
      mat.emissiveIntensity = 0.3 + boostGlow;
    }
    for (const mat of this.glowMaterials) {
      mat.color.copy(color);
      mat.emissive.copy(color);
      mat.emissiveIntensity = 0.52 + boostGlow * 1.25;
    }
  }

  /** 每帧推进 AnimationMixer，并按角色实时速度与状态平滑同步播放速率与动作融合权重 */
  update({ dt, speed, state, boostBlend = 0, flipAngle = 0 }: StickmanAnimationUpdateParams): void {
    if (!this.mixer || !this.loaded || this.disposed) return;

    const safeDt = Math.max(0, Math.min(0.05, dt));
    const dampDt = Math.max(safeDt, 0.001);

    // 1. 平滑同步跑步动画循环速率（timeScale）与角色前进速度
    const targetTimeScale = computeRunTimeScale(speed, this.runClip?.duration ?? 1.0);
    this.currentTimeScale = THREE.MathUtils.damp(this.currentTimeScale, targetTimeScale, 10, dampDt);
    const runAction = this.actions.run;
    if (runAction) {
      runAction.timeScale = this.currentTimeScale;
    }

    // 2. 平滑混合跑步与跳跃/滞空/速降/空翻动画权重（低权重剪辑自动暂停以减少每帧骨骼计算开销）
    const activeState: StickmanLocomotionState = this.actions[state] ? state : 'run';
    const blendLambda = activeState === 'run' ? 18 : 14;
    let totalWeight = 0;

    for (const key of ['run', 'jump_rise', 'jump_fall', 'fast_fall', 'flip'] as const) {
      const action = this.actions[key];
      if (!action) {
        this.actionWeights[key] = 0;
        continue;
      }
      const targetW = key === activeState ? 1 : 0;
      const nextW = THREE.MathUtils.damp(this.actionWeights[key], targetW, blendLambda, dampDt);
      this.actionWeights[key] = nextW < 0.002 && targetW === 0 ? 0 : nextW;
      totalWeight += this.actionWeights[key];
    }

    const invTotal = totalWeight > 0.0001 ? 1 / totalWeight : 1;
    for (const key of ['run', 'jump_rise', 'jump_fall', 'fast_fall', 'flip'] as const) {
      const action = this.actions[key];
      if (!action) continue;
      const w = this.actionWeights[key] * invTotal;
      if (w <= 0.001) {
        action.setEffectiveWeight(0);
        action.paused = true;
      } else {
        action.paused = false;
        action.setEffectiveWeight(w);
      }
    }

    // 3. 围绕质心施加二段跳前空翻旋转或加速冲刺微前倾（不与 AnimationMixer 的骨骼轨道冲突）
    if (state === 'flip') {
      this.flipPivot.rotation.z = -flipAngle;
    } else {
      const sprintLean = state === 'run' ? -THREE.MathUtils.clamp(boostBlend, 0, 1) * 0.09 : 0;
      this.flipPivot.rotation.z = THREE.MathUtils.damp(
        this.flipPivot.rotation.z,
        sprintLean,
        14,
        dampDt
      );
    }

    this.mixer.update(safeDt);
  }

  private disposeObjectTree(rootObj: THREE.Object3D): void {
    const disposedGeos = new Set<THREE.BufferGeometry>();
    const disposedMats = new Set<THREE.Material>();
    rootObj.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry && !disposedGeos.has(mesh.geometry)) {
        disposedGeos.add(mesh.geometry);
        mesh.geometry.dispose();
      }
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        if (!mat || disposedMats.has(mat)) continue;
        disposedMats.add(mat);
        const std = mat as THREE.MeshStandardMaterial;
        std.map?.dispose();
        std.normalMap?.dispose();
        std.roughnessMap?.dispose();
        std.metalnessMap?.dispose();
        std.emissiveMap?.dispose();
        mat.dispose();
      }
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.loaded = false;

    if (this.mixer && this.model) {
      this.mixer.stopAllAction();
      this.mixer.uncacheRoot(this.model);
    }
    this.mixer = null;
    this.actions = {};
    this.clips = [];
    this.runClip = null;
    this.limbMaterials = [];
    this.glowMaterials = [];

    if (this.model) {
      this.flipPivot.remove(this.model);
      this.disposeObjectTree(this.model);
      this.model = null;
    }
  }
}
