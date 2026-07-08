# 8th Wall OSS 使い方リファレンス

> **作成日**: 2026-07-01  
> **情報源**: deep-research（101 agents, 1333 tool calls, 39分）  
> **対象バージョン**: 8th Wall OSS（2026年2月 MIT 公開）  
> **このドキュメントの目的**: 8th Wall OSS を「配置系 WebAR（家具・什器）」で使う開発者が、公式パターン・ライフサイクル・落とし穴を即参照できること。

---

## 目次

1. [背景: なぜ今 8th Wall OSS なのか](#1-背景)
2. [アーキテクチャ全体像](#2-アーキテクチャ全体像)
3. [カメラパイプラインモジュール: 唯一の拡張ポイント](#3-カメラパイプラインモジュール)
4. [カメラライフサイクル: 4状態遷移](#4-カメラライフサイクル)
5. [Three.js 連携: XrController + xrScene](#5-threejs-連携)
6. [AR 配置の正統パターン: Raycaster + Y=0 平面](#6-ar-配置の正統パターン)
7. [フォールバック戦略](#7-フォールバック戦略)
8. [モバイルブラウザ注意点](#8-モバイルブラウザ注意点)
9. [naiken-ar への具体的適用](#9-naiken-ar-への具体的適用)
10. [参考プロジェクト一覧](#10-参考プロジェクト一覧)
11. [未解決・今後の調査](#11-未解決今後の調査)

---

## 1. 背景

### 1.1 オープンソース化の経緯

| 日付 | 出来事 |
|------|--------|
| 2026-02-28 | 8th Wall フレームワークが **MIT ライセンス** で GitHub 公開（[github.com/8thwall/8thwall](https://github.com/8thwall/8thwall)） |
| 2026-02-28 | 旧ホスト型プラットフォーム（8thwall.com コンソール）**廃止**。全ユーザーは OSS 版へ移行必須 |
| 2026-05-18 | 旧リポジトリ `8thwall/web` **アーカイブ**（PR/Issue 受付停止）。新リポジトリ `8thwall/8thwall` に完全移行 |
| 2027-02-28（予定）| 旧プラットフォームの既存公開体験が **読み取り専用で動作継続** する最終期限 |

**重要な意味**: 旧 `8thwall/web` の examples（`examples/threejs/placeground` 等）は**アーカイブ済みで更新されない**。新規開発は `8thwall/8thwall` のコードとドキュメントだけを見る。

### 1.2 ライセンス

- **フレームワーク本体・コアモジュール**: MIT（商用利用・改変・再配布自由）
- **SLAM モジュール（`@8thwall/engine-binary`）**: **バイナリ専用ライセンス**。ソースコード非公開。npm からバイナリとして配布。
- **著作権**: Niantic Spatial, Inc. が保持。コミュニティ駆動開発（GitHub + Discord）。

> **実務上の意味**: `npm install @8thwall/engine-binary` で SLAM は使える。ソース改変は不可だが、MIT 部分（パイプラインロジック、xrextras）は自由。アプリキー不要。

---

## 2. アーキテクチャ全体像

### 2.1 4層パッケージ構成

```
@8thwall/
├── engine          ← AR モジュール群（SLAM, Face Effects, Image Targets, Sky Effects）
├── ecs             ← Studio 用ゲームエンジン（A-Frame 非依存の独自 ECS）
├── xrextras        ← XR/3D ヘルパーユーティリティ（FullWindowCanvas, Loading, RuntimeError）
└── landing-page    ← 非対応デバイス向けフォールバック体験テンプレート
```

naiken-ar が使っているのは:
- `@8thwall/engine-binary`（CDN 経由）→ SLAM + カメラパイプライン
- `@8thwall/xrextras`（CDN 経由）→ `FullWindowCanvas`, `Loading`, `RuntimeError`

**使っていないが使う価値があるもの**:
- `landing-page` → 非対応デバイス向けフォールバック。後述 §7。

### 2.2 データフロー（全体像）

```
[カメラハードウェア]
        │
        ▼
  SLAM エンジン（@8thwall/engine-binary, バイナリ）
        │ 各フレーム: 6DoF ポーズ + 特徴点 + 平面検出
        ▼
  ┌─────────────────────────────────────────────┐
  │         Camera Pipeline（登録順に実行）        │
  │                                             │
  │  onBeforeRun  → onStart → onUpdate（毎フレーム）│
  │                     ↓                       │
  │              processCpuResult.reality        │
  │              { rotation, position, intrinsics }│
  └─────────────────────────────────────────────┘
        │
        ▼
  ┌──────────────────────┐
  │  XR8.Threejs.xrScene()│
  │  .scene / .camera    │  ← SLAM が camera のポーズを毎フレーム上書き
  │  / .renderer         │
  └──────────────────────┘
        │
        ▼
  [Three.js シーン: 仮想オブジェクト + 床面 + 光源]
        │
        ▼
  [Canvas に描画（カメラ映像 + 3D オブジェクト合成）]
```

**核心**: SLAM が Three.js の `camera`（`PerspectiveCamera`）の `position` / `rotation` / `projectionMatrix` を物理カメラに**毎フレーム上書き**する。開発者は仮想オブジェクトを `scene` に置くだけで、正しい位置に重畳描画される。

---

## 3. カメラパイプラインモジュール

### 3.1 基本形

8th Wall の唯一の拡張ポイント。全ロジックは「名前付きモジュール」として登録する:

```typescript
XR8.addCameraPipelineModules([
  // 組み込みモジュール
  XR8.GlTextureRenderer.pipelineModule(),   // カメラ映像を canvas に描画
  XR8.Threejs.pipelineModule(),             // Three.js シーン管理
  XR8.XrController.pipelineModule(),        // SLAM ポーズ・hitTest

  // xrextras（ユーティリティ）
  XRExtras.FullWindowCanvas.pipelineModule(), // canvas リサイズ
  XRExtras.Loading.pipelineModule(),          // ローディング表示
  XRExtras.RuntimeError.pipelineModule(),     // ランタイムエラー表示

  // ★ アプリ固有モジュール（これが本体）
  {
    name: 'myapp-main',  // ★ 必須。全モジュール間で一意
    onBeforeRun: () => { /* Promise 可。ブロックする */ },
    onStart: () => { /* camera, scene, renderer が使える */ },
    onUpdate: () => { /* 毎フレーム */ },
    onException: (err) => { /* エラーハンドリング */ },
    listeners: [
      { event: 'reality.imagefound', process: (e) => {} },
      { event: 'reality.imageupdated', process: (e) => {} },
      { event: 'reality.imagelost', process: (e) => {} },
    ],
  },
]);

XR8.run({ canvas });
```

### 3.2 実行順序（フレームサイクル）

```
初回のみ:
  onBeforeRun（全モジュール）→ 全 Promise 解決待ち
  → onCameraStatusChange: requesting → hasStream → hasVideo
  → onStart（全モジュール）

毎フレーム:
  onProcessGpu → onProcessCpu → onUpdate → onRender
```

**注意**: 旧バージョンのドキュメントでは `onRender` があるが、`XR8.runPreRender()` / `XR8.runPostRender()` 使用時は呼ばれない。Three.js のデフォルトパイプラインでは `onUpdate` がメインループ。

### 3.3 `onBeforeRun` の重要性（★ naiken-ar 未使用）

`onBeforeRun` は **Promise を返すと後続パイプラインをブロック** する。全モジュールの `onBeforeRun` Promise が解決するまで `onStart` / `onCameraStatusChange` に進まない。

**ユースケース**:
- 3D アセットのプリロード（GLTF, テクスチャ）
- 動的な設定読み込み
- 権限チェック

```typescript
{
  name: 'preloader',
  onBeforeRun: async () => {
    // この Promise が解決するまで onStart が呼ばれない
    await loadAssets();
    console.log('All assets loaded, pipeline proceeds');
  },
}
```

### 3.4 `onCameraStatusChange` の重要性（★ naiken-ar 未使用）

カメラ権限の状態をきめ細かく追える。4つの離散状態:

```
正常フロー:  requesting → hasStream → hasVideo
失敗フロー:  requesting → failed
```

各状態で有効なコールバック引数:

| 状態 | `stream` (MediaStream) | `video` (HTMLVideoElement) | `config` |
|------|------------------------|----------------------------|----------|
| `requesting` | ❌ | ❌ | ✅ |
| `hasStream` | ✅ | ❌ | ❌ |
| `hasVideo` | ✅ | ✅ | ❌ |
| `failed` | ❌ | ❌ | ❌ |

```typescript
{
  name: 'camera-monitor',
  listeners: [
    {
      event: 'camera.status',
      process: ({ status, stream, video, config }: {
        status: 'requesting' | 'hasStream' | 'hasVideo' | 'failed';
        stream?: MediaStream;
        video?: HTMLVideoElement;
        config?: unknown;
      }) => {
        switch (status) {
          case 'requesting':
            showMessage('カメラの許可を求めています…');
            break;
          case 'hasStream':
            // MediaStream は取得できたが video 要素未初期化
            break;
          case 'hasVideo':
            // カメラ映像が video 要素に流れ始めた = AR 開始可能
            hideMessage();
            break;
          case 'failed':
            // 権限拒否 or カメラ未搭載 → フォールバック表示
            showFallback('カメラが使えません。平面図モードをお試しください。');
            break;
        }
      },
    },
  ],
}
```

> **naiken-ar への示唆**: 現在 `statusEl` で「床にカメラを向けてください…」だけ出しているが、権限拒否時の UX がない。`onCameraStatusChange` で `failed` を拾い、即座に平面図フォールバックを提案すべき。

---

## 4. カメラライフサイクル

### 4.1 初期化タイミング

```
XR8.run({ canvas }) 呼び出し
  → カメラ権限リクエスト
  → onCameraStatusChange: requesting
  → MediaStream 取得 → hasStream
  → video 要素初期化 → hasVideo
  → onStart（ここで初めて XR8.Threejs.xrScene() が有効）
```

**即**: `onStart` より前に `XR8.Threejs.xrScene()` を呼んではいけない。`null` または未初期化オブジェクトが返る。

### 4.2 実行中の制約

| 操作 | 可能か | 備考 |
|------|--------|------|
| `disableWorldTracking` の切り替え | ❌ | `XR8.run()` 前に設定必須。実行中変更不可 |
| パイプラインモジュールの追加 | ❌ | `XR8.run()` 前に全モジュールを登録する |
| `XR8.stop()` → 再 `XR8.run()` | ✅ | 完全に破棄してから再初期化 |

### 4.3 `disableWorldTracking` の正しい設定

```typescript
// ✅ 正しい: XR8.run() の前に設定
const xrController = XR8.XrController.pipelineModule();
XR8.XrController.configure({ disableWorldTracking: false }); // false = SLAM ON（デフォルト）
XR8.addCameraPipelineModules([xrController, ...]);
XR8.run({ canvas });

// ❌ 間違い: run() の後で変更しても無効
XR8.run({ canvas });
XR8.XrController.configure({ disableWorldTracking: true }); // 無視される
```

**デフォルトは `false`（SLAM 有効）**。SLAM を切るとレイキャストで Y=0 平面との交差が物理床面と一致しなくなるため、**家具配置では SLAM を必ず ON にすること**。

---

## 5. Three.js 連携

### 5.1 `XR8.Threejs.xrScene()` — 唯一の入口

```typescript
// onStart 内でのみ呼ぶ
const xrScene = XR8.Threejs.xrScene();
const scene = xrScene.scene;       // THREE.Scene（これに家具を add）
const camera = xrScene.camera;     // THREE.PerspectiveCamera（SLAM が上書き）
const renderer = xrScene.renderer; // THREE.WebGLRenderer（背景透過済み）
```

**この3つは自前で `new` しない。** 8th Wall が管理するインスタンスを使う。自前で `new THREE.Scene()` や `new THREE.WebGLRenderer()` を作ると、カメラ映像との合成が壊れる。

### 5.2 カメラポーズの流れ（内部詳細）

```
SLAM エンジン
  → processCpuResult.reality = {
      rotation: { w, x, y, z },   // クォータニオン
      position: { x, y, z },      // ワールド座標
      intrinsics: number[16],     // 4x4 射影行列（列優先）
    }
  → XR8.Threejs パイプラインモジュール
    → xrScene.camera.position.copy(reality.position)
    → xrScene.camera.quaternion.copy(reality.rotation)
    → xrScene.camera.projectionMatrix.fromArray(reality.intrinsics)
```

Y=0 が物理床面と一致するのは SLAM がカメラの**ワールド空間での高さ**をトラッキングしているから。`position.y` が実際のカメラ高さ（≒床からの高さ）になる。

### 5.3 レンダリング順序

1. `XR8.GlTextureRenderer` がカメラ映像を canvas に描画（背景）
2. Three.js が `scene` をその上に合成（`renderer` はアルファブレンド対応済み）

**開発者は `renderer.render(scene, camera)` を自前で呼ばない。** 8th Wall のパイプラインが自動で呼ぶ。

---

## 6. AR 配置の正統パターン

### 6.1 最重要知見: hitTest API は使わない

deep-research で判明した最も重要な事実:

> **8th Wall の公式配置サンプル `placeground` は `XR8.XrController.hitTest()` を一切使っていない。**
> 代わりに **`THREE.Raycaster` + Y=0 透明平面** で配置する。

このパターンが正統である理由:
1. SLAM がカメラポーズを Y=0 床面に同期するため、**静的 Y=0 平面とのレイキャスト交点が実世界の床面と一致する**
2. hitTest は SLAM 特徴点への依存が強く、平面検出の品質に左右される
3. Raycaster は完全に決定論的（特徴点がない場所でも必ず交点が計算できる）

### 6.2 実装: Y=0 透明平面セットアップ

```typescript
// onStart 内
const GROUND_Y = 0; // 8th Wall: Y=0 = 床面

// ★ 透明平面（raycaster のターゲット。視覚的には見えない）
const groundPlaneGeo = new THREE.PlaneGeometry(100, 100).rotateX(-Math.PI / 2);
const groundPlaneMat = new THREE.MeshBasicMaterial({ visible: false });
const groundPlane = new THREE.Mesh(groundPlaneGeo, groundPlaneMat);
groundPlane.position.y = GROUND_Y;
scene.add(groundPlane);

// ★ レイキャスト用の数学平面（geometry から作る方が軽い）
const groundPlaneMath = new THREE.Plane(
  new THREE.Vector3(0, 1, 0), // 法線（上向き）
  -GROUND_Y                     // 原点からの距離
);
```

### 6.3 レティクル更新: 画面中央からのレイキャスト

```typescript
const raycaster = new THREE.Raycaster();

function updateReticle(): void {
  // NDC (0, 0) = 画面中央
  raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);

  const intersection = new THREE.Vector3();
  const hit = raycaster.ray.intersectPlane(groundPlaneMath, intersection);

  if (hit && Number.isFinite(intersection.x) && Number.isFinite(intersection.z)) {
    reticle.visible = true;
    reticle.position.copy(intersection);
    reticle.position.y = GROUND_Y + 0.001; // z-fighting 防止
  } else {
    reticle.visible = false;
  }
}
```

**注意**: レイキャスト対象は `groundPlaneMath`（数学的平面）。`groundPlane`（mesh）を `raycaster.intersectObjects()` で使うと、`visible: false` により交差判定が行われないため、必ず `ray.intersectPlane()` を使う。

### 6.4 タップ配置: 画面タップ位置からのレイキャスト

```typescript
function onTap(clientX: number, clientY: number): void {
  // ポインタ座標を正規化デバイス座標（NDC）に変換
  const rect = canvas.getBoundingClientRect();
  const ndc = new THREE.Vector2(
    ((clientX - rect.left) / rect.width) * 2 - 1,
    -((clientY - rect.top) / rect.height) * 2 + 1,
  );

  raycaster.setFromCamera(ndc, camera);

  const intersection = new THREE.Vector3();
  if (raycaster.ray.intersectPlane(groundPlaneMath, intersection)) {
    // intersection はワールド座標（Y=0）
    placeFurniture(intersection);
  }
}
```

### 6.5 ドラッグ移動: 毎フレームのポインタ位置からレイキャスト

```typescript
function onDrag(clientX: number, clientY: number): void {
  const ndc = screenToNdc(clientX, clientY, canvas);
  raycaster.setFromCamera(ndc, camera);

  const intersection = new THREE.Vector3();
  if (raycaster.ray.intersectPlane(groundPlaneMath, intersection)) {
    dragTarget.position.x = intersection.x;
    dragTarget.position.z = intersection.z;
    dragTarget.position.y = GROUND_Y; // 床面に固定
    // エッジ・影も追随
    dragTarget.edges.position.copy(dragTarget.position);
    dragTarget.shadow.position.set(intersection.x, GROUND_Y - 0.01, intersection.z);
  }
}
```

### 6.6 家具メッシュの作成（床面に立たせる）

```typescript
function createFurnitureMesh(cat: FurnitureItem, pos: THREE.Vector3) {
  const w = cat.w / 1000; // mm → m
  const h = cat.h / 1000;
  const d = cat.d / 1000;

  const geo = new THREE.BoxGeometry(w, h, d);
  // ★ ジオメトリを Y+ にオフセット → 底面が Y=0 に来る
  geo.translate(0, h / 2, 0);

  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(pos.x, GROUND_Y, pos.z);
  // mesh.position.y = GROUND_Y(=0) + geo.translate(h/2) = 底面が Y=0

  return mesh;
}
```

**ジオメトリの translate がキモ**: `BoxGeometry` の中心は原点なので、`translate(0, h/2, 0)` してから `position.y = 0` に置くことで、箱の**底面が床面**に立つ。

### 6.7 回転: 2本指（家具配置の典型的なジェスチャー）

```typescript
function getTwoFingerAngle(pointers: Map<number, {x: number; y: number}>): number {
  const pts = Array.from(pointers.values());
  if (pts.length < 2) return 0;
  return Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);
}

// pointermove 内
if (dragTarget && activePointers.size >= 2) {
  const angle = getTwoFingerAngle(activePointers);
  const delta = angle - lastTwoFingerAngle;
  dragTarget.mesh.rotation.y += delta;  // Y 軸まわり（鉛直軸）のみ回転
  dragTarget.edges.rotation.y += delta;
  dragTarget.shadow.rotation.y += delta;
  lastTwoFingerAngle = angle;
}
```

**家具配置では Y 軸回転だけ**。X/Z 軸回転させると「倒れた家具」になるので不要。

### 6.8 影（簡易ドロップシャドウ）

```typescript
const shadowGeo = new THREE.PlaneGeometry(w * 1.05, d * 1.05);
const shadow = new THREE.Mesh(shadowGeo, new THREE.MeshBasicMaterial({
  color: 0x000000,
  transparent: true,
  opacity: 0.3,
  side: THREE.DoubleSide,
  depthWrite: false, // ★ z-fighting 防止
}));
shadow.rotation.x = -Math.PI / 2; // 水平
shadow.position.y = GROUND_Y - 0.01; // 床面のわずか下
shadow.renderOrder = -1; // 他より先に描画（背面）
```

### 6.9 hitTest との使い分け

| 状況 | 推奨 |
|------|------|
| 床面に家具を置く | **Raycaster + Y=0 平面**（決定論的・安定） |
| 垂直な壁面にものを貼る | hitTest で垂直面検出が必要かも |
| 任意の特徴点上に配置 | hitTest の `FEATURE_POINT` |
| 画像ターゲット上に配置 | `reality.imagefound` イベント |

**naiken-ar は家具を床に置くだけなので、Raycaster + Y=0 で十分かつ最善。**

---

## 7. フォールバック戦略

### 7.1 3層フォールバック設計

```
第1層: AR 正常動作（SLAM + Raycaster）
  ↓ カメラ権限エラー / SLAM 初期化失敗 / 10秒経過
第2層: AR モード内フォールバック（「平面図で見る」ボタン表示）
  ↓ ユーザーがクリック
第3層: 2D 平面図モード（MVP 本体。常に動く）
```

### 7.2 `landing-page` パッケージ

8th Wall 公式の `@8thwall/landing-page` は、**非対応デバイスが URL にアクセスした瞬間に**自動検出してフォールバック表示する仕組み。

naiken-ar では `isARSupported()` で自前判定しているが、`landing-page` を使うと:
- WebGL 有無だけでなく SLAM 互換性もチェック
- より細かい非対応理由を表示可能

**ただし導入コストあり（別バンドル）。静的サイトの naiken-ar では現状の自前判定で十分。**

### 7.3 実装: フォールバックタイマー

```typescript
let fallbackTimer: number | null = null;

function armFallbackTimer(): void {
  fallbackTimer = setTimeout(() => {
    if (!planeFound && fallbackBtn) {
      fallbackBtn.style.display = 'block';
      statusEl.style.display = 'none';
    }
  }, 10000); // 10秒で表示
}

// onStart で planeFound = true になったら解除
function markPlaneFound(): void {
  if (planeFound) return;
  planeFound = true;
  if (fallbackTimer) { clearTimeout(fallbackTimer); fallbackTimer = null; }
  statusEl.style.display = 'none';
}
```

**naiken-ar の現在の実装はこれで適切**。10秒は妥当（SLAM 初期化は通常 2-5 秒）。

---

## 8. モバイルブラウザ注意点

### 8.1 iOS Safari

| 項目 | 制約・注意 |
|------|-----------|
| WebRTC / `getUserMedia` | iOS 14.3+ で対応。HTTP では動作しない（**HTTPS 必須**） |
| メモリ制限 | **VRAM 上限が厳しい**（機種によるが ~200-400MB 程度）。高ポリゴンモデルは避ける |
| 背面カメラ | `facingMode: 'environment'` 必須 |
| Canvas 合成 | `willReadFrequently: true` 不要（8th Wall が管理） |
| ホームバー | `safe-area-inset-bottom` でパディング確保 |

### 8.2 Android Chrome

| 項目 | 制約・注意 |
|------|-----------|
| WebGL 2.0 | Android 7+ で対応。`EXT_color_buffer_float` 非対応機あり |
| カメラ解像度 | 機種により 720p 固定のものがある。8th Wall が自動調整 |
| バッテリー | SLAM は CPU 負荷が高い。機種によっては発熱でフレームレート低下 |

### 8.3 共通注意点

1. **HTTPS 必須**: カメラアクセスは `getUserMedia` を使うため。`vite --https`（`@vitejs/plugin-basic-ssl`）で開発。
2. **`touch-action: none`**: ポインタ操作を奪うため canvas に必須。naiken-ar は設定済み。
3. **`pointer-events`**: UI（ボタン等）に `pointer-events: auto`、canvas に `pointer-events: none` にしないとタップが奪われる。naiken-ar は UI だけ `pointer-events: auto` で適切。
4. **背景タブ**: `requestAnimationFrame` が停止する。AR 使用中はアクティブタブ維持必須。

---

## 9. naiken-ar への具体的適用

### 9.1 現在の実装評価（Session 3 時点）

| 項目 | 状態 | 評価 |
|------|------|------|
| hitTest → Raycaster 移行 | ✅ 完了 | deep-research で裏付けられた正しい判断 |
| Y=0 透明平面 | ✅ 実装済み | `PlaneGeometry(100,100)` + `visible: false` |
| `ray.intersectPlane()` | ✅ 実装済み | `groundPlaneMath` 使用。正しい |
| 家具の `geo.translate(0, h/2, 0)` | ✅ 実装済み | 底面が床に立つ |
| ドラッグ + 回転 | ✅ 実装済み | pointer 操作 + 2本指回転 |
| 10秒フォールバック | ✅ 実装済み | `armFallbackTimer()` |
| `onBeforeRun` | ❌ 未使用 | 現状不要だが、アセットプリロード時に検討 |
| `onCameraStatusChange` | ❌ 未使用 | **改善推奨**: 権限拒否時の即時フィードバック |
| `landing-page` 統合 | ❌ 未使用 | 自前判定で十分。コストに見合わない |
| hitTest API の `HIT_TYPES` 定数 | ⚠️ 定義のみ残存 | `xr8.ts` に使われていない定数が残っている |
| AR↔2D の `state.placed` 同期 | ❌ ドラッグ後未同期 | 既知の carryover |

### 9.2 改善提案1: `onCameraStatusChange` で権限拒否ハンドリング

```typescript
// modeAR.ts のパイプラインモジュールに追加
listeners: [
  {
    event: 'camera.status',
    process: ({ status }: { status: string }) => {
      if (!stillActive() || disposed) return;
      if (status === 'failed') {
        // カメラ権限拒否 → 即座にフォールバック提案
        if (statusEl) {
          statusEl.textContent = 'カメラが使えません。平面図モードをご利用ください。';
          statusEl.style.display = '';
        }
        if (fallbackBtn) {
          fallbackBtn.style.display = 'block';
        }
        // フォールバックタイマーを早める
        if (fallbackTimer) { clearTimeout(fallbackTimer); fallbackTimer = null; }
      }
    },
  },
],
```

### 9.3 改善提案2: `xr8.ts` の不要な定数を削除

`HIT_TYPES` 定数（`xr8.ts:104`）は hitTest API 廃止に伴い使われていない。削除してよい:
- `export const HIT_TYPES` → 削除
- `HitTestResult` インターフェース（`xr8.ts:16-21`）→ 同上

### 9.4 改善提案3: 家具選択バーが非表示の間の無操作を改善

現在 `furnBar` は AR 起動直後 `display:none` → `onStart` で `display:''`。この間ユーザーは何もできない。`onBeforeRun` で家具バーを先に表示しておけば、カメラ準備中も家具を選べる。

### 9.5 改善提案4: 配置状態の同期（carryover の具体化）

```typescript
// onPointerUp でドラッグ終了時に state.placed を更新
function syncPlacedState(pm: PlacedMesh): void {
  const idx = state.placed.findIndex(p => p.uid === pm.uid);
  if (idx >= 0) {
    state.placed[idx] = {
      ...state.placed[idx],
      x: Math.round(pm.mesh.position.x * 1000),
      y: Math.round(pm.mesh.position.z * 1000),
      rot: Math.round(pm.mesh.rotation.y * 1000) / 1000,
    };
  }
}
```

---

## 10. 参考プロジェクト一覧

### 10.1 公式リポジトリ

| リポジトリ | 状態 | 内容 |
|-----------|------|------|
| [8thwall/8thwall](https://github.com/8thwall/8thwall) | **Active** | 現行の OSS 版本体。engine, ecs, xrextras, landing-page |
| [8thwall/web](https://github.com/8thwall/web) | **Archived** (2026-05-18) | 旧 examples。placeground 等の参照には使えるが更新なし |

### 10.2 必読サンプル

| サンプル | 場所 | 学べること |
|----------|------|-----------|
| **placeground** | `8thwall/web` examples/threejs/placeground | Raycaster + Y=0 平面配置（**最重要**） |
| hold-drag | `8thwall/web` examples/threejs | ドラッグジェスチャー + 回転 |
| threejs-composite | `8thwall/8thwall` | Three.js シーン合成の最小例 |

### 10.3 コミュニティリポジトリ

| リポジトリ | 作者 | 注目点 |
|-----------|------|--------|
| [8thwall-vue3-threejs-boilerplate](https://github.com/ChihYungChang/8thwall-vue3-threejs-boilerplate) | ChihYungChang | Vue3 + Pinia でパイプラインと3Dロジックを疎結合に分離 |
| [8thwallmcp](https://github.com/superdwayne/8thwallmcp) | superdwayne | 8th Wall セットアップ自動化 MCP ツール。Three.js スクリプト生成パターンあり |
| chameleon-ar | (自前) | naiken-ar の xr8.ts 移植元。CDN ロードパターン |

### 10.4 公式ドキュメント

| URL | 内容 |
|-----|------|
| [8thwall.org/docs/engine/overview](https://8thwall.org/docs/engine/overview) | 現行 OSS 版エンジン概要 |
| [8thwall.com/docs/api/engine/xr8](https://www.8thwall.com/docs/api/engine/xr8) | 旧 API リファレンス（リダイレクトされるが内容は有効） |
| [8thwall.com/docs/legacy/](https://www.8thwall.com/docs/legacy/) | レガシー API 詳細（`onCameraStatusChange` 等の詳細な説明あり） |

---

## 11. 未解決・今後の調査

1. **iOS Safari VRAM 制限の定量データ**: 機種ごとの具体的な上限。複数家具を置いた場合のポリゴン数閾値。
2. **SLAM モジュールのライセンス変更可能性**: コミュニティ駆動開発下でバイナリ配布形態が変わるか。
3. **`landing-page` パッケージの詳細**: 非対応端末の具体的な判定ロジックとカスタマイズ方法。
4. **WebXR との相互運用**: 8th Wall OSS が WebXR の `hit-test` API と将来的に統合するか。
5. **マルチタッチのジェスチャー競合**: ピンチズームと2本指回転の同時利用時の解決パターン。

---

## 付録A: 最小動作テンプレート

```typescript
// 8th Wall OSS + Three.js Raycaster 配置の最小テンプレート
import * as THREE from 'three';

async function startAR(canvas: HTMLCanvasElement) {
  // 1. CDN ロード（xr8.ts の load8thWall() 相当）
  const { XR8, XRExtras } = await load8thWall();

  // 2. パイプライン登録
  XR8.addCameraPipelineModules([
    XR8.GlTextureRenderer.pipelineModule(),
    XR8.Threejs.pipelineModule(),
    XR8.XrController.pipelineModule(),
    XRExtras.FullWindowCanvas.pipelineModule(),
    {
      name: 'myapp',
      onStart: () => {
        const { scene, camera } = XR8.Threejs.xrScene();

        // 光源
        scene.add(new THREE.AmbientLight(0xffffff, 1.0));

        // Y=0 透明平面（raycaster ターゲット）
        const groundPlane = new THREE.Mesh(
          new THREE.PlaneGeometry(100, 100).rotateX(-Math.PI / 2),
          new THREE.MeshBasicMaterial({ visible: false }),
        );
        scene.add(groundPlane);

        const groundMath = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
        const raycaster = new THREE.Raycaster();

        // タップ配置
        canvas.addEventListener('pointerdown', (e) => {
          const rect = canvas.getBoundingClientRect();
          const ndc = new THREE.Vector2(
            ((e.clientX - rect.left) / rect.width) * 2 - 1,
            -((e.clientY - rect.top) / rect.height) * 2 + 1,
          );
          raycaster.setFromCamera(ndc, camera);
          const pt = new THREE.Vector3();
          if (raycaster.ray.intersectPlane(groundMath, pt)) {
            const geo = new THREE.BoxGeometry(0.5, 0.5, 0.5).translate(0, 0.25, 0);
            const mesh = new THREE.Mesh(geo,
              new THREE.MeshPhongMaterial({ color: 0x888888 }));
            mesh.position.copy(pt);
            scene.add(mesh);
          }
        });
      },
    },
  ]);

  // 3. 起動
  XR8.run({ canvas });
}
```

## 付録B: 旧 8th Wall（ホスト型）との差分

| 項目 | 旧（~2026-02） | 新（OSS） |
|------|---------------|----------|
| アプリキー | 必須 | **不要** |
| ホスティング | 8thwall.com がホスト | **自前ホスティング** |
| プロジェクト管理 | Web コンソール（非公開） | GitHub（OSS） |
| 課金 | 従量制（~$0.02/view） | **無料**（MIT） |
| ドキュメント | 8thwall.com | 8thwall.org + GitHub README |
| 問い合わせ | サポートチケット | GitHub Issues + Discord |
| サンプルコード | `8thwall/web`（Archived） | `8thwall/8thwall` |

---

> **このドキュメントの鮮度**: 2026-07-01 時点。8th Wall OSS 公開から約4ヶ月。API はコミュニティ駆動開発により今後変更の可能性あり。更新時は [8thwall/8thwall](https://github.com/8thwall/8thwall) の最新 README と CHANGELOG を確認すること。
