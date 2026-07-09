## 現在のステータス

**最終更新**: 2026-07-09 (Session 2) | **repo**: [8th-wall-lifesize](https://github.com/TaichiAkimoto/8th-wall-lifesize)

**構造**: 8th Wall OSS (MIT) の SLAM absolute scale + onBeforeRun プリロード + clone() instant summon の3層アーキテクチャ
**検証**: ar-menu / naiken-ar / sam-3d-golf の3プロジェクトで実機検証済みパターンの合成（本リポジトリ自体の実機検証は pending）
**配信**: GitHub Pages or Firebase Hosting (静的SPA)。HTTPS 必須、app key 不要。

### 直近 2 セッション

- **Session 2 (2026-07-09)**: ar-menu の 3D splat 実寸大化 調査。modelScaleM 固定問題の特定 + 修正計画。詳細: [.claude/sessions/2026-07-09-splat-lifesize-investigation.md](.claude/sessions/2026-07-09-splat-lifesize-investigation.md)
- **Session 1 (2026-07-08)**: 7エージェント並列探索 + リファレンス実装 + 理論レポート。詳細: [.claude/sessions/2026-07-08-lifesize-summon-established.md](.claude/sessions/2026-07-08-lifesize-summon-established.md)

**全セッション索引**: [.claude/sessions/README.md](.claude/sessions/README.md)
**8th Wall 完全リファレンス**: [docs/8th-wall-oss-reference.md](docs/8th-wall-oss-reference.md) (752行)
**運用 state**: [.claude/sessions/operating-state.md](.claude/sessions/operating-state.md)

### 次にやること

**Session 2 発 carryover (ar-menu splat 実寸大化)**:
- 🔴 ar-menu 側で P0 修正実施（splat サイズ欄表示 + スキャンフロー対応）
- 🔴 実機（Pixel 8 Pro）で修正後の splat 実寸検証

**生存中の運用残**:
- 🔴 本リポジトリの実機検証（キャリブレーション→召喚フルフロー）
- 🔴 テスト用 GLB モデルを models/ に追加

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
