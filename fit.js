// 讓整頁版面等於「實際看得到的高度」：扣掉導覽列和鍵盤，並避免瀏覽器把頁面往上推
{
const root=document.documentElement,vv=window.visualViewport;
const fit=()=>{
  if(vv&&Math.abs(vv.scale-1)>.01)return; // 使用者正在放大畫面
  const h=Math.min(innerHeight,root.clientHeight||1e9,vv?vv.height:1e9);
  root.style.setProperty('--vh',Math.floor(h)+'px');
  if(scrollY||root.scrollTop||document.body&&document.body.scrollTop){scrollTo(0,0);if(document.body)document.body.scrollTop=0}
  root.style.setProperty('--top',(vv?Math.round(vv.offsetTop):0)+'px');
};
fit();
addEventListener('resize',fit);addEventListener('scroll',fit,{passive:true});addEventListener('pageshow',fit);
document.addEventListener('focusin',()=>setTimeout(fit,300));document.addEventListener('focusout',()=>setTimeout(fit,300));
if(vv){vv.addEventListener('resize',fit);vv.addEventListener('scroll',fit)}
}
