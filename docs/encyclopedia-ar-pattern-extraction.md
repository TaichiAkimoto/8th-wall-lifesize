# encyclopedia AR 方式の抽出と一般化

> **調査日**: 2026-07-10
> **対象**: `encyclopedia/public/splat-viewer/ar.html` (270行)
> **比較対象**: 8th Wall OSS リファレンス実装 (`src/main.ts`, `src/summonRig.ts`, `src/modelManager.ts`)
> **目的**: 距離感・サイズ感が良好な AR 方式を抽出し、他プロジェクトに転用可能な一般パターンとして定式化する

---

## 1. 結論（エグゼクティブサマリ）

encyclopedia の AR が「調子がいい」理由は **3要素の組み合わせ** にある：

1. **Pre-calibrated size DB** — 全モデルに実寸(m)を事前登録。推測しない。
2. **BBox × SLAM absolute scale** — `scale = targetSizeM / maxBboxDim` の1行で実寸正規化が完結
3. **Camera-relative placement** — hit-test 不要。カメラ前方1.5mの床面に置くだけ。

コード270行。ジェスチャーなし。複数モデル管理なし。キャリブレーション手順なし。
**「削ぎ落とした結果、残ったものが正しく動く」** という設計。

既存の 8th Wall リファレンス（`summonRig.ts` など）が hit-test + キャリブレーション + ジェスチャー +
マルチインスタンス管理で ~1000行あるのと対照的。

---

## 2. アーキテクチャ比較

### 2.1 Encyclopedia AR（調査対象）

```
[8th Wall OSS (CDN, app key不要)]
  └─ scale: 'absolute'  ← SLAM が実世界メートルを提供
      │
      ▼
[SparkJS SplatMesh]  ← .splat ファイルをレンダリング
  ├─ getBoundingBox()  → 元サイズ取得
  ├─ scale = targetSizeM / maxDim  → 実寸正規化
  └─ position = camera前方1.5m, y=0  → 床面接地
      │
      ▼
[Three.js Scene]  ← 8th Wall が camera ポーズを毎フレーム上書き
  └─ モデルは static（配置後動かない）
```

### 2.2 8th Wall リファレンス（比較対象）

```
[8th Wall OSS (CDN, app key不要)]
  └─ scale: 'absolute'
      │
      ▼
[GLTFLoader]  ← .glb ファイルをパース
  ├─ preloadModel() → キャッシュ
  ├─ instantSummon() → clone() で即配置
  └─ targetSizeM / maxDim → 実寸正規化
      │
      ▼
[Raycaster + Y=0 平面]  ← hit-test
  ├─ getGroundPoint()  → タップ位置のワールド交点
  ├─ 距離チェック (MAX_PLACEMENT_DISTANCE_M)
  └─ キャリブレーション閾値 (XZ移動量)
      │
      ▼
[SummonRig]  ← 召喚アニメーション + レティクル + 接地影
  └─ マルチインスタンス管理 (placedInstances[])
```

### 2.3 差分マトリクス

| 軸 | Encyclopedia | 8th Reference | どちらが良いか |
|----|-------------|---------------|---------------|
| モデル形式 | Gaussian splat (.splat) | GLB/glTF | 用途による |
| レンダラ | SparkJS (SplatMesh) | Three.js native | 用途による |
| サイズ校正 | **per-model `sizeM` DB** | per-model `targetSizeM` | **同じ方式。どちらも正しい** |
| 配置方法 | **カメラ前方1.5m** | Raycaster hit-test | **encyclopedia が簡潔** |
| 接地 | BBox bottom → y=0 | `geo.translate(0, h/2, 0)` + y=0 | 同じ |
| ジェスチャー | **なし** | Tap/Drag/Rotate/Pinch | **encyclopedia が簡潔** |
| 複数モデル | 1体のみ | 複数インスタンス | 8th ref のみ対応 |
| キャリブレーション | **SLAM 任せ（手順なし）** | XZ travel 0.5m + 2秒 | **encyclopedia が簡潔** |
| コード行数 | **270行** | ~1000行 | encyclopedia が圧倒的 |
| 実機検証 | ✅ (体感良好) | pending | — |

---

## 3. 中核公式

encyclopedia の方式から抽出した、モデル形式に依存しない一般公式：

