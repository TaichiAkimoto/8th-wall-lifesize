# 8th Wall 実物大インスタント召喚 理論レポート

> **作成日**: 2026-07-08
> **手法**: 7エージェント並列探索（ar-menu, naiken-ar, sam-3d-golf, Desktop リファレンス, Web検索, Codex CLI）+ 実装合成
> **対象**: 8th Wall OSS (MIT, 2026-02-28公開)

---

## 1. 理論的基盤: SLAM が実世界スケールを可能にする理由

### 1.1 中核原理

8th Wall の World Tracking は、単眼 SLAM（Simultaneous Localization And Mapping）によってスマートフォンの6DoFポーズ（位置・回転）をフレーム毎に推定する。このポーズ推定が「実世界メートル単位」であることが、本技術全体の理論的土台である。

**Y=0 が物理床面と一致する仕組み:**

SLAM エンジン（`@8thwall/engine-binary`）は初期化時に、カメラ視野内で最大の水平面を検出し、その面をワールド座標系の Y=0（床面）として設定する。カメラの Y 座標（`position.y`）は、この床面からの物理的な高さ（≈目の高さ、約1.5-1.7m）をメートル単位で表す。

### 1.2 カメラポーズのデータフロー

```
[カメラハードウェア]
        │
        ▼
SLAM エンジン (@8thwall/engine-binary)
  各フレーム出力:
    processCpuResult.reality = {
      rotation:    { w, x, y, z },   // クォータニオン
      position:    { x, y, z },      // ワールド座標 (m)
      intrinsics:  number[16],       // 4x4 射影行列（列優先）
    }
        │
        ▼
XR8.Threejs パイプラインモジュール
  → xrScene.camera.position.copy(reality.position)
  → xrScene.camera.quaternion.copy(reality.rotation)
  → xrScene.camera.projectionMatrix.fromArray(reality.intrinsics)
        │
        ▼
[Three.js シーン: 仮想オブジェクトが正しい位置に重畳描画]
```

**重要な帰結**: 開発者は仮想3Dオブジェクトを Three.js シーンに配置するだけで、SLAM がカメラの位置・向き・射影行列を物理カメラと同期させるため、オブジェクトは自動的に正しいワールド位置に描画される。**Three.js の 1 unit = 実世界の 1 メートル**となる。

### 1.3 スケールモードの理論

`XR8.XrController.configure()` には2つのスケールモードがある:

| モード | スケール決定機構 | 精度 |
|--------|------------------|------|
| `'responsive'` (default) | 端末-面間の相対距離から推定。単位は任意 | 実寸保証なし |
| **`'absolute'`** | **パララックス（視差）から実メートルを推定** | **1 unit = 1m** |

`absolute` モードでは、ユーザーが端末を左右に動かすことで生じる視差（parallax）から、SLAM が特徴点の実スケールを三角測量的に較正する。これが「キャリブレーション」の理論的根拠である。

---

## 2. 「ロード」と「召喚」の分離

### 2.1 問題

従来の WebAR では「モデルを選ぶ → ダウンロード → パース → 表示」が逐次的であり、ユーザーはタップしてから数秒間待たされる。この「待ち」が没入感を破壊する。

### 2.2 解決: 時間軸の分離

```
従来（逐次）:
  [タップ] → [DL] → [Parse] → [表示]
  ↑ ユーザーが待つ区間

本手法（分離）:
  事前:    [DL] → [Parse] → [GPU compile] → [Cache]
  タップ時: [clone()] → [表示]
           ↑ 0ms。ネットワーク不要。パース不要。
```

### 2.3 3層プリロードの理論

**Layer 1 — ネットワーク層 (HTTP Cache Warm)**
`fetch(url)` で GLB バイナリを事前ダウンロードし、ブラウザの HTTP キャッシュに載せる。実際のロード時にネットワーク往復が不要になる。

**Layer 2 — パース + GPU 層 (onBeforeRun)**
`GLTFLoader.parseAsync()` でバイナリを Three.js シーングラフに展開し、さらに `renderer.compile()` で GPU シェーダーを事前コンパイルする。これにより、初回表示時のシェーダーコンパイル遅延（数十〜数百ms）も消える。

**Layer 3 — 召喚層 (clone)**
`cachedModel.clone(true)` は Three.js の deep clone であり、geometry attributes（頂点バッファ）と material（シェーダー + テクスチャ参照）を複製する。頂点データは GPU メモリ上で共有され、新規アップロードは発生しない。material のテクスチャは参照共有（clone 時に複製されない）のため、メモリ効率も良い。

