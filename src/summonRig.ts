/**
 * SummonRig — 8th Wall パイプラインモジュール + Three.js シーン管理
 *
 * 責務:
 * 1. onBeforeRun: モデルプリロード（パイプラインをブロック）
 * 2. onStart: シーンセットアップ（床面、光源、影、レティクル）
 * 3. onUpdate: レティクル更新、召喚アニメーション
 * 4. タップ→召喚のイベントフロー
 *
 * パターン出典:
 *   - naiken-ar: modeAR.ts の summonFurniture() フロー
 *   - ar-menu: TablePlacer + ContactShadow + CalibrationTracker
 *   - sam-3d-golf: fitScaleAt() + reticle color coding + reanchor
 */
import * as THREE from 'three';

import type { CachedModel, SummonedInstance } from './modelManager';
import { instantSummon, preloadModel } from './modelManager';
import {
  GROUND_Y,
  LIGHTS,
  MAX_PLACEMENT_DISTANCE_M,
  RETICLE,
  SHADOW,
  SUMMON,
} from './config';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ModelDef {
  url: string;
  label: string;
  targetSizeM: number;
}

export interface SummonRigOptions {
  models: ModelDef[];
  canvas: HTMLCanvasElement;
  /** 配置基準面の高さ (m)。0=床, 0.72=テーブル */
  planeY?: number;
  /** 召喚コールバック */
  onSummon?: (instance: SummonedInstance) => void;
  /** モデル選択コールバック */
  onModelSelect?: (url: string) => void;
}

export interface SummonRig {
  /** 毎フレームの更新。外部ループから呼ぶ */
  update: (dt: number) => void;
  /** タップ位置で召喚。x, y は正規化画面座標 (0..1) */
  tapAt: (xNorm: number, yNorm: number) => void;
  /** レティクル位置（読取専用） */
  getReticlePosition: () => THREE.Vector3 | null;
  /** 現在選択中のモデル URL */
  selectedUrl: string;
  /** 選択モデル変更 */
  selectModel: (url: string) => void;
  /** 破棄 */
  dispose: () => void;
  /** Three.js シーン */
  scene: THREE.Scene;
  /** Three.js カメラ */
  camera: THREE.PerspectiveCamera;
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

export async function createSummonRig(opts: SummonRigOptions): Promise<SummonRig> {
  const { models, canvas, planeY = GROUND_Y, onSummon, onModelSelect } = opts;

  // ---- Step 0: モデルプリロード（onBeforeRun 相当） ----
  console.log(`[SummonRig] Preloading ${models.length} models...`);
  const t0 = performance.now();
  const entries = await Promise.all(
    models.map((m) => preloadModel(m.url, m.targetSizeM)),
  );
  console.log(
    `[SummonRig] ${entries.length} models preloaded in ${(performance.now() - t0).toFixed(0)}ms`,
    entries.map((e) => `${e.url.split('/').pop()}: ${e.loadTimeMs.toFixed(0)}ms`),
  );

  // ---- Step 1: シーンセットアップ ----
  // Three.js を window に公開（8th Wall の Three.js パイプラインが要求）
  if (!window.THREE) {
    window.THREE = THREE;
  }

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  // 注: 実際のパイプラインでは XR8.Threejs.xrScene() から取得するが、
  // このリファレンス実装ではスタンドアローンでも動くよう自前で構築

  // 光源
  const ambient = new THREE.AmbientLight(
    LIGHTS.AMBIENT.color,
    LIGHTS.AMBIENT.intensity,
  );
  scene.add(ambient);

  const hemi = new THREE.HemisphereLight(
    LIGHTS.HEMISPHERE.skyColor,
    LIGHTS.HEMISPHERE.groundColor,
    LIGHTS.HEMISPHERE.intensity,
  );
  scene.add(hemi);

  const dir = new THREE.DirectionalLight(
    LIGHTS.DIRECTIONAL.color,
    LIGHTS.DIRECTIONAL.intensity,
  );
  dir.position.set(1, 3, 2);
  dir.castShadow = true;
  dir.shadow.mapSize.set(512, 512);
  scene.add(dir);

  // ---- Step 2: 床面（レイキャスト用 + 影受け） ----
  // 数学的平面（レイキャスト用）
  const groundMath = new THREE.Plane(
    new THREE.Vector3(0, 1, 0), // 法線（上向き）
    -planeY,                     // 原点からの距離
  );

  // 影受け可視平面（透明、depth write 無効）
  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(100, 100).rotateX(-Math.PI / 2),
    new THREE.ShadowMaterial({ opacity: SHADOW.OPACITY }),
  );
  shadowPlane.receiveShadow = true;
  shadowPlane.position.y = planeY;
  shadowPlane.renderOrder = -1;
  scene.add(shadowPlane);