```typescript
/**
 * 任意の 3D モデルを実物大で AR 配置する中核公式
 *
 * 前提:
 * - 8th Wall scale: 'absolute'（SLAM が実世界メートルを提供）
 * - targetSizeM: その物体の実際のサイズ（メートル）。事前に知っている必要がある。
 *
 * この公式は .splat (SparkJS), .glb (GLTFLoader), .obj など
 * bounding box が取れる全フォーマットで動作する。
 */
function placeLifeSize(
  model: THREE.Object3D,
  camera: THREE.PerspectiveCamera,
  targetSizeM: number,       // ★ 事前校正必須。自動検出不可。
  distanceM: number = 1.5,   // カメラからの距離
  groundY: number = 0,       // 床面 Y
): void {
  // Step 1: バウンディングボックス計測
  const bbox = new THREE.Box3().setFromObject(model);
  const size = new THREE.Vector3();
  bbox.getSize(size);
  const maxDim = Math.max(size.x, size.y, size.z);
  const center = new THREE.Vector3();
  bbox.getCenter(center);

  // Step 2: 実寸に正規化
  const scale = targetSizeM / (maxDim || 1);
  model.scale.setScalar(scale);

  // Step 3: 接地（底面を y=groundY に）
  model.position.set(
    -center.x * scale,
    -bbox.min.y * scale + groundY,
    -center.z * scale,
  );

  // Step 4: カメラ前方に配置
  const camDir = new THREE.Vector3();
  camera.getWorldDirection(camDir);
  camDir.y = 0;
  camDir.normalize();

  model.position.x += camera.position.x + camDir.x * distanceM;
  model.position.z += camera.position.z + camDir.z * distanceM;
  // position.y は Step 3 で接地済み → 追加不要
}
```

**この公式の前提条件**:
- `camera.position` が実世界のカメラ位置（メートル単位）であること
  → 8th Wall `scale: 'absolute'` で保証される
- `targetSizeM` が正しいこと
  → 自動計算不可。必ず人間が指定 or DB 登録する

---

## 4. なぜ encyclopedia の方式が「調子いい」のか：分解

### 4.1 Pre-calibrated size DB（サイズ校正）

```typescript
// encyclopedia の全モデルが持つ実寸データ
const ANIMALS = [
  { name: 'ぞう',   file: 'elephant',  sizeM: 3.0  },
  { name: 'きりん', file: 'giraffe',   sizeM: 5.0  },
  { name: 'はむすたー', file: 'hamster', sizeM: 0.08 },
  // ...
];
```

**なぜ効くか**: モデルのジオメトリから実寸を「推測」しようとすると必ず破綻する。
3Dモデルはアーティストの任意単位で作られており、1 unit = 1m とは限らない。
事前に「この象は3m」と人間が指定することで、この問題を完全に回避している。

**一般化**: 全モデルに `realWorldSizeMeters` をメタデータとして付与する。これは自動化できない。

### 4.2 Camera-relative placement（カメラ相対配置）

```typescript
// encyclopedia の配置ロジック（ar.html:233-241）
const camDir = new THREE.Vector3();
camera.getWorldDirection(camDir);
camDir.y = 0;  // 水平成分のみ
camDir.normalize();

splat.position.x += camera.position.x + camDir.x * 1.5;
splat.position.z += camera.position.z + camDir.z * 1.5;
```

**なぜ効くか**:
1. hit-test 不要 → 平面検出の品質や特徴点密度に依存しない
2. ユーザーは「カメラを向けた方向の床」にモデルが出る → 直感的
3. 距離 1.5m は「腕を伸ばした先」≒ 自然な観察距離
4. カメラ方向ベースなので、ユーザーが動いても常に「目の前」に再配置されない（static 配置）

**重要な設計判断**: 配置は **static**（ワールド座標固定）。一度置いたらカメラが動いても
モデルはその場に留まる。8th Wall の SLAM がカメラトラッキングを担当するので、
開発者は何もしなくてよい。

### 4.3 ジェスチャー完全排除

encyclopedia にはタップもドラッグもピンチも回転もない。

**なぜ効くか**:
- ジェスチャー処理は pointer event の状態管理、座標変換、複数指の競合解決が必要
- それぞれがバグの温床（naiken-ar/ar-menu で多数のジェスチャー不具合を経験）
- 図鑑ユースケースでは「見る」が主目的で、操作は不要

**一般化**: ユースケースが許すなら、インタラクションを削れ。必要になったら足す。
最初から全ジェスチャーを実装するのは過剰設計。

### 4.4 キャリブレーション手順なし

8th Wall リファレンスは「左右スウェイ 0.5m × 2秒」のキャリブレーションを要求するが、
encyclopedia にはそれがない。

**なぜ効くか**:
- `scale: 'absolute'` の SLAM は初期化完了後、即座に実スケールでトラッキング可能
- キャリブレーション手順は「SLAM が収束するのを待つ」ための保険だが、
  最近の SLAM エンジンは 2-5 秒で収束するため、明示的な手順は不要なことが多い
- ユーザー体験として「カメラをゆっくり動かしてね」の一言で十分

---

## 5. 一般化パターン

### 5.1 パターン名: **Pre-Calibrated Camera-Relative Life-Size Placement**

**適用条件**:
- 8th Wall OSS (`scale: 'absolute'`) または同等の metric SLAM
- 配置する全モデルの実寸(m)が事前にわかっている
- 単一モデル表示が主（複数同時配置しない）
- ユーザーインタラクション最小限

**やってはいけないこと**:
- モデルから実寸を自動計算しようとする（できない）
- hit-test に依存した配置（不要な複雑さ）
- ジェスチャーシステムを最初から盛り込む（YAGNI）

### 5.2 実装テンプレート

