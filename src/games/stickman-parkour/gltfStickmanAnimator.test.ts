import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { computeRunTimeScale, selectRunAnimationClip } from './gltfStickmanAnimator';

test('selectRunAnimationClip prioritizes Run, then fuzzy run/sprint/walk match, then first clip', () => {
  const idle = new THREE.AnimationClip('Idle', 1, []);
  const sprint = new THREE.AnimationClip('SprintCycle', 0.8, []);
  const run = new THREE.AnimationClip('Run', 1.0, []);

  assert.equal(selectRunAnimationClip([idle, sprint, run]), run);
  assert.equal(selectRunAnimationClip([idle, sprint]), sprint);
  assert.equal(selectRunAnimationClip([idle]), idle);
  assert.equal(selectRunAnimationClip([]), null);
});

test('computeRunTimeScale syncs smoothly with runner speed, stops at zero, and caps boost cadence', () => {
  assert.equal(computeRunTimeScale(0, 1.0), 0);
  assert.equal(computeRunTimeScale(0.05, 1.0), 0);

  const slow = computeRunTimeScale(10.6, 1.0);
  const medium = computeRunTimeScale(13.5, 1.0);
  const boosted = computeRunTimeScale(22.0, 1.0);

  assert.ok(slow > 0.8 && slow < medium, `expected 0.8 < ${slow} < ${medium}`);
  assert.ok(medium < boosted && boosted <= 1.88, `expected ${medium} < ${boosted} <= 1.88`);

  // 不同时长的外部 glTF 剪辑应按时长比例归一化，保持一致的物理步频
  const halfDurationClip = computeRunTimeScale(12.0, 0.5);
  const fullDurationClip = computeRunTimeScale(12.0, 1.0);
  assert.ok(Math.abs(halfDurationClip * 2 - fullDurationClip) < 1e-6);
});

test('public/models/stickman-runner.glb loads via GLTFLoader and drives looping Run AnimationClip via AnimationMixer', async () => {
  const glbPath = path.resolve('public/models/stickman-runner.glb');
  assert.equal(fs.existsSync(glbPath), true, 'stickman-runner.glb asset must exist');

  const raw = fs.readFileSync(glbPath);
  const arrayBuffer = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);

  const loader = new GLTFLoader();
  const gltf = await new Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>(
    (resolve, reject) => {
      loader.parse(arrayBuffer, '', (parsed) => resolve(parsed), reject);
    }
  );

  const runClip = selectRunAnimationClip(gltf.animations);
  assert.ok(runClip, 'glTF model must include a Run AnimationClip');
  assert.equal(runClip.name, 'Run');
  assert.ok(runClip.tracks.length >= 12, 'Run clip should animate full stickman limb hierarchy');

  const mixer = new THREE.AnimationMixer(gltf.scene);
  const runAction = mixer.clipAction(runClip);
  runAction.setLoop(THREE.LoopRepeat, Infinity);
  runAction.timeScale = computeRunTimeScale(12.6, runClip.duration);
  runAction.play();

  const leftHip = gltf.scene.getObjectByName('LeftHip');
  assert.ok(leftHip, 'glTF scene should contain named LeftHip bone/node');

  mixer.update(0);
  const qStart = leftHip.quaternion.clone();

  // 推进 0.25s 验证四肢骨骼产生真实旋转位移
  mixer.update(0.25);
  const qMid = leftHip.quaternion.clone();
  assert.ok(qStart.angleTo(qMid) > 0.25, 'AnimationMixer should visibly animate limb rotation');

  // 推进超过多个完整循环验证 LoopRepeat 持续运转不停止
  for (let i = 0; i < 40; i += 1) {
    mixer.update(0.05);
  }
  assert.equal(runAction.isRunning(), true, 'Run AnimationAction must keep looping continuously');

  mixer.stopAllAction();
  mixer.uncacheRoot(gltf.scene);
});
