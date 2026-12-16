# CoreShift Project Memory

## Tech Stack
- HTML / CSS（静的サイト。GitHub Pages の Jekyll で組み立てる）
- 3D素材: tools/blender/models/*.glb（3dprinter.glb・nameplate.glb）と tools/blender/bake_and_export.py（Blender 用）。今のページでは使っていないが、連番画像の3Dアニメーションなどに使う予定があるので残す

## File Structure
- _layouts/default.html: <head>・全体の枠。_includes/header.html・footer.html: ヘッダーとフッター
- ヘッダーは2段（上の帯＝読む方別の4つ、下＝ジャンル: 3Dプリンター・AI・プログラミング・プログラム・CoreShiftについて＋「開催のご相談」ボタン）。ジャンルの強調はページ先頭の genre（3dprinter / ai / programming / programs）。フッターは見出しつき4列（活動内容・CoreShiftについて・ご案内・お問い合わせ）
- ページごとの目印の色: ページ先頭の page_theme（t-3d 空色・t-ai オレンジ・t-prog 緑・t-programs 深い青・t-orgs 藍・t-children 金・t-support コーラル・t-contact）。ヘッダーの下の線・今いるメニュー・冒頭の背景・パンくずの札がその色になる。新しいページには必ず付ける
- 配色: イメージカラーはロゴの空色 #29abe2（--sky）。白地の文字・ボタンには深い空色 --accent（#0a74b0）、文字は紺 --navy。空色そのものは帯・面・紺文字のバッジにだけ使う（白地では薄すぎる） テクノロジーを強調する部分だけ旧サイトの黒×青（クラス is-tech。技術ページのヒーローと3Dプリンターのしくみ）
- site.css: 共通スタイル。ページ専用のスタイルは各ページの page.css（ページ先頭の extra_css で読み込む）
- index.html（トップ）、for-organizations/（施設・学校向け）、coreshift-for-children/（保護者向け）、coreshift-for-children/support/（企業・個人向け）、contact/（お問い合わせ）
- 技術ごとのページ: 3dprinter/、ai/、programming/（micro:bit・準備中）。技術そのものの紹介だけを書き、体験の流れ・対象・時間はプログラムのページに書く。メニューからはつながず、トップの「使う技術」からリンク
- A ネームプレート作りは2つの形を並べる（代表の判断 2026-12-16）: 公民館などは2人ずつ1回約25〜30分をくり返し、準備と片付けを入れて全体2時間目安・約8人／日。学校の授業は全員一緒に約60分
- プログラムごとのページ: programs/nameplate/（A ネームプレート作り）、programs/custom/（B ご相談受付）、programs/ideathon/（C アイデアソン×バイブコーディング）。共通のスタイルは programs/programs.css。中身は案内PDFの各プログラムのページに合わせ、費用の数字は書かない。施設・学校向けのカードと技術ページからリンク
- 活動レポート一覧: reports/（カードの一覧）。レポートを足すときは、reports/index.html とトップ index.html の「これまでの活動」（rcards）の両方の先頭にカードを足す。トップは3つまで表示し、4つ以上で「もっと見る」（→ reports/）が出る。保護者向け・企業個人向け・フッターの「活動レポート」は一覧へ、特定の体験会を指す文中のリンクは各レポートへ
- 旧ページは転送だけを残す（2026-11-25 代表の判断）: about/ → /#about（団体概要）、coreshift-for-children/activities/ → 保護者向け、karakuri/ → /programs/nameplate/#option（からくりおもちゃ）。「CoreShift for children/」も転送用。活動レポート coreshift-for-children/event01_takamiya/ は残す
- files/coreshift-guide.pdf: 一般向けの案内資料（ドライブ 01_団体運営/02_資料/02_PDF集/01_一般向け_YYYY-MM-DD（末尾は最終更新日）の「YYYY-MM-DD_CoreShiftのご案内.pdf」の最新版）。直したら差し替える
- 料金表: サイトに載せない（PDFも置かない・リンクしない・書かない。代表の判断 2026-11-25）。費用は案内PDF（2026-12-15版）に合わせる: 講師料は原則なし（0円〜、ご厚意は活動資金に）、材料費・交通費などの実費をご負担いただく、内容によって教材開発費などの別途費用。施設向けの材料費は子ども1人250〜300円（代表の判断 2026-12-15）。施設向けページには交通費（約1,000〜2,000円・講師1〜2名分の実費。代表の判断 2026-12-16）と、2台使うときだけの借用費3,500円も書く（代表の判断 2026-12-16「どこにアクセスしても同じ情報があるのがいい」）。案内PDFは2026-12-16版（中止のときの基本料の一文はなし）
- 「CoreShift for children/」は転送用。coreshift-for-children/nameplate-demo/ は体験会で使う独立した Web アプリ（なまえプレート。2026-11 に作り直した。Jekyll のレイアウトは使わない。URL は変えない。設定は js/config.js）
- yumemachi/: KAKEHASHI「夢のまち」の建物を回して見る試作ページ（three.js・GLBは yumemachi/models/）。**HPからはリンクしない**。専用QRかURL直打ちでだけ見る。メニュー・ほかのページ・sitemap.xml に載せない。noindex 付き。Jekyll のレイアウトは使わない
- 作業の進め方・文言の方針は docs/ROADMAP.md、作業は GitHub Issue で管理

## Responsive Breakpoints
- サイズ3 (PC): 1301px以上（デフォルト）
- サイズ2 (タブレット): max-width: 1300px
- サイズ1 (スマホ): max-width: 768px

## Notes
- Prefer CSS-based solutions over JS where possible
- 各ページは先頭の設定（--- で囲む部分）＋ <main> の本文だけ。本文に {{ や {% を書かない
- 見出しとボタンは言葉の切れ目に <wbr> を入れる（docs/ROADMAP.md の進め方のきまり）