### 2.4 onBeforeRun の役割

8th Wall のパイプラインモジュールにおいて、`onBeforeRun` は **Promise を返すと後続の全モジュールの onStart をブロックする** 唯一のゲートである。この性質を活かし、全モデルのプリロードが完了するまで AR カメラを起動しない（= ユーザーには「カメラ準備中」のローディング画面だけが見える）。

---

## 3. キャリブレーション機構

### 3.1 視差推定の理論

単眼 SLAM が `scale: 'absolute'` で実メートルを推定できるのは、**カメラの並進運動から生じる視差**によって特徴点の3次元位置を三角測量するからである。カメラが静止している状態ではスケールの曖昧性（scale ambiguity）が残るが、既知量の並進があれば実スケールが確定する。

### 3.2 キャリブレーション閾値の根拠

ar-menu の `CalibrationTracker` で実証された閾値:

| パラメータ | 値 | 理論的根拠 |
|------------|-----|-----------|
| XZ 累積移動量 | ≥ 0.5m | 20-30cm のスウェイ × 2-3往復。一般的な腕の可動域で無理なく達成できる |
| 最小経過時間 | ≥ 2.0秒 | 瞬間的な位置ジャンプ（SLAM の再初期化による不連続）を除外する |
| 進行度 = min(travelRatio, timeRatio) | 両方が 100% に達した時点で完了 | 一方だけでは不十分。移動量だけではノイズ、時間だけでは静止の可能性 |

### 3.3 実装式

```typescript
// フレーム毎に累積
dx = camera.position.x - prevX;
dz = camera.position.z - prevZ;
totalTravel += sqrt(dx*dx + dz*dz);

travelRatio = min(1.0, totalTravel / 0.5);   // 0.5m
timeRatio   = min(1.0, elapsed / 2.0);        // 2.0s
progress    = min(travelRatio, timeRatio);    // 両方満たせば完了
```

---

## 4. 自動スケール公式

### 4.1 問題

異なる3Dモデルは異なる単位系・異なるサイズでオーサリングされている。ある GLB の 1 unit が 1m とは限らない（cm、inch、arbitrary unit の可能性）。実物大召喚のためには、モデルをターゲット実寸に正規化する必要がある。

### 4.2 公式

```typescript
// Step 1: バウンディングボックスから最大辺を求める
const box = new THREE.Box3().setFromObject(model);
const size = box.getSize(new THREE.Vector3());
const maxDim = Math.max(size.x, size.y, size.z);

// Step 2: ターゲット実寸に合わせるスケール係数
const scale = targetSizeM / maxDim;
model.scale.setScalar(scale);

// Step 3: 底面を Y=0 に接地
const center = box.getCenter(new THREE.Vector3());
model.position.set(
  -center.x * scale,
  -box.min.y * scale,    // 底面が Y=0 に来る
  -center.z * scale,
);
```

### 4.3 数理的根拠

- `maxDim` はモデルの最大辺長（authoring unit）。これが未知の単位であっても、`targetSizeM / maxDim` によって「実メートルでの最大辺 = targetSizeM」になるよう線形正規化される。
- 均一スケール（`setScalar`）を用いるのは、非均一スケール（x/y/z 別）が法線の歪みとライティング破綻を引き起こすため。
- `-box.min.y` で接地するのは、モデルの最下点（床に最も近い点）が Y=0 に来るようにするため。これがないとモデルの幾何中心が Y=0 に来てしまい、半分が床に埋まる。

---

## 5. 距離感・接地感の設計

### 5.1 コンタクトシャドウ（接触影）

AR における「接地感」（オブジェクトが床の上にあるという知覚）の最大の手がかりは影である。

**設計**:
- 放射グラデーションのソフトシャドウ（128px Canvas texture）
- オブジェクトの真下、床面 +0.002m に配置
- サイズはオブジェクトのバウンディングボックス最大辺 × 1.1
- `depthWrite: false` で Z-fighting 防止
- `renderOrder: -1` でオブジェクトより先に描画

### 5.2 レティクル（配置カーソル）の距離比例スケール

遠くの床を見ている時、固定サイズのレティクルは画面上で点になって見えなくなる。距離比例スケーリングでこの問題を解決する:

```typescript
const dist = camera.position.distanceTo(reticleWorldPos);
const sizeM = clamp(dist * 0.05, MIN=0.05, MAX=1.5);
reticle.scale.setScalar(sizeM / BASE_SIZE);
```

