# 懸脊速降

第一人稱單車速降網頁遊戲：2 公里、七個路段、六個跳台。

- 線上玩：https://su-chiachang.github.io/nanoride/
- 執行：`python3 -m http.server 8000`，開 http://localhost:8000 （three.js 由 jsdelivr 載入，需要網路）
- 測試：`node test.mjs`
- 檔案：`sim.js` 賽道形狀與物理、`world.js` 場景、`index.html` 流程／輸入／駕駛艙／聲音。三者共用 `sim.js` 的 `height()`

## 貼圖

`tex/` 由 [MapSynth](https://github.com/xirtus/Mapsynth)（MPL-2.0）產生，不含照片。草皮與泥地用它的 `earth` 土壤模組，岩壁是 `rock_wall_10`，樹皮是 `bark_brown_02`。
重做草皮與泥地：把 `tools/nanoride_tiles.rs` 複製到 MapSynth 的 `examples/`，執行 `cargo run --release --example nanoride_tiles OUT_DIR`，再轉成 JPEG。
`*_nh.jpg` 的紅、綠是法線，藍是高度。

## 靈感

- https://x.com/EianLu/status/2136077582173102343
- https://x.com/NotInYourFeed/status/2136917896798613936 （Foldline，@oguzsai）

沒有使用兩支影片的素材或程式碼。
