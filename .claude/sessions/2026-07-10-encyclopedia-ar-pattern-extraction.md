---
date: 2026-07-10
slug: encyclopedia-ar-pattern-extraction
tags: [ar, 8thwall, sparkjs, encyclopedia, pattern-extraction, research]
---

# encyclopedia AR 方式の抽出と一般化

## やったこと
- encyclopedia (`public/splat-viewer/ar.html`, 270行) の AR 実装を解析
- 距離感・サイズ感が良好な理由を「Pre-calibrated size DB + BBox×SLAM scale + Camera-relative placement」の3要素に特定
- 8th Wall リファレンス実装 (`summonRig.ts` + `modelManager.ts` + `main.ts`, ~1000行) との差分マトリクス作成
- モデル形式不問の中核公式 `placeLifeSize()` を抽出
- ar-menu / naiken-ar / sam-3d-golf への適用ガイド作成
- SparkJS 固有の gotchas 調査（blob URL 非対応、TripoSplat 180° X回転、uniform scale 制約、8th Wall orientation change bug）

## 変更ファイル
- `docs/encyclopedia-ar-pattern-extraction.md` (新規) — 抽出パターンの完全レポート
- `~/Desktop/encyclopedia-ar-pattern-extraction.md` (コピー)

## 詰まった / 学び
- なし（調査のみ、コード変更なし）

## 次にやること
- レポート §6 の提案: 8th Wall リファレンスに Viewer mode (camera-relative) を追加実装
- encyclopedia AR の実機検証（Pixel 8 Pro で寸法誤差定量測定）

## 関連リンク
- レポート: [docs/encyclopedia-ar-pattern-extraction.md](../docs/encyclopedia-ar-pattern-extraction.md)
- 調査対象: `~/new/encyclopedia/public/splat-viewer/ar.html`
