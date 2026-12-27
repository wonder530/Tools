// 在背景解碼 HEIC／HEIF，回傳 RGBA 像素
importScripts(self.LIB||'libheif-bundle.js');
const ready=typeof libheif==='function'?Promise.resolve(libheif()):Promise.resolve(libheif);
onmessage=async e=>{
  try{
    const lib=await ready;if(lib.ready)await lib.ready;
    const list=new lib.HeifDecoder().decode(new Uint8Array(e.data));
    if(!list||!list.length)throw new Error('no image');
    const im=list.find(x=>x.is_primary&&x.is_primary())||list[0],w=im.get_width(),h=im.get_height();
    const out=await new Promise((ok,no)=>im.display({data:new Uint8ClampedArray(w*h*4),width:w,height:h},d=>d?ok(d):no(new Error('decode failed'))));
    postMessage({w,h,buf:out.data.buffer},[out.data.buffer]);
  }catch(x){postMessage({err:String(x&&x.message||x)})}
};
