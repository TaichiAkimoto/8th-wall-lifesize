/**
 * 8th Wall CDN ローダー
 *
 * パターン出典: naiken-ar, ar-menu, sam-3d-golf で検証済み。
 * OSS版は app key 不要。CDN から engine-binary + xrextras を動的ロード。
 */

import { CDN, LOAD_TIMEOUT_MS, SCALE_MODE } from './config';

// ---------------------------------------------------------------------------
// Type definitions (8th Wall OSS API の必要最小限)
// ---------------------------------------------------------------------------

export interface HitTestResult {
  type: string;
  position: { x: number; y: number; z: number };
  rotation: { x: number; y: number; z: number; w: number };
  distance: number;
}

export interface XrScene {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
}

export interface CameraStatusEvent {
  status: 'requesting' | 'hasStream' | 'hasVideo' | 'failed';
  stream?: MediaStream;
  video?: HTMLVideoElement;
  config?: unknown;
}

export type PipelineModule = {
  name: string;
  onBeforeRun?: () => void | Promise<void>;
  onStart?: (ctx: Record<string, unknown>) => void;
  onUpdate?: () => void;
  onException?: (err: Error) => void;
  onProcessGpu?: () => void;
  onProcessCpu?: () => void;
  onRender?: () => void;
  listeners?: Array<{
    event: string;
    process: (e: CameraStatusEvent) => void;
  }>;
};

export interface XR8Api {
  addCameraPipelineModules(modules: PipelineModule[]): void;
  run(opts: { canvas: HTMLCanvasElement }): void;
  stop(): void;
  GlTextureRenderer: { pipelineModule(): PipelineModule };
  Threejs: {
    pipelineModule(): PipelineModule;
    xrScene(): XrScene;
  };
  XrController: {
    pipelineModule(): PipelineModule;
    configure(opts: Record<string, unknown>): void;
  };
}

export interface XRExtrasApi {
  FullWindowCanvas: { pipelineModule(): PipelineModule };
  Loading: { pipelineModule(): PipelineModule };
  RuntimeError: { pipelineModule(): PipelineModule };
}

// ---------------------------------------------------------------------------
// Global types (CDN scripts set window.XR8 / window.XRExtras)
// ---------------------------------------------------------------------------

declare global {
  interface Window {
    XR8: XR8Api;
    XRExtras: XRExtrasApi;
    THREE: typeof THREE;
  }
}

// ---------------------------------------------------------------------------
// CDN loader
// ---------------------------------------------------------------------------

let loadPromise: Promise<{ XR8: XR8Api; XRExtras: XRExtrasApi }> | null = null;

/**
 * 8th Wall のエンジンバイナリと xrextras を CDN からロードする。
 * 2回目以降の呼び出しはキャッシュされた Promise を返す。
 */
export function load8thWall(): Promise<{ XR8: XR8Api; XRExtras: XRExtrasApi }> {
  if (loadPromise) return loadPromise;

  loadPromise = new Promise((resolve, reject) => {
    const t0 = performance.now();

    // すでに window にあるなら即解決
    if (window.XR8 && window.XRExtras) {
      resolve({ XR8: window.XR8, XRExtras: window.XRExtras });
      return;
    }

    // engine-binary を注入（SLAM プリロード指定）
    const engineScript = document.createElement('script');
    engineScript.src = CDN.ENGINE;
    engineScript.async = true;
    engineScript.crossOrigin = 'anonymous';
    engineScript.setAttribute('data-preload-chunks', 'slam');
    engineScript.onerror = () => {
      engineScript.remove();
      reject(new Error('Failed to load 8th Wall engine binary'));
    };

    // xrextras を注入
    const xrextrasScript = document.createElement('script');
    xrextrasScript.src = CDN.XREXTRAS;
    xrextrasScript.async = true;
    xrextrasScript.crossOrigin = 'anonymous';
    xrextrasScript.onerror = () => {
      xrextrasScript.remove();
      reject(new Error('Failed to load 8th Wall xrextras'));
    };

    // ポーリング（100ms 間隔、20秒タイムアウト）
    const poll = setInterval(() => {
      if (window.XR8 && window.XRExtras) {
        clearInterval(poll);
        resolve({ XR8: window.XR8, XRExtras: window.XRExtras });
        return;
      }
      if (performance.now() - t0 > LOAD_TIMEOUT_MS) {
        clearInterval(poll);
        engineScript.remove();
        xrextrasScript.remove();
        reject(new Error('8th Wall load timeout (20s)'));
      }
    }, 100);

    document.head.appendChild(engineScript);
    document.head.appendChild(xrextrasScript);
  });

  return loadPromise;
}

/**
 * 8th Wall のパイプラインに Three.js とカスタムモジュールを登録し、
 * AR を起動する。scale: 'absolute' を設定済み。
 */
export function bootXR8(
  canvas: HTMLCanvasElement,
  customModule: PipelineModule,
): void {
  const { XR8, XRExtras } = { XR8: window.XR8, XRExtras: window.XRExtras };
  if (!XR8 || !XRExtras) {
    throw new Error('8th Wall not loaded. Call load8thWall() first.');
  }

  // absolute scale を XR8.run() 前に設定（後からは変更不可）
  XR8.XrController.configure({ scale: SCALE_MODE });

  XR8.addCameraPipelineModules([
    XR8.GlTextureRenderer.pipelineModule(),
    XR8.Threejs.pipelineModule(),
    XR8.XrController.pipelineModule(),
    XRExtras.FullWindowCanvas.pipelineModule(),
    XRExtras.Loading.pipelineModule(),
    XRExtras.RuntimeError.pipelineModule(),
    customModule,
  ]);

  XR8.run({ canvas });
}
