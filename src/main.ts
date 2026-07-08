/**
 * Life-Size Instant Summon — エントリポイント
 *
 * 8th Wall + Three.js で「実物大インスタント召喚」を確立するリファレンス実装。
 *
 * 使い方:
 *   1. モデルを models/ に配置
 *   2. MODELS 配列に対象モデルを登録
 *   3. ビルド → スマホで HTTPS 越しに開く
 *   4. カメラ許可 → 左右スウェイでキャリブレーション
 *   5. 床をタップ → 実物大で即召喚
 */

import { load8thWall, bootXR8 } from './xr8';
import type { ModelDef } from './summonRig';
import type { PipelineModule, XrScene, CameraStatusEvent } from './xr8';
import { CALIBRATION, GROUND_Y } from './config';
import { preloadModel, instantSummon, clearCache } from './modelManager';

// ---------------------------------------------------------------------------
// Configuration — ここに対象モデルを登録する
// ---------------------------------------------------------------------------

const MODELS: ModelDef[] = [
  // 例: サンプルモデル（実際のURLに差し替える）
  // { url: '/models/chair.glb', label: '椅子 (1m)', targetSizeM: 1.0 },
  // { url: '/models/table.glb', label: 'テーブル (0.72m)', targetSizeM: 0.72 },
  // { url: '/models/statue.glb', label: '彫像 (2m)', targetSizeM: 2.0 },
  // { url: '/models/building.glb', label: '建物 (20m)', targetSizeM: 20.0 },
];

// ---------------------------------------------------------------------------
// DOM
// ---------------------------------------------------------------------------

const canvas = document.getElementById('ar-canvas') as HTMLCanvasElement;
const uiLayer = document.getElementById('ui-layer')!;
const modelList = document.getElementById('model-list')!;
const calibrateRing = document.getElementById('calibrate-ring')!;
const statusEl = document.getElementById('status')!;

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

let selectedUrl = MODELS[0]?.url ?? '';
const placedMeshes: THREE.Group[] = [];
let summoning = false;

// ---------------------------------------------------------------------------
// Model selector UI
// ---------------------------------------------------------------------------

function buildModelSelector(): void {
  modelList.innerHTML = '';
  for (const m of MODELS) {
    const btn = document.createElement('button');
    btn.className = 'model-btn';
    btn.textContent = m.label;
    btn.dataset.url = m.url;
    btn.addEventListener('click', () => {
      selectedUrl = m.url;
      modelList
        .querySelectorAll('.model-btn')
        .forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
    });
    if (m.url === selectedUrl) btn.classList.add('active');
    modelList.appendChild(btn);
  }
}

// ---------------------------------------------------------------------------
// Calibration tracking (ar-menu pattern)
// ---------------------------------------------------------------------------

let calibStartTime = 0;
let calibXZTravel = 0;
let calibPrevX = 0;
let calibPrevZ = 0;
let calibDone = false;

function resetCalibration(): void {
  calibStartTime = performance.now() / 1000;
  calibXZTravel = 0;
  calibPrevX = 0;
  calibPrevZ = 0;
  calibDone = false;
  calibrateRing.style.display = 'block';
  statusEl.textContent = 'スマホをゆっくり左右に動かしてください';
}