```typescript
// === 最小構成: 8th Wall + Three.js で実物大表示 ===
// 依存: 8th Wall CDN (engine-binary + xrextras), Three.js

interface ModelEntry {
  url: string;        // モデルファイルのURL (.glb, .splat, etc.)
  label: string;      // 表示名
  sizeM: number;      // ★ 実寸（メートル）。事前校正必須。
}

const MODELS: ModelEntry[] = [
  { url: '/models/elephant.glb', label: 'ぞう', sizeM: 3.0 },
  { url: '/models/cat.glb',      label: 'ねこ', sizeM: 0.3 },
];

// パイプラインモジュール
const arModule = {
  name: 'lifesize-viewer',

  onStart: () => {
    const { scene, camera } = XR8.Threejs.xrScene();

    // 光源（最低限）
    scene.add(new THREE.AmbientLight(0xffffff, 0.7));
    scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 0.6));

    // モデルロード & 配置
    const entry = MODELS[currentIndex];
    loadModel(entry.url).then((model) => {
      placeLifeSize(model, camera, entry.sizeM, 1.5, 0);
      scene.add(model);
      statusEl.textContent = `${entry.label} があらわれた！`;
    });
  },

  onUpdate: () => {
    // 静的配置なので何もしない
  },

  listeners: [
    {
      event: 'camera.status',
      process: (e) => {
        if (e.status === 'failed') {
          statusEl.textContent = 'カメラがつかえません';
        }
      },
    },
  ],
};

// Bootstrap
XR8.XrController.configure({ scale: 'absolute' });
XR8.addCameraPipelineModules([
  XR8.GlTextureRenderer.pipelineModule(),
  XR8.Threejs.pipelineModule(),
  XR8.XrController.pipelineModule(),
  XRExtras.FullWindowCanvas.pipelineModule(),
  XRExtras.Loading.pipelineModule(),
  XRExtras.RuntimeError.pipelineModule(),
  arModule,
]);
XR8.run({ canvas });
```

### 5.3 他プロジェクトへの適用ガイド

| プロジェクト | 現在の方式 | encyclopedia 方式の適用 |
|-------------|-----------|----------------------|
| **ar-menu** | Raycaster hit-test + テーブル面 | 料理表示は camera-relative で十分。`sizeM` を料理DBに追加すれば即適用可 |
| **naiken-ar** | Raycaster + drag/rotate + 複数家具 | 家具配置は hit-test 必要（ユーザーが置き場所を選ぶ）。ただし単一プレビュー表示なら camera-relative に切り替え可 |
| **sam-3d-golf** | hit-test + コース全体配置 | ゴルフコースは巨大なので camera-relative 不向き。hit-test 継続 |
| **chameleon-ar** | Face Effects | 顔認識なので非該当 |

**判断基準**: 「ユーザーが置き場所を自分で選ぶ必要があるか？」
- YES → hit-test (Raycaster + Y=0 平面) を使う
- NO → camera-relative placement を使う（encyclopedia 方式）

---

## 6. 8th Wall リファレンス実装への反映提案

現在の `summonRig.ts` + `modelManager.ts` は「全部入り」の構成で、
hit-test + キャリブレーション + ジェスチャー + マルチインスタンスが必須でない
ユースケースには重すぎる。

**提案**: リファレンス実装に **2つのモード** を明示する

1. **Viewer mode** (encyclopedia 方式)
   - camera-relative placement
   - 単一モデル
   - ジェスチャーなし
   - ~100行

2. **Summon mode** (現行の summonRig)
   - hit-test placement
   - マルチインスタンス
   - フルジェスチャー
   - ~500行

これにより、プロジェクトの要件に応じて適切な複雑度を選べるようになる。

---

## 7. 制限事項

1. **カメラ相対配置は「目の前」にしか置けない** — 部屋の隅に家具を置くような用途には不向き
2. **実寸 DB のメンテナンスコスト** — モデルが増えるたびに `sizeM` を人間が指定する必要がある
3. **床面検出がない** — Y=0 が常に床面であることを前提としている。傾斜や段差には非対応
4. **8th Wall 依存** — SLAM absolute scale は 8th Wall エンジンの機能。
   WebXR 単体や AR.js では再現不可（scale が提供されない）
5. **実機検証が encyclopedia 単体では未了** — CLAUDE.md に「AR ビューワー実機検証 pending」とある。
   「調子がいい」は主観評価であり、定量データ（寸法誤差 mm 単位）は未取得

---

## 8. 参考

- 調査対象: `encyclopedia/public/splat-viewer/ar.html` (270行)
- 比較対象: `8th/src/main.ts` + `src/summonRig.ts` + `src/modelManager.ts` + `src/config.ts`
- 8th Wall 完全リファレンス: `8th/docs/8th-wall-oss-reference.md`
- SparkJS: `@sparkjsdev/spark@0.1.10` (SplatMesh + SparkRenderer)
- 3D viewer (非AR): `encyclopedia/public/splat-viewer/index.html`
