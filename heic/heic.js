// openImage(檔案, 開始轉檔時的回呼) → {src,w,h}。瀏覽器讀得懂就直接用，讀不懂的 HEIC／HEIF 才在本機解碼。
{
const base=new URL('./',document.currentScript.src);
const native=f=>new Promise((ok,no)=>{
  const url=URL.createObjectURL(f),im=new Image();
  im.onload=()=>{ok({src:im,w:im.naturalWidth,h:im.naturalHeight});setTimeout(()=>URL.revokeObjectURL(url),0)};
  im.onerror=()=>{URL.revokeObjectURL(url);no(new Error('unreadable'))};
  im.src=url;
});
const isHeif=b=>String.fromCharCode(...b.subarray(4,8))==='ftyp'&&/hei|hev|mif1|msf1/.test(String.fromCharCode(...b.subarray(8,40)));
// 廣色域（Display P3）照片要標明色域，否則顏色會偏淡
const isP3=b=>{const s=new TextDecoder('latin1').decode(b.subarray(0,65536));return s.includes('D\0i\0s\0p\0l\0a\0y\0 \0P\0003')||s.includes('nclx\0\x0c')};
const decode=buf=>new Promise((ok,no)=>{
  // 由 blob 建立的 Worker 會繼承頁面的 CSP，解碼器同樣連不到外部網站
  const u=URL.createObjectURL(new Blob([`self.LIB=${JSON.stringify(new URL('libheif-bundle.js',base).href)};importScripts(${JSON.stringify(new URL('worker.js',base).href)})`],{type:'text/javascript'}));
  const w=new Worker(u);
  w.onmessage=e=>{w.terminate();URL.revokeObjectURL(u);e.data.err?no(new Error(e.data.err)):ok(e.data)};
  w.onerror=()=>{w.terminate();URL.revokeObjectURL(u);no(new Error('decoder unavailable'))};
  w.postMessage(buf,[buf]);
});
window.openImage=async(f,onConvert)=>{
  try{return await native(f)}catch(e){
    const buf=await f.arrayBuffer(),b=new Uint8Array(buf);
    if(!isHeif(b))throw e;
    onConvert&&onConvert();
    const p3=isP3(b),r=await decode(buf),px=new Uint8ClampedArray(r.buf);
    let d;try{d=new ImageData(px,r.w,r.h,{colorSpace:p3?'display-p3':'srgb'})}catch{d=new ImageData(px,r.w,r.h)}
    const c=document.createElement('canvas');c.width=r.w;c.height=r.h;c.getContext('2d').putImageData(d,0,0);
    return{src:c,w:r.w,h:r.h,heif:true};
  }
};
}