近距離では小さく、遠距離では大きく表示される（画面上の見かけサイズを一定に保つ）。

### 5.3 照明設計

| 光源 | 色温度 | 強度 | 役割 |
|------|--------|------|------|
| AmbientLight | 純白 | 0.7 | 環境光。影にならない均一光 |
| HemisphereLight | 白/灰 | 0.6 | 天空光+地面反射。自然な立体感 |
| DirectionalLight | 純白 | 0.8 | 指向性光。影の方向を決定 |

3つの光源が協調して、実世界の自然光に近い陰影を仮想オブジェクトに与える。

---

## 6. パイプラインアーキテクチャ

```
                          ┌──────────────────────────────┐
                          │     ユーザーがURLを開く        │
                          └──────────────┬───────────────┘
                                         │
                    ┌────────────────────┼────────────────────┐
                    │                    │                    │
                    ▼                    ▼                    │
           ┌──────────────┐    ┌──────────────────┐          │
           │ load8thWall()│    │ preloadModel()×N │          │
           │ (CDN→SLAM)   │    │ (fetch→parse→    │          │
           │              │    │  GPU compile→    │          │
           │              │    │  memory cache)   │          │
           └──────┬───────┘    └────────┬─────────┘          │
                  │                     │                     │
                  └──────────┬──────────┘                     │
                             │                                │
                             ▼                                │
              ┌──────────────────────────┐                    │
              │    XR8.run({ canvas })    │                    │
              │    scale: 'absolute'      │                    │
              └─────────────┬────────────┘                    │
                             │                                │
              ┌──────────────▼──────────────────────────────┐ │
              │         onBeforeRun (Promise)                │ │
              │  → 全モデルプリロード完了を待つ               │ │
              │  → 後続パイプラインをブロック                │ │
              └──────────────┬──────────────────────────────┘ │
                             │                                │
              ┌──────────────▼──────────────────────────────┐ │
              │         onStart                              │ │
              │  → XR8.Threejs.xrScene() 取得               │ │
              │  → 床面(Y=0) + 光源 + レティクル 初期化     │ │
              │  → キャリブレーション開始                    │ │
              │  → タップイベント登録                        │ │
              └──────────────┬──────────────────────────────┘ │
                             │                                │
              ┌──────────────▼──────────────────────────────┐ │
              │         onUpdate (毎フレーム)                │ │
              │  → 画面中央 → Y=0 レイキャスト               │ │
              │  → レティクル位置更新 (EMA平滑化)            │ │
              │  → キャリブレーション進捗計算                │ │
              │  → 接地影更新（配置済みオブジェクト）        │ │
              └──────────────┬──────────────────────────────┘ │
                             │                                │
              ┌──────────────▼──────────────────────────────┐ │
              │    [ユーザーが床をタップ]                    │ │
              │  → スクリーン座標 → NDC → ワールド交点      │ │
              │  → Raycaster.ray.intersectPlane(Y=0)        │ │
              └──────────────┬──────────────────────────────┘ │
                             │                                │
              ┌──────────────▼──────────────────────────────┐ │
              │    instantSummon(url, worldPos)              │ │
              │  → modelCache.get(url).clone(true)          │ │
              │  → scene.add(clone)                         │ │
              │  → animateSummon(): 地下→350ms→200ms上昇    │ │
              └─────────────────────────────────────────────┘ │
```

### 6.1 パイプラインモジュール登録順序

```
1. XR8.GlTextureRenderer    ← カメラ映像を canvas に描画
2. XR8.Threejs              ← Three.js scene/camera/renderer 管理
3. XR8.XrController         ← SLAM 6DoF ポーズ
4. XRExtras.FullWindowCanvas ← canvas リサイズ
5. XRExtras.Loading         ← ローディングUI
6. XRExtras.RuntimeError    ← エラー表示
7. lifesize-summoner        ← ★ アプリ固有モジュール（本実装）
```

---

## 7. サイズ別戦略

### 7.1 分類と戦略

| カテゴリ | 実寸範囲 | 戦略 | 特殊処理 |
|----------|----------|------|----------|
| **極小** | < 0.1m | 近距離配置。レティクル最小サイズでも十分視認可能 | コンタクトシャドウは極小でも有効 |
| **小** | 0.1-0.5m | 標準配置。実寸表示 | 特になし |
| **中** | 0.5-3m | 標準配置。十分な距離で scale=1.0 | ライフサイズ体験の中心 |
| **大** | 3-15m | カメラ far clipping plane 拡張。ユーザー後退が必要 | 画面に収まりきらない可能性あり |
| **超大** | 15-50m | 実寸または0.5-0.8倍。ユーザーは大きく後退する必要 | 屋外では SLAM トラッキング限界に注意 |
| **建築** | 50m+ | スケールダウン推奨（1/10〜1/50）。LOD 検討 | fog で遠近感補強。プロキシモデル推奨 |

