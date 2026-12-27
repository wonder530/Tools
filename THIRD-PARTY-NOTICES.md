# 第三方元件與授權聲明

本專案使用下列開源元件，版權屬於各原作者。

| 元件 | 版本 | 檔案 | 授權 | 原始碼 |
|---|---|---|---|---|
| libheif | 1.23.7 | `heic/libheif-bundle.js` | LGPL-3.0 | https://github.com/strukturag/libheif |
| libde265（包含在 libheif-bundle.js 內） | 以 libheif-js 1.23.7 的建置內容為準 | `heic/libheif-bundle.js` | LGPL-3.0 | https://github.com/strukturag/libde265 |
| libheif-js（上述兩者的 JavaScript／WebAssembly 建置） | 1.23.7 | `heic/libheif-bundle.js` | LGPL-3.0 | https://github.com/catdad-experiments/libheif-js |
| jsQR | 1.4.0 | `qr/jsQR.js` | Apache-2.0 | https://github.com/cozmo/jsQR |

- 以上檔案都是 npm 套件的原始內容，**未經修改**。
- LGPL-3.0 與 GPL-3.0 全文：[`heic/libheif-LICENSE.txt`](heic/libheif-LICENSE.txt)。libde265 適用同一份授權條文。版權：Struktur AG、Dirk Farin。
- Apache-2.0 全文：[`qr/jsQR-LICENSE.txt`](qr/jsQR-LICENSE.txt)。
- `libheif-bundle.js` 是獨立檔案，可以自行換成相容的其他版本。

## HEVC／HEIC 專利

HEIC 使用的 HEVC（H.265）技術可能受第三方專利保護。上述開源授權不等於取得這些專利的授權，本專案也不提供任何專利授權。要在商業產品、組織內部或其他地區使用者，請自行確認是否需要取得授權；不需要 HEIC 時，可以刪除 `heic/` 資料夾。

## 商標

YouTube、Google、QR Code（DENSO WAVE INCORPORATED）、碰碰車示範圖玩具車上的 M Power（BMW）等名稱與商標屬於各自的權利人。本專案與這些公司沒有關係，也未獲其認可或贊助。
