/**
 * 8th Wall Life-Size Instant Summon — Configuration
 *
 * コア定数。すべて実機検証済みの値。
 */

/** 8th Wall CDN URLs (OSS版、app key不要) */
export const CDN = {
  ENGINE: 'https://cdn.jsdelivr.net/npm/@8thwall/engine-binary@1/dist/xr.js',
  XREXTRAS: 'https://cdn.jsdelivr.net/npm/@8thwall/xrextras/dist/xrextras.js',
  THREE: 'https://cdn.jsdelivr.net/npm/three@0.171.0/build/three.min.js',
} as const;

/** SLAM scale mode — 実寸には 'absolute' 必須 */
export const SCALE_MODE = 'absolute' as const;

/** Ground plane Y (SLAM が同期する物理床面) */
export const GROUND_Y = 0;

/**
 * キャリブレーション閾値
 * - MIN_XZ_TRAVEL_M: 左右スウェイの累積移動量 (0.5m = 20-30cm × 2-3回)
 * - MIN_ELAPSED_S: 最小経過時間（一瞬の位置ジャンプを除外）
 */
export const CALIBRATION = {
  MIN_XZ_TRAVEL_M: 0.5,
  MIN_ELAPSED_S: 2.0,
} as const;

/** 召喚アニメーション（naiken-ar パターン） */
export const SUMMON = {
  RIPPLE_DURATION_MS: 550,   // CSS ripple
  PAUSE_MS: 350,              // 地下待機
  RISE_DURATION_MS: 200,      // ease-out 上昇
} as const;

/** モデル読み込みタイムアウト */
export const LOAD_TIMEOUT_MS = 30_000;

/** 遠すぎる配置を拒否する閾値 */
export const MAX_PLACEMENT_DISTANCE_M = 50;

/** レティクル（配置カーソル） */
export const RETICLE = {
  SIZE_M: 0.15,              // ベースサイズ
  MIN_SIZE_M: 0.05,          // 遠距離での最小
  MAX_SIZE_M: 1.5,           // 近距離での最大
  SMOOTH_TAU_S: 0.1,         // EMA 平滑化時定数
} as const;

/** 影（接地感のためのドロップシャドウ） */
export const SHADOW = {
  OPACITY: 0.3,
  SCALE_FACTOR: 1.1,         // モデル外形より少し大きめ
  Y_OFFSET_M: 0.002,         // 床面のわずか上（z-fighting 防止）
} as const;

/** 光源 */
export const LIGHTS = {
  AMBIENT: { color: 0xffffff, intensity: 0.7 },
  DIRECTIONAL: { color: 0xffffff, intensity: 0.8 },
  HEMISPHERE: { skyColor: 0xffffff, groundColor: 0x444444, intensity: 0.6 },
} as const;

/** デフォルトのターゲット実寸（メートル） */
export const DEFAULT_TARGET_SIZE_M = 1.0;

/** Model Manager キャッシュ容量 */
export const MODEL_CACHE_MAX = 20;

/** ジェスチャー */
export const GESTURES = {
  TAU_MS: 25,                // 指数平滑化時定数
  ROTATE_RAD_PER_PX: Math.PI / 360,
  SCALE_MIN: 0.1,
  SCALE_MAX: 5.0,            // 実物大の5倍まで（建築スケール対応）
  TWO_FINGER_PINCH_SENSITIVITY: 1.0,
} as const;