  // グリッド（距離感のため、オプション）
  const grid = new THREE.GridHelper(20, 20, 0x888888, 0x333333);
  grid.position.y = planeY + 0.001;
  grid.visible = false; // デフォルト非表示、トグル可能
  scene.add(grid);

  // ---- Step 3: レティクル ----
  const reticleGeo = new THREE.RingGeometry(0.02, 0.03, 32).rotateX(
    -Math.PI / 2,
  );
  const reticle = new THREE.Mesh(
    reticleGeo,
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
    }),
  );
  reticle.renderOrder = 2;
  reticle.visible = false;
  scene.add(reticle);

  // ---- Step 4: コンタクトシャドウ（接地影） ----
  const shadowTex = createRadialShadowTexture();
  const shadowGeo = new THREE.PlaneGeometry(0.3, 0.3).rotateX(-Math.PI / 2);
  const shadowMesh = new THREE.Mesh(
    shadowGeo,
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  shadowMesh.renderOrder = -1;
  shadowMesh.visible = false;
  shadowMesh.name = 'contact-shadow';
  scene.add(shadowMesh);

  // ---- State ----
  const raycaster = new THREE.Raycaster();
  let selectedUrl = models[0]?.url ?? '';
  const placedInstances: SummonedInstance[] = [];
  let summoning = false;
  let summonGen = 0;

  // ---- Reticle smoothing ----
  const reticleSmooth = new THREE.Vector3();

  // ---- Helper: 画面座標 → ワールド交点 ----
  function getGroundPoint(
    xNorm: number,
    yNorm: number,
  ): THREE.Vector3 | null {
    const ndc = new THREE.Vector2(xNorm * 2 - 1, -(yNorm * 2 - 1));
    raycaster.setFromCamera(ndc, camera);
    const intersection = new THREE.Vector3();
    const hit = raycaster.ray.intersectPlane(groundMath, intersection);
    if (
      !hit ||
      !Number.isFinite(intersection.x) ||
      !Number.isFinite(intersection.z)
    ) {
      return null;
    }
    // 距離チェック
    const dist = camera.position.distanceTo(intersection);
    if (dist > MAX_PLACEMENT_DISTANCE_M) return null;
    return intersection;
  }

  // ---- Helper: コンタクトシャドウ更新 ----
  function updateContactShadow(target: THREE.Object3D): void {
    const box = new THREE.Box3().setFromObject(target);
    const size = new THREE.Vector3();
    box.getSize(size);
    const s = Math.max(size.x, size.z) * SHADOW.SCALE_FACTOR;
    shadowMesh.scale.set(s / 0.3, s / 0.3, 1);
    shadowMesh.position.set(
      box.getCenter(new THREE.Vector3()).x,
      planeY + SHADOW.Y_OFFSET_M,
      box.getCenter(new THREE.Vector3()).z,
    );
    shadowMesh.visible = true;
  }

  // ---- Helper: 召喚アニメーション ----
  function animateSummon(group: THREE.Group): void {
    summonGen++;
    const gen = summonGen;
    const startY = planeY - 0.5; // 地下スタート
    const targetY = planeY;
    const t0 = performance.now();
    const duration = SUMMON.PAUSE_MS + SUMMON.RISE_DURATION_MS;

    group.position.y = startY;
    group.visible = true;

    function frame() {
      if (gen !== summonGen) return; // 新規召喚にキャンセルされた
      const elapsed = performance.now() - t0;

      if (elapsed < SUMMON.PAUSE_MS) {
        // 地下待機
        group.position.y = startY;
        requestAnimationFrame(frame);
        return;
      }

      const riseT = Math.min(
        (elapsed - SUMMON.PAUSE_MS) / SUMMON.RISE_DURATION_MS,
        1,
      );
      const eased = 1 - (1 - riseT) * (1 - riseT); // ease-out quad
      group.position.y = startY + (targetY - startY) * eased;

      if (riseT < 1) {
        requestAnimationFrame(frame);
      } else {
        group.position.y = targetY;
        summoning = false;
        updateContactShadow(group);
      }
    }

    summoning = true;
    requestAnimationFrame(frame);
  }

  // ---- Public API ----

  const rig: SummonRig = {
    scene,
    camera,
    selectedUrl,

    selectModel(url: string) {
      selectedUrl = url;
      onModelSelect?.(url);
    },

    tapAt(xNorm: number, yNorm: number) {
      if (summoning) return;
      if (!selectedUrl) return;

      const pt = getGroundPoint(xNorm, yNorm);
      if (!pt) return;

      const result = instantSummon(selectedUrl, pt, { planeY });
      if (!result) return;

      scene.add(result.group);
      placedInstances.push(result);

      // 召喚アニメーション
      animateSummon(result.group);

      onSummon?.(result);
    },

    getReticlePosition(): THREE.Vector3 | null {
      if (!reticle.visible) return null;
      return reticle.position.clone();
    },

    update(_dt: number) {
      // レティクル更新（画面中央からレイキャスト）
      const pt = getGroundPoint(0.5, 0.5);
      if (pt) {
        // 距離に応じたレティクルサイズ
        const dist = camera.position.distanceTo(pt);
        const sizeM = Math.min(
          Math.max(dist * 0.05, RETICLE.MIN_SIZE_M),
          RETICLE.MAX_SIZE_M,
        );
        const s = sizeM / RETICLE.SIZE_M;
        reticle.scale.setScalar(s);

        // EMA 平滑化
        const alpha = Math.min(1, _dt / RETICLE.SMOOTH_TAU_S);
        reticleSmooth.lerp(pt, alpha);
        reticle.position.copy(reticleSmooth);
        reticle.position.y = planeY + 0.001;
        reticle.visible = true;
      } else {
        reticle.visible = false;
      }

      // 接地影は召喚アニメーション完了後に updateContactShadow で更新済み
    },

    dispose() {
      // 全インスタンス破棄
      for (const inst of placedInstances) {
        inst.group.traverse((child) => {
          const mesh = child as THREE.Mesh;
          if (mesh.geometry) mesh.geometry.dispose();
          if (mesh.material) {
            const mats = Array.isArray(mesh.material)
              ? mesh.material
              : [mesh.material];
            mats.forEach((m) => m.dispose());
          }
        });
        scene.remove(inst.group);
      }
      placedInstances.length = 0;

      // シーンクリーンアップ
      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
      });
    },
  };

  return rig;
}

// ---------------------------------------------------------------------------
// コンタクトシャドウ用の放射状テクスチャ生成
// ---------------------------------------------------------------------------

function createRadialShadowTexture(size = 128): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const gradient = ctx.createRadialGradient(
    size / 2,
    size / 2,
    0,
    size / 2,
    size / 2,
    size / 2,
  );
  gradient.addColorStop(0, 'rgba(0,0,0,1)');
  gradient.addColorStop(0.3, 'rgba(0,0,0,0.7)');
  gradient.addColorStop(0.6, 'rgba(0,0,0,0.2)');
  gradient.addColorStop(1, 'rgba(0,0,0,0)');

  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}
