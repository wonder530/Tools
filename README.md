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

## 授權與免責

- 第三方元件、授權全文與 HEVC 專利說明：[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。
- 這是個人自用的非商業專案，依「現狀」提供，不作任何明示或默示的保證。在法律允許的範圍內，作者不對使用結果、資料遺失或任何損害負責。
- 除第三方元件外，本專案沒有授予他人重製、修改或散布的授權。
- 請只處理你有權使用的圖片與資料；浮水印只能降低被盜用的機會，不能保證防止盜用。
- 圖片、掃描內容與錄影都在使用者的裝置上處理，不會上傳給作者。訂閱整理登入後會連線到 Google；碰碰車會向 Google Fonts 載入字型。
