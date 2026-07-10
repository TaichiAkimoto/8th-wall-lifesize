## 現在のステータス

**最終更新**: 2026-07-10 (Session 3) | **repo**: [8th-wall-lifesize](https://github.com/TaichiAkimoto/8th-wall-lifesize)

**構造**: 8th Wall OSS (MIT) の SLAM absolute scale + onBeforeRun プリロード + clone() instant summon の3層アーキテクチャ
**検証**: ar-menu / naiken-ar / sam-3d-golf / encyclopedia の4プロジェクトからパターン抽出
**配信**: GitHub Pages or Firebase Hosting (静的SPA)。HTTPS 必須、app key 不要。

### 直近 2 セッション

- **Session 3 (2026-07-10)**: encyclopedia AR 方式の抽出と一般化。Pre-calibrated size DB + BBox×SLAM scale + Camera-relative placement の3要素を特定、中核公式 `placeLifeSize()` として定式化。詳細: [.claude/sessions/2026-07-10-encyclopedia-ar-pattern-extraction.md](.claude/sessions/2026-07-10-encyclopedia-ar-pattern-extraction.md)
- **Session 2 (2026-07-09)**: ar-menu の 3D splat 実寸大化 調査。modelScaleM 固定問題の特定 + 修正計画。詳細: [.claude/sessions/2026-07-09-splat-lifesize-investigation.md](.claude/sessions/2026-07-09-splat-lifesize-investigation.md)

**全セッション索引**: [.claude/sessions/README.md](.claude/sessions/README.md)
**8th Wall 完全リファレンス**: [docs/8th-wall-oss-reference.md](docs/8th-wall-oss-reference.md) (752行)
**encyclopedia AR 抽出レポート**: [docs/encyclopedia-ar-pattern-extraction.md](docs/encyclopedia-ar-pattern-extraction.md)
**運用 state**: [.claude/sessions/operating-state.md](.claude/sessions/operating-state.md)

### 次にやること

**Session 3 発 carryover**:
- 🔴 8th Wall リファレンスに Viewer mode (camera-relative placement) を追加実装
- 🔴 encyclopedia AR の実機検証（Pixel 8 Pro で寸法誤差定量測定）

**生存中の運用残**:
- 🔴 本リポジトリの実機検証（キャリブレーション→召喚フルフロー）
- 🔴 テスト用 GLB モデルを models/ に追加
- 📝 ar-menu: P0 修正（splat サイズ欄表示 + スキャンフロー対応）

**Backlog**: [.claude/sessions/README.md](.claude/sessions/README.md) の `# Backlog` 参照

---

## プロジェクト概要

8th Wall WebAR で実物大の3Dオブジェクトをインスタント召喚するリファレンス実装。
詳細は [docs/8th-wall-oss-reference.md](docs/8th-wall-oss-reference.md) 参照。

### 起動方法

```bash
cd /Users/taichi/new/8th
npm install && npm run dev
# → https://<local-ip>:8791 をスマホで開く
```

### 参照リポジトリ

| 情報源 | パス |
|--------|------|
| ar-menu | `~/new/ar-menu/src/ar/` |
| naiken-ar | `~/new/naiken-ar/src/` |
| sam-3d-golf | `~/new/sam-3d-golf/web/ar/` |
