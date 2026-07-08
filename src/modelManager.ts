/**
 * Model Manager — インスタント召喚の中核
 *
 * 責務:
 * 1. GLB モデルを onBeforeRun でプリロード＆パース → メモリキャッシュ
 * 2. バウンディングボックスから自動スケール計算
 * 3. キャッシュから clone() して即座にシーン投入（instant summon）
 * 4. 任意の実寸 (targetSizeM) に正規化
 *
 * パターン出典:
 *   - naiken-ar: geo.translate(0, h/2, 0) + Y=0 floor
 *   - ar-menu: loadDishModel() の targetSizeM / maxDim 正規化 + grounding
 *   - sam-3d-golf: DRACO preload + parallel loading
 */

import * as THREE from 'three';

import {
  DEFAULT_TARGET_SIZE_M,
  LOAD_TIMEOUT_MS,
  MODEL_CACHE_MAX,
} from './config';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface CachedModel {
  url: string;
  /** パース済みのオリジナルモデル（clone して使う） */
  original: THREE.Group;
  /** 元のバウンディングボックス（スケール計算用） */
  originalBox: THREE.Box3;
  /** ファイルサイズ (bytes, ある場合) */
  byteLength?: number;
  /** ロードにかかった時間 (ms) */
  loadTimeMs: number;
}

export interface SummonOptions {
  /** ターゲット実寸（メートル）。この値を超える最大辺がこの長さになる。 */
  targetSizeM?: number;
  /** 配置時の回転 (Y軸, ラジアン) */
  rotationY?: number;
  /** 配置基準面の Y 座標（0=床, 0.72=テーブル） */
  planeY?: number;
}

export interface SummonedInstance {
  group: THREE.Group;
  scale: number;
  originalUrl: string;
}

// ---------------------------------------------------------------------------
// GLTFLoader lazy import
// ---------------------------------------------------------------------------

let _GLTFLoader: typeof import('three/examples/jsm/loaders/GLTFLoader.js').GLTFLoader | null = null;

async function getGLTFLoader(): Promise<THREE.Loader & { loadAsync: (url: string) => Promise<{ scene: THREE.Group }> }> {
  if (!_GLTFLoader) {
    const mod = await import('three/examples/jsm/loaders/GLTFLoader.js');
    _GLTFLoader = mod.GLTFLoader;
  }
  return new (_GLTFLoader as any)();
}

// ---------------------------------------------------------------------------
// Cache
// ---------------------------------------------------------------------------

const cache = new Map<string, CachedModel>();

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * モデルをプリロードしてキャッシュする。
 * onBeforeRun 内で全モデルをまとめて呼ぶのが基本パターン。
 *
 * @param url - GLB ファイルの URL
 * @param targetSizeM - ターゲット実寸 (m)。指定があればこの時点で正規化も済ませる。
 */
export async function preloadModel(
  url: string,
  targetSizeM: number = DEFAULT_TARGET_SIZE_M,
): Promise<CachedModel> {
  // キャッシュヒット
  const cached = cache.get(url);
  if (cached) return cached;

  const t0 = performance.now();
  const loader = await getGLTFLoader();

  // タイムアウト付きロード
  const gltf = await withTimeout(
    loader.loadAsync(url),
    LOAD_TIMEOUT_MS,
    `Model load timeout: ${url}`,
  );

  const original = gltf.scene;
  const loadTimeMs = performance.now() - t0;

  // バウンディングボックス計算
  const originalBox = new THREE.Box3().setFromObject(original);

  // 正規化: targetSizeM / maxDim → モデルを targetSizeM に合わせる
  const size = new THREE.Vector3();
  originalBox.getSize(size);
  const maxDim = Math.max(size.x, size.y, size.z);
  if (maxDim > 0.001 && targetSizeM > 0) {
    const scale = targetSizeM / maxDim;
    original.scale.setScalar(scale);

    // 接地: 底面を Y=0 に
    const center = new THREE.Vector3();
    originalBox.getCenter(center);
    original.position.set(
      -center.x * scale,
      -originalBox.min.y * scale,
      -center.z * scale,
    );

    // ボックスも更新
    originalBox.min.multiplyScalar(scale);
    originalBox.max.multiplyScalar(scale);
  }

  // 不可視化（clone して使うまで表示しない）
  original.visible = false;

  // キャッシュ容量管理（LRU 簡易版: 古いものを削除）
  if (cache.size >= MODEL_CACHE_MAX) {
    const firstKey = cache.keys().next().value;
    if (firstKey) {
      disposeModel(cache.get(firstKey)!.original);
      cache.delete(firstKey);
    }
  }

  const entry: CachedModel = { url, original, originalBox, loadTimeMs };
  cache.set(url, entry);
  return entry;
}

/**
 * プリロード済みモデルを clone して召喚する。
 * これが「インスタント」の中核 — パース済みモデルを複製するだけ。
 *
 * @param url - プリロード済みの URL
 * @param position - ワールド座標（通常はレイキャストの交差点）
 * @param options - スケール、回転、基準面
 */
export function instantSummon(
  url: string,
  position: THREE.Vector3,
  options: SummonOptions = {},
): SummonedInstance | null {
  const cached = cache.get(url);
  if (!cached) {
    console.warn(`[ModelManager] Model not preloaded: ${url}`);
    return null;
  }

  const { targetSizeM, rotationY = 0, planeY = 0 } = options;

  // clone（deep copy: geometries + materials）
  const group = cached.original.clone(true);
  group.visible = true;

  // スケール再計算が必要なら
  let finalScale = group.scale.x; // プリロード時の正規化済みスケール
  if (targetSizeM && targetSizeM > 0) {
    const size = new THREE.Vector3();
    cached.originalBox.getSize(size);
    const maxDim = Math.max(size.x, size.y, size.z);
    if (maxDim > 0.001) {
      finalScale = targetSizeM / maxDim;
      group.scale.setScalar(finalScale);
      // 接地再計算
      group.position.set(
        -cached.originalBox.getCenter(new THREE.Vector3()).x * finalScale,
        -cached.originalBox.min.y * finalScale,
        -cached.originalBox.getCenter(new THREE.Vector3()).z * finalScale,
      );
    }
  }

  // ワールド位置 + 基準面オフセット
  group.position.x += position.x;
  group.position.y = planeY;
  group.position.z += position.z;

  // Y 軸回転
  group.rotation.y = rotationY;

  return { group, scale: finalScale, originalUrl: url };
}

/**
 * プリロード済みの全 URL を返す（UI用）
 */
export function getPreloadedUrls(): string[] {
  return Array.from(cache.keys());
}

/**
 * モデルの元の実寸（正規化前の最大辺、メートル）を返す
 */
export function getOriginalMaxDim(url: string): number | null {
  const cached = cache.get(url);
  if (!cached) return null;
  const size = new THREE.Vector3();
  cached.originalBox.getSize(size);
  return Math.max(size.x, size.y, size.z);
}

/**
 * キャッシュを全クリア
 */
export function clearCache(): void {
  for (const entry of cache.values()) {
    disposeModel(entry.original);
  }
  cache.clear();
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  message: string,
): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error(message)), ms),
    ),
  ]);
}

function disposeModel(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    if (mesh.material) {
      const materials = Array.isArray(mesh.material)
        ? mesh.material
        : [mesh.material];
      for (const mat of materials) {
        for (const key of Object.keys(mat)) {
          const val = (mat as any)[key];
          if (val && typeof val === 'object' && 'isTexture' in val) {
            val.dispose();
          }
        }
        mat.dispose();
      }
    }
  });
}
