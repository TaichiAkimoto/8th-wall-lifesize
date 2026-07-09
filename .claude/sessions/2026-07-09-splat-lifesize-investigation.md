---
date: 2026-07-09
slug: splat-lifesize-investigation
tags: [ar-menu, 3dgs, splat, lifesize, investigation]
---

# ar-menu 3D splat 実寸大表示の調査

## やったこと

- ar-menu の 3DGS splat 表示が実寸大にならない原因をコードリーディングで特定
- 2エージェント並列探索（ar-menu 実装 + gsplat ライブラリのスケール処理）
- 根本原因: `modelScaleM` が splat 料理で常に 0.18m 固定（3経路）
- 修正計画を P0/P1/P2 に分類して策定
- メモリに徹底的に記録（`ar-menu-splat-lifesize-root-cause.md` / `fix-plan.md`）

## 変更ファイル

- `.claude/projects/-Users-taichi-new-8th/memory/MEMORY.md` (新規)
- `.claude/projects/-Users-taichi-new-8th/memory/ar-menu-splat-lifesize-root-cause.md` (新規)
- `.claude/projects/-Users-taichi-new-8th/memory/ar-menu-splat-lifesize-fix-plan.md` (新規)
- `CLAUDE.md` (圧縮: 20KB→2.4KB。詳細リファレンスを docs/ にポインタ化)

## 詰まった / 学び

- 3DGS (.spz) は写真からの再構成で座標系が完全に任意。GLB と違い実寸情報を持たない
- ar-menu では splat 種別時だけ管理UIが意図的にスケール欄を非表示にしていた（設計判断の背景は未確認）
- SparkJS (`@sparkjsdev/spark`) の `getBoundingBox()` は centers_only パラメータで重心/opacity-weighted を切り替え可能

## 次にやること

- ar-menu 側で P0 修正実施（`dishEditor.ts` のスケール欄表示 + スキャンフロー対応）
- 修正後の実機検証（Pixel 8 Pro）

## 関連リンク

- 修正計画詳細: `~/.claude/projects/-Users-taichi-new-8th/memory/ar-menu-splat-lifesize-fix-plan.md`
- 根本原因詳細: `~/.claude/projects/-Users-taichi-new-8th/memory/ar-menu-splat-lifesize-root-cause.md`