function updateCalibration(cameraPos: THREE.Vector3): boolean {
  if (calibDone) return true;

  if (calibPrevX === 0 && calibPrevZ === 0) {
    calibPrevX = cameraPos.x;
    calibPrevZ = cameraPos.z;
    return false;
  }

  const dx = cameraPos.x - calibPrevX;
  const dz = cameraPos.z - calibPrevZ;
  calibXZTravel += Math.sqrt(dx * dx + dz * dz);
  calibPrevX = cameraPos.x;
  calibPrevZ = cameraPos.z;

  const elapsed = performance.now() / 1000 - calibStartTime;
  const travelRatio = Math.min(1, calibXZTravel / CALIBRATION.MIN_XZ_TRAVEL_M);
  const timeRatio = Math.min(1, elapsed / CALIBRATION.MIN_ELAPSED_S);
  const progress = Math.min(travelRatio, timeRatio);

  // キャリブレーションリング更新
  const ring = calibrateRing.querySelector('circle:last-child') as SVGCircleElement;
  if (ring) {
    const circumference = 2 * Math.PI * 30; // r=30
    ring.style.strokeDashoffset = String(circumference * (1 - progress));
  }

  if (travelRatio >= 1 && timeRatio >= 1) {
    calibDone = true;
    calibrateRing.style.display = 'none';
    statusEl.textContent = '床をタップして召喚';
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// 召喚
// ---------------------------------------------------------------------------

function doSummon(xNorm: number, yNorm: number, xrScene: XrScene): void {
  if (summoning || !selectedUrl || !calibDone) return;

  const { scene, camera } = xrScene;

  // レイキャスト
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2(xNorm * 2 - 1, -(yNorm * 2 - 1));
  raycaster.setFromCamera(ndc, camera);

  const groundMath = new THREE.Plane(new THREE.Vector3(0, 1, 0), -GROUND_Y);
  const intersection = new THREE.Vector3();
  const hit = raycaster.ray.intersectPlane(groundMath, intersection);

  if (!hit || !Number.isFinite(intersection.x)) return;
  if (camera.position.distanceTo(intersection) > 50) return;

  // インスタント召喚（パース済みモデルを clone）
  const result = instantSummon(selectedUrl, intersection, {
    planeY: GROUND_Y,
    rotationY: Math.atan2(
      camera.position.x - intersection.x,
      camera.position.z - intersection.z,
    ), // カメラの方を向く
  });

  if (!result) {
    statusEl.textContent = 'モデルがロードされていません';
    return;
  }

  // 召喚アニメーション（地下から上昇）
  summoning = true;
  result.group.position.y = GROUND_Y - 0.5;
  result.group.visible = true;
  scene.add(result.group);
  placedMeshes.push(result.group);

  const startTime = performance.now();
  const PAUSE = 350;
  const RISE = 200;

  function animateRise() {
    const elapsed = performance.now() - startTime;
    if (elapsed < PAUSE) {
      result.group.position.y = GROUND_Y - 0.5;
      requestAnimationFrame(animateRise);
      return;
    }
    const t = Math.min((elapsed - PAUSE) / RISE, 1);
    const eased = 1 - (1 - t) * (1 - t);
    result.group.position.y = GROUND_Y - 0.5 + 0.5 * eased;
    if (t < 1) {
      requestAnimationFrame(animateRise);
    } else {
      result.group.position.y = GROUND_Y;
      summoning = false;
      statusEl.textContent = `${MODELS.find(m => m.url === selectedUrl)?.label ?? ''} を召喚しました`;
    }
  }
  requestAnimationFrame(animateRise);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  buildModelSelector();

  // 8th Wall ロード + モデルプリロードを並列実行（sam-3d-golf パターン）
  statusEl.textContent = '初期化中...';

  const [, ] = await Promise.all([
    load8thWall(),
    MODELS.length > 0
      ? (async () => {
          await Promise.all(
            MODELS.map((m) => preloadModel(m.url, m.targetSizeM)),
          );
          console.log('[main] All models preloaded');
        })()
      : Promise.resolve(),
  ]);

  if (MODELS.length === 0) {
    statusEl.textContent =
      'モデルが登録されていません。MODELS 配列に追加してください。';
    return;
  }

  // パイプラインモジュール
  const customModule: PipelineModule = {
    name: 'lifesize-summoner',

    onStart: () => {
      const { XR8 } = window;
      const xrScene = XR8.Threejs.xrScene();
      const { scene, camera } = xrScene;

      // 床面（レイキャスト用メッシュ）
      const groundGeo = new THREE.PlaneGeometry(100, 100).rotateX(
        -Math.PI / 2,
      );
      const groundMesh = new THREE.Mesh(
        groundGeo,
        new THREE.MeshBasicMaterial({ visible: false }),
      );
      groundMesh.position.y = GROUND_Y;
      scene.add(groundMesh);

      // 光源
      scene.add(new THREE.AmbientLight(0xffffff, 0.7));
      scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 0.6));
      const dir = new THREE.DirectionalLight(0xffffff, 0.8);
      dir.position.set(1, 3, 2);
      scene.add(dir);

      // キャリブレーション開始
      resetCalibration();

      // タップイベント
      canvas.addEventListener('pointerdown', (e) => {
        const rect = canvas.getBoundingClientRect();
        const xNorm = (e.clientX - rect.left) / rect.width;
        const yNorm = (e.clientY - rect.top) / rect.height;
        doSummon(xNorm, yNorm, xrScene);
      });

      console.log('[main] AR started');
    },

    onUpdate: () => {
      const xrScene = window.XR8.Threejs.xrScene();
      if (!xrScene) return;
      updateCalibration(xrScene.camera.position);
    },

    listeners: [
      {
        event: 'camera.status',
        process: (e: CameraStatusEvent) => {
          if (e.status === 'failed') {
            statusEl.textContent =
              'カメラが使えません。許可を確認してください。';
          } else if (e.status === 'hasVideo') {
            statusEl.textContent =
              'スマホをゆっくり左右に動かしてください';
          }
        },
      },
    ],
  };

  bootXR8(canvas, customModule);
}

// ---------------------------------------------------------------------------
// Bootstrap
// ---------------------------------------------------------------------------

main().catch((err) => {
  console.error('[main] Fatal error:', err);
  statusEl.textContent = `エラー: ${err instanceof Error ? err.message : String(err)}`;
});