### 7.2 距離適応スケール（sam-3d-golf パターン）

```typescript
function fitScaleAt(distanceM, contentHeightM, fovY):
  FIT_FRACTION = 0.65             // 画面高の65%を占める
  visibleHeight = 2 * distanceM * tan(fovY / 2)
  scale = (FIT_FRACTION * visibleHeight) / contentHeightM
  return clamp(scale, 0.2, 1.0)  // ライフサイズを上限に
```

**ポイント**: 近距離ではオブジェクトが画面に収まるよう自動縮小（最小20%）。十分な距離（通常2-3m）で scale=1.0 に到達し、ライフサイズ表示になる。スケール計算は配置時に1回のみで、その後のユーザー移動では再計算しない（= 近づいても大きくならない。実世界と同じ振る舞い）。

---

## 8. 既知の制限と対策

| # | 制限 | 原因 | 影響 | 対策 |
|---|------|------|------|------|
| 1 | SLAM 床面が静的 | 初期化時に1回のみ検出。セッション中に再検出されない | カメラを大きく上に向けるとトラッキング破綻 | 床面を視野に入れ続けるUI誘導 |
| 2 | デバイス回転でスケール消失 | 8th Wall 既知のバグ（スタッフ確認済み） | 縦横切替でオブジェクトが巨大化/矮小化 | 回転検出→リロードボタン表示 |
| 3 | 縦長オブジェクトのジッター | SLAM 角度推定のフレーム間振動（~0.5°） | 高さ2m以上のオブジェクトで先端が震える | 小さいオブジェクト推奨。またはresponsive scale にフォールバック |
| 4 | 大空間トラッキング限界 | 15m×5m を超えると特徴点が不足 | 屋外の建築スケール召喚が困難 | 縮小モデルで代替。AR は近距離に限定 |
| 5 | iOS Safari VRAM 上限 | ~200-400MB（機種依存） | 高ポリゴンモデルでクラッシュ | <10,000 polygons, texture ≤1024px |
| 6 | DRACO デコードがメインスレッドをブロック | WASM でも重い処理 | デコード中にUIがフリーズ | `onBeforeRun` で事前デコード。Web Worker 検討 |
| 7 | `visible:false` mesh は raycaster で拾えない | Three.js の仕様 | `intersectObjects(groundMesh)` が空を返す | `ray.intersectPlane(mathPlane)` を直接使う |
| 8 | キャリブレーション未完了で配置許容するとサイズが不正 | scale ambiguity が未解決 | 2m指定が50cmに見える等 | キャリブレーション完了まで配置UIをロック |

---

## 9. 主要ファイルと責務

```
8th/
├── index.html              # エントリポイント + キャリブレーション/モデル選択 UI
├── package.json            # three@0.171.0 (8th Wall 互換バージョン)
├── vite.config.ts          # HTTPS dev server (:8791)
├── CLAUDE.md               # 完全技術リファレンス
├── report.md               # このレポート
└── src/
    ├── config.ts           # 全定数（閾値、光源、サイズ）
    ├── xr8.ts              # 8th Wall CDN ローダー + 型定義 + bootXR8()
    ├── modelManager.ts     # preloadModel() / instantSummon() / キャッシュ管理
    ├── summonRig.ts        # パイプラインモジュール + シーン + レティクル + 影
    └── main.ts             # エントリポイント + DOM + キャリブレーション + 召喚API
```

---

## 10. 結論

8th Wall WebAR で実物大インスタント召喚を実現する理論的基盤は、以下の3層から成る:

1. **空間認識層**: SLAM による実メートル単位の6DoFトラッキング（`scale: 'absolute'` + 視差キャリブレーション）
2. **時間分離層**: 「ロード」（onBeforeRun でのプリパース）と「召喚」（clone による0ms表示）の時間軸分離
3. **知覚補強層**: コンタクトシャドウ、距離比例レティクル、3光源照明による接地感と距離感の提供

この3層が協調することで、ユーザーは「タップした瞬間に、選んだオブジェクトが実物大で床の上に現れる」体験を得る。ローディング時間はゼロであり、オブジェクトのサイズは実世界と一致し、影と照明が現実感を支える。
