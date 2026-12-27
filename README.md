# Tools

個人小工具，每個工具一個資料夾。

**[工具目錄](https://wonder530.github.io/Tools/)**

- [掃描 QR Code](https://wonder530.github.io/Tools/qr/)：用相機或照片掃描，一鍵複製內容
- [圖片浮水印](https://wonder530.github.io/Tools/watermark/)：幫圖片加上文字浮水印，支援 HEIC／HEIF 轉 JPG
- [訂閱整理](https://wonder530.github.io/Tools/yt-sub/)：分類、篩選並批次退訂 YouTube 頻道
- [碰碰車對戰](https://wonder530.github.io/Tools/car-battle/)：用相機追蹤兩台會動的玩具車，撞到對方就扣血或得分的限時比賽

設定與紀錄只存在使用者的瀏覽器。

新增工具：建立資料夾放 `index.html`，在根目錄 `index.html` 加一個連結，並把資料夾加進 `sw.js` 的 `FILES`。

版本號：寫在每個工具 `index.html` 的 `<meta name="version" content="N">`，每次改版加 1，工具頁和目錄會自動顯示「第 N 版」。

QR 辨識使用 [jsQR](https://github.com/cozmo/jsQR)（Apache-2.0，授權見 `qr/jsQR-LICENSE.txt`）。

HEIC／HEIF 解碼使用 [libheif-js](https://github.com/catdad-experiments/libheif-js) 1.23.7（LGPL-3.0，未修改，授權見 `heic/libheif-LICENSE.txt`）。
