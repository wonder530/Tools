// openImage(檔案) → {src,w,h}。瀏覽器讀不懂的 HEIC／HEIF 不解碼，改跳出「請先轉成 JPG」的說明，並丟出 heif 為 true 的錯誤。
{
const load=f=>new Promise((ok,no)=>{
  const url=URL.createObjectURL(f),im=new Image();
  im.onload=()=>{ok({src:im,w:im.naturalWidth,h:im.naturalHeight});setTimeout(()=>URL.revokeObjectURL(url),0)};
  im.onerror=()=>{URL.revokeObjectURL(url);no(new Error('unreadable'))};
  im.src=url;
});
// 看檔案內容判斷，不靠副檔名
const isHeif=async f=>{const s=String.fromCharCode(...new Uint8Array(await f.slice(0,40).arrayBuffer()));return s.slice(4,8)==='ftyp'&&!/avi[fs]/.test(s)&&/hei|hev|mif1|msf1/.test(s.slice(8))};
let dlg=null;
function help(){
  if(!dlg){
    dlg=document.createElement('dialog');dlg.id='heifHelp';dlg.setAttribute('aria-labelledby','heifT');
    dlg.style.cssText='box-sizing:border-box;width:min(440px,calc(100vw - 24px));max-height:calc(var(--vh,100vh) - 24px);overflow:auto;padding:20px;border:1px solid #8886;border-radius:18px;background:Canvas;color:CanvasText;font:16px/1.6 inherit;text-align:left';
    dlg.innerHTML=`<h2 id="heifT" style="font-size:19px;margin:0 0 8px">請先轉成 JPG</h2>
<p style="margin:0 0 10px">這張是 HEIF 照片，這個工具不支援。轉成 JPG 後再選一次就可以用。</p>
<b>三星手機轉檔</b><ol style="margin:4px 0 12px;padding-left:24px"><li>用「相簿」開啟這張照片</li><li>點右上或右下的「⋮」</li><li>選「將 HEIF 轉換為 JPEG」</li><li>回到這裡，選轉好的那張</li></ol>
<b>以後直接拍成 JPG</b><p style="margin:4px 0 16px">相機 → 設定 → 進階圖片選項 → 關閉「高效率圖片」</p>
<button type="button" style="width:100%;min-height:52px;border:0;border-radius:12px;background:CanvasText;color:Canvas;font:inherit;font-weight:700;cursor:pointer">知道了</button>`;
    dlg.querySelector('button').onclick=()=>dlg.close();
    document.body.append(dlg);
  }
  if(!dlg.open)dlg.showModal();
}
window.openImage=async f=>{
  try{return await load(f)}catch(e){
    if(await isHeif(f)){help();e.heif=true}
    throw e;
  }
};
}
