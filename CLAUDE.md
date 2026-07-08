## 現在のステータス

**最終更新**: 2026-07-08 (Session 1) | **repo**: [8th-wall-lifesize](https://github.com/TaichiAkimoto/8th-wall-lifesize)

**構造**: 8th Wall OSS (MIT) の SLAM absolute scale + onBeforeRun プリロード + clone() instant summon の3層アーキテクチャ
**検証**: ar-menu / naiken-ar / sam-3d-golf の3プロジェクトで実機検証済みパターンの合成（本リポジトリ自体の実機検証は pending）
**配信**: GitHub Pages or Firebase Hosting (静的SPA)。HTTPS 必須、app key 不要。

### 直近セッション

- **Session 1 (2026-07-08)**: 7エージェント並列探索 + リファレンス実装 + 理論レポート。詳細: [.claude/sessions/2026-07-08-lifesize-summon-established.md](.claude/sessions/2026-07-08-lifesize-summon-established.md)

**全セッション索引**: [.claude/sessions/README.md](.claude/sessions/README.md)

### 次にやること

- 🔴 実機（Pixel 8 Pro）でキャリブレーション→召喚のフルフロー検証
- 🔴 テスト用 GLB モデルを models/ に追加
- 📝 他リポジトリ（ar-menu, naiken-ar 等）からの参照確認

---

# 8th Wall: 実物大インスタント召喚 (Life-Size Instant Summon)

> **確立日**: 2026-07-08
> **情報源**: `docs/8th-wall-oss-reference.md` (101 agents, 39分 deep-research) +
> ar-menu / naiken-ar / sam-3d-golf の実装分析 +
> Web 検索 (8th Wall 公式フォーラム・ドキュメント) +
> Codex CLI セカンドオピニオン
> **8th Wall バージョン**: OSS (MIT, 2026-02-28 公開). app key 不要、セルフホスト。

---

## 概要

8th Wall WebAR で「実物大の3Dオブジェクトを、ローディング時間ゼロで召喚する」技術を確立した。
SlAM が実世界メートル単位でトラッキングする特性を活かし、モデルを `onBeforeRun` で
プリロード・プリパースしておき、タップ時に clone して即表示する。

**コアパターン: 「ロード」と「召喚」を分離する。**
- ロード: `onBeforeRun` (パイプライン開始前、カメラ起動と並列)
- 召喚: キャッシュから clone → シーンに add（0ms、ネットワーク不要）

---

## アーキテクチャ

```
[ユーザーがURLを開く]
  │
  ├─→ load8thWall()          ← CDNからエンジンロード
  └─→ preloadModel(url[])    ← 全GLBをfetch+parse+GPUウォーム
        │
        ▼
  XR8.run({ canvas })
        │
  onBeforeRun (Promise) ─── パイプラインをブロック
        │
  onStart ─── scene, camera, renderer 初期化
        │         ├─ Y=0 透明床面 (レイキャスト用)
        │         ├─ 光源 (Ambient + Hemisphere + Directional)
        │         ├─ 影受け面 (ShadowMaterial)
        │         ├─ レティクル (距離比例スケール)
        │         └─ キャリブレーションリング
        │
  onUpdate (毎フレーム)
        ├─ レティクル位置更新 (画面中央 → Y=0 レイキャスト)
        └─ キャリブレーション進捗計算 (XZ累積移動量)
        │
  [ユーザーが床をタップ]
        │
        ▼
  instantSummon(url, position)
        ├─ cache.get(url) → original.clone(true)
        ├─ scene.add(clone)
        └─ animateSummon(): 地下 → 350ms待機 → 200ms上昇
```

---

## 1. 実世界スケール (Real-World Scale)

### 1.1 設定

```typescript
// XR8.run() の前に設定。後から変更不可。
XR8.XrController.configure({ scale: 'absolute' });
XR8.run({ canvas });
```

| モード | 単位 | 挙動 |
|--------|------|------|
| `'absolute'` | **メートル** | 1 unit = 1m。Y=0 = 物理床面。キャリブレーション必須 |
| `'responsive'` (default) | 任意 | サイズは端末-面間距離に依存。実寸保証なし |

### 1.2 キャリブレーション

`scale: 'absolute'` を使うには、SLAM が実スケールを推定するための
**パララックス（視差）データ**が必要。ユーザーに左右スウェイを促す。

**閾値（ar-menu `CalibrationTracker` で実証済み）:**
- XZ 累積移動量 ≥ 0.5m（20-30cm のスウェイ × 2-3回）
- 経過時間 ≥ 2.0秒（一瞬のジャンプを除外）

**キャリブレーションUI パターン:**
1. 画面中央に円形プログレスリング（SVG stroke-dashoffset）
2. スウェイに応じてリングが埋まる
3. 完了したらリング非表示 → 配置モードに遷移

### 1.3 カメラポーズの流れ

```
SLAM Engine → processCpuResult.reality = {
  rotation: { w, x, y, z },   // クォータニオン
  position: { x, y, z },      // ワールド座標（メートル）
  intrinsics: number[16],     // 4x4 射影行列（列優先）
}
→ XR8.Threejs pipeline module
  → xrScene.camera.position.copy(reality.position)
  → xrScene.camera.quaternion.copy(reality.rotation)
  → xrScene.camera.projectionMatrix.fromArray(reality.intrinsics)
```

**Y=0 が物理床面と一致するのは、SLAM がカメラの実高さをトラッキングしているから。**
`position.y` = 実際のカメラ高さ（床からのメートル）。

### 1.4 既知の制限

| 問題 | 原因 | 対策 |
|------|------|------|
| モデルサイズが不正 | キャリブレーション未完了 | `coaching-overlay.hide` 相当のイベントを待つ |
| デバイス回転でスケール消失 | 既知のバグ（8th Wall スタッフ確認済み） | 回転時にリロードボタン表示 |
| 縦長オブジェクトが震える | SLAM ジッター (~0.5°/frame) | 小さいオブジェクトを推奨、または responsive scale |
| 床面が静的 | 初期化時の1回だけ検出、再検出なし | セッション中は固定 |

---

## 2. インスタントロード (Zero Loading Time)

### 2.1 3層プリロード戦略

#### Layer 1: ネットワーク（HTTP キャッシュウォーミング）

```typescript
// ブラウザキャッシュを温める（ar-menu パターン）
async function warmCache(url: string): Promise<void> {
  const res = await fetch(url);
  await res.arrayBuffer(); // フルダウンロードしてキャッシュに載せる
}
```

#### Layer 2: パース + GPU ウォーム（onBeforeRun 内）

```typescript
{
  name: 'preloader',
  onBeforeRun: async () => {
    // 全モデルを並列ロード + パース
    const results = await Promise.all(urls.map(async (url) => {
      const gltf = await gltfLoader.loadAsync(url);
      const model = gltf.scene;

      // GPU シェーダーコンパイルを事前実行
      renderer.compile(model, camera, scene);

      return { url, model };
    }));

    // キャッシュに格納
    modelCache = new Map(results.map(r => [r.url, r.model]));
  },
}
```

#### Layer 3: 召喚時（clone → 表示、0ms）

```typescript
function instantSummon(url: string, position: Vector3): THREE.Group {
  const cached = modelCache.get(url);
  const instance = cached.clone(true);  // geometry + material deep copy
  instance.position.copy(position);
  instance.visible = true;             // すでにシーンに入っていれば一瞬
  return instance;
}
```

### 2.2 DRACO 圧縮

**最も効果の大きい最適化。95% 削減（416KB FBX → 22KB GLB with DRACO）**

```bash
# 前処理
gltf-transform draco model.glb model-draco.glb
# または
gltf-pipeline -i model.glb -d --draco.compressionLevel 10 -o compressed.glb
```

```typescript
// ランタイム
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
const draco = new DRACOLoader();
draco.setDecoderPath('/draco/');       // 末尾 / 必須
draco.setDecoderConfig({ type: 'js' }); // 'wasm' はより高速
draco.preload();                       // onBeforeRun でプリロード
gltfLoader.setDRACOLoader(draco);
```

### 2.3 最適化チェックリスト

| 項目 | 目標値 |
|------|--------|
| GLB ファイルサイズ | < 1MB（DRACO 圧縮後） |
| ポリゴン数 | < 10,000（モバイルAR） |
| テクスチャ解像度 | albedo ≤ 1024x1024, normal ≤ 512x512 |
| 並列ロード数 | ≤ 6（ブラウザの同時接続制限） |
| キャッシュ容量 | ≤ 20モデル（メモリ上限） |

### 2.4 パイプライン最適化

**sam-3d-golf パターン: GLB ロードとカメラ起動を並列実行**

```typescript
const [, ] = await Promise.all([
  load8thWall(),                                 // CDN + SLAM 初期化
  Promise.all(models.map(m => preloadModel(m))), // GLB ダウンロード+パース
]);
// この時点でカメラもモデルも準備完了
```

### 2.5 超大型モデル向け: 低ポリ proxy → 詳細ストリーミング

建築スケール（50m+）のモデルでは、全データを一度にロードできない場合：

1. **低ポリ proxy を即表示**（< 50KB GLB）
2. **詳細メッシュをバックグラウンドでストリーム**
3. ロード完了したチャンクから `visibility` を切り替え

---

## 3. 配置システム (Placement)

### 3.1 正統パターン: Raycaster + Y=0 平面

**hitTest API は使わない。** 公式 `placeground` サンプルもこのパターン。

```typescript
// 数学的平面（レイキャスト用）
const groundMath = new THREE.Plane(
  new THREE.Vector3(0, 1, 0), // 法線（上向き）
  -planeY,                     // 原点からの距離 (0=床, 0.72=テーブル)
);

// スクリーン座標 → ワールド交点
function getGroundPoint(xNorm: number, yNorm: number): Vector3 | null {
  const ndc = new Vector2(xNorm * 2 - 1, -(yNorm * 2 - 1));
  raycaster.setFromCamera(ndc, camera);
  const intersection = new Vector3();
  const hit = raycaster.ray.intersectPlane(groundMath, intersection);
  if (!hit || !isFinite(intersection.x)) return null;
  if (camera.position.distanceTo(intersection) > 50) return null;
  return intersection;
}
```

**なぜ hitTest より優れているか:**
1. SLAM がカメラポーズを Y=0 に同期 → 静的 Y=0 平面との交点が実床面と一致
2. 決定論的。特徴点がない場所でも必ず交点が計算できる
3. hitTest は平面検出品質に依存し、結果が不安定

### 3.2 モデルの接地（床に立たせる）

```typescript
// バウンディングボックスから自動接地
const box = new THREE.Box3().setFromObject(model);
const center = box.getCenter(new THREE.Vector3());
const size = box.getSize(new THREE.Vector3());

// スケール正規化
const maxDim = Math.max(size.x, size.y, size.z);
model.scale.setScalar(targetSizeM / maxDim);

// 底面を Y=0 に（naiken-ar パターン）
model.position.set(
  -center.x * model.scale.x,
  -box.min.y * model.scale.y,  // これで底面が床面
  -center.z * model.scale.z,
);
```

### 3.3 任意の高さへの配置

```typescript
// 床: planeY = 0
// テーブル: planeY = 0.72
// 壁（仮）: 法線を水平に
const groundMath = new THREE.Plane(
  new THREE.Vector3(0, 1, 0),
  -planeY,
);
```

---

## 4. 自動スケール (Auto-Scale for Any Size)

### 4.1 コアフォーミュラ

```typescript
function computeScale(model: THREE.Group, targetSizeM: number): number {
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z);
  return targetSizeM / maxDim;
}
```

### 4.2 スケール戦略（オブジェクトサイズ別）

| サイズ | targetSizeM | 特殊処理 |
|--------|-------------|----------|
| 極小 (< 0.1m) | 実寸 | 近距離配置、レティクル縮小 |
| 小 (0.1-0.5m) | 実寸 | 標準配置 |
| 中 (0.5-3m) | 実寸 | 十分な距離で scale=1.0（ライフサイズ） |
| 大 (3-15m) | 実寸 | カメラ far clipping plane 拡張、ユーザー後退必要 |
| 超大 (15-50m) | 実寸 または 0.5-0.8 | 一部スケールダウン推奨（視認性のため） |
| 建築 (50m+) | スケールダウン推奨 | LOD, fog, プロキシモデル検討 |

### 4.3 距離適応スケール（sam-3d-golf パターン）

```typescript
function fitScaleAt(distanceM: number, contentHeightM: number, fovY: number): number {
  const FIT_FRACTION = 0.65; // 画面の65%を占める
  const visibleHeight = 2 * distanceM * Math.tan(fovY / 2);
  const scale = (FIT_FRACTION * visibleHeight) / contentHeightM;
  return Math.max(0.2, Math.min(1.0, scale)); // クランプ
  // 十分な距離で scale=1.0 になる（ライフサイズ）
}
```

**重要**: スケールは**配置時に1回だけ計算**する。連続再計算すると
「近づいても大きくならない」= AR の存在感が壊れる。

---

## 5. 距離感・接地感 (Distance & Depth Perception)

### 5.1 コンタクトシャドウ（接触影）

```typescript
// 放射グラデーションのテクスチャを生成
const canvas = document.createElement('canvas');
const ctx = canvas.getContext('2d')!;
const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
gradient.addColorStop(0, 'rgba(0,0,0,1)');
gradient.addColorStop(0.3, 'rgba(0,0,0,0.7)');
gradient.addColorStop(0.6, 'rgba(0,0,0,0.2)');
gradient.addColorStop(1, 'rgba(0,0,0,0)');

// 影メッシュ
const shadow = new THREE.Mesh(
  new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({
    map: new THREE.CanvasTexture(canvas),
    transparent: true,
    depthWrite: false,   // z-fighting 防止
    side: THREE.DoubleSide,
  }),
);
shadow.renderOrder = -1;
shadow.position.y = planeY + 0.002;
```

### 5.2 レティクル（配置カーソル）

- **距離比例スケール**: 遠くに行くほど大きく（視認性確保）
- **色分けフィードバック**: 
  - 白 = ライフサイズ配置可能（十分な距離）
  - 黄 = スケールダウンされる（距離不足）
- **EMA 平滑化**: 手ブレによるジッターを抑える

### 5.3 照明

```typescript
scene.add(new THREE.AmbientLight(0xffffff, 0.7));
scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 0.6));
const dir = new THREE.DirectionalLight(0xffffff, 0.8);
dir.position.set(1, 3, 2);
scene.add(dir);
```

### 5.4 オプションの深度キュー

- **床グリッド**: `GridHelper(20, 20)` で距離感のレファレンス
- **フォグ**: 大規模シーンで遠近感を強調
- **影受け面**: `ShadowMaterial` + `receiveShadow: true`

---

## 6. 召喚アニメーション (Summon Animation)

**naiken-ar 検証済みパターン:**

```
タップ
  → CSS ripple (550ms): タップ位置に同心円拡大
  → 350ms 待機（モデルは地下、Y=-h）
  → 200ms 上昇 (ease-out quad): Y=-h → Y=0
  → 完了。判定色更新。
```

```typescript
function animateRise(mesh: Mesh, startY: number, targetY: number): void {
  const PAUSE = 350, RISE = 200;
  const t0 = performance.now();

  function frame() {
    const elapsed = performance.now() - t0;
    if (elapsed < PAUSE) {
      mesh.position.y = startY;
      return requestAnimationFrame(frame);
    }
    const t = Math.min((elapsed - PAUSE) / RISE, 1);
    const eased = 1 - (1 - t) * (1 - t); // ease-out quad
    mesh.position.y = startY + (targetY - startY) * eased;
    if (t < 1) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
```

---

## 7. パイプラインモジュール完全形

```typescript
XR8.addCameraPipelineModules([
  XR8.GlTextureRenderer.pipelineModule(),      // カメラ映像
  XR8.Threejs.pipelineModule(),                // Three.js 管理
  XR8.XrController.pipelineModule(),           // SLAM ポーズ
  XRExtras.FullWindowCanvas.pipelineModule(),  // リサイズ
  XRExtras.Loading.pipelineModule(),           // ローディングUI
  XRExtras.RuntimeError.pipelineModule(),      // エラーUI

  // アプリ固有モジュール
  {
    name: 'lifesize-summoner',  // 一意な名前必須

    // プリロード（パイプラインをブロック）
    onBeforeRun: async () => {
      await Promise.all(models.map(m => preloadModel(m.url, m.size)));
    },

    // シーン初期化
    onStart: () => {
      const { scene, camera } = XR8.Threejs.xrScene();
      setupScene(scene);
      resetCalibration();
      // タップイベント
      canvas.addEventListener('pointerdown', onTap);
    },

    // 毎フレーム
    onUpdate: () => {
      updateReticle();
      updateCalibration();
    },

    // カメラ状態監視
    listeners: [{
      event: 'camera.status',
      process: ({ status }) => {
        if (status === 'failed') showFallback();
      },
    }],

    // エラーハンドリング
    onException: (err) => {
      console.error('[lifesize-summoner]', err);
      showErrorUI(err.message);
    },
  },
]);

// absolute scale は run() 前に設定
XR8.XrController.configure({ scale: 'absolute' });
XR8.run({ canvas });
```

---

## 8. フォールバック戦略

```
第1層: AR 正常（SLAM + Raycaster + インスタント召喚）
  ↓ カメラ権限拒否 / SLAM 失敗 / 10秒経過
第2層: エラーメッセージ + 「3Dビューアーで見る」ボタン
  ↓ ユーザーがクリック
第3層: 非AR 3Dビュー（OrbitControls, 常に動く）
```

---

## 9. モバイル実機注意点

| 項目 | 制約 |
|------|------|
| **HTTPS 必須** | `getUserMedia` が HTTP で動作しない |
| **iOS Safari VRAM** | ~200-400MB。高ポリゴンモデルは避ける |
| **背面カメラ** | `facingMode: 'environment'` 必須 |
| **SLAM CPU 負荷** | 高い。発熱でフレームレート低下 |
| **バックグラウンドタブ** | `requestAnimationFrame` 停止 |
| **`touch-action: none`** | canvas に必須（ポインタ操作を奪う） |
| **`pointer-events`** | UI は `auto`、canvas は `none` を適切に分離 |

---

## 10. ファイル構成

```
8th/
├── index.html              # エントリポイント
├── package.json            # three@0.171.0 + vite
├── vite.config.ts          # HTTPS dev server (:8791)
├── tsconfig.json
├── CLAUDE.md               # このドキュメント
├── src/
│   ├── config.ts           # 全定数（キャリブレーション閾値、光源 etc）
│   ├── xr8.ts              # 8th Wall CDN ローダー + 型定義 + bootXR8()
│   ├── modelManager.ts     # モデルプリロード・キャッシュ・instantSummon()
│   ├── summonRig.ts        # パイプラインモジュール + シーン管理
│   └── main.ts             # エントリポイント（DOM, キャリブレーション, 召喚）
└── models/                 # GLB モデル置き場
    ├── small/              # 小物 (0.05-0.3m)
    ├── medium/             # 中物 (0.3-2m)
    └── large/              # 大物 (2-10m+)
```

---

## 11. 起動方法

```bash
cd /Users/taichi/new/8th
npm install
npm run dev
# → https://<local-ip>:8791 をスマホで開く
# （同一ネットワーク必須。localhost ではカメラが動かない）
```

---

## 12. 参照リポジトリ・ドキュメント

| 情報源 | パス/URL | 内容 |
|--------|----------|------|
| **Desktop リファレンス** | `~/Desktop/8th-wall-oss-reference.md` | 8th Wall OSS 完全リファレンス (752行) |
| **ar-menu** | `~/new/ar-menu/src/ar/` | テーブル高さ配置、自動スケール、多層プリフェッチ、キャリブレーション |
| **naiken-ar** | `~/new/naiken-ar/src/` | 床面家具召喚、summonFurniture()、座標変換、Raycaster+Y=0 |
| **sam-3d-golf** | `~/new/sam-3d-golf/web/ar/` | 距離適応スケール、並列ロード、SLAM再アンカー、DRACOパイプライン |
| **8th Wall OSS** | `github.com/8thwall/8thwall` | OSS本体 (MIT) |
| **旧 examples** | `github.com/8thwall/web` (archived) | placeground 等の参照 |
| **公式ドキュメント** | `8thwall.org/docs/engine/overview` | エンジン概要 |
| **Legacy API** | `8thwall.com/docs/legacy/` | XrController.configure(), hitTest() 等 |
