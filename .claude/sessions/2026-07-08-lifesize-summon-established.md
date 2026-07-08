---
date: 2026-07-08
slug: lifesize-summon-established
tags: [8th-wall, webar, lifesize, summon, architecture]
---

# 8th Wall 実物大インスタント召喚 確立

## やったこと
- 7エージェント並列探索（ar-menu, naiken-ar, sam-3d-golf, Desktop参照, Web検索, Codex CLI）で8th Wallの実寸召喚パターンを網羅的に収集
- Desktopの `8th-wall-oss-reference.md`（752行, deep-research 101 agents）を `docs/` に移設し、知識の中心点を一本化
- コア理論を3層に整理: 空間認識層（SLAM absolute scale） / 時間分離層（onBeforeRun preload → clone instant） / 知覚補強層（shadow + reticle + lighting）
- リファレンス実装: `src/config.ts`, `xr8.ts`, `modelManager.ts`, `summonRig.ts`, `main.ts`
- 理論レポート `report.pdf`（9ページ）を生成
- `CLAUDE.md` を他リポジトリから参照可能な完全リファレンスとして構築

## 変更ファイル
- `CLAUDE.md` (新規) — 完全技術リファレンス
- `docs/8th-wall-oss-reference.md` (新規) — Desktop から移設
- `report.md`, `report.pdf` (新規) — 理論レポート
- `index.html` (新規) — AR エントリポイント
- `src/config.ts` (新規) — 全定数
- `src/xr8.ts` (新規) — 8th Wall CDN ローダー
- `src/modelManager.ts` (新規) — プリロード + instantSummon
- `src/summonRig.ts` (新規) — パイプライン + シーン
- `src/main.ts` (新規) — エントリポイント
- `package.json`, `vite.config.ts`, `tsconfig.json` (新規)
- `~/Desktop/8th-wall-oss-reference.md` (削除) — リポジトリに移設済み

## 詰まった / 学び
- なし（探索が先行し、実装は既存3プロジェクトの検証済みパターンの合成で詰まりなく進行）

## 次にやること
- 実機（Pixel 8 Pro 等）でキャリブレーション→召喚のフルフロー検証
- テスト用 GLB モデルを models/ に追加
- 他リポジトリ（ar-menu, naiken-ar 等）からの参照確認

## 関連リンク
- Public repo: https://github.com/TaichiAkimoto/8th-wall-lifesize
