// 版本號：每個工具寫在自己頁面的 <meta name="version" content="N">，改版就加 1。
// 工具頁顯示自己的版本；目錄頁去讀每個工具的頁面，所以只要改一個地方。
{
const show=(e,n)=>{if(e&&n)e.textContent=`第 ${n} 版`};
const own=document.querySelector('meta[name=version]');
if(own)document.querySelectorAll('[data-ver]').forEach(e=>show(e,own.content));
else document.querySelectorAll('nav a').forEach(a=>fetch(a.href).then(r=>r.ok?r.text():'').then(t=>show(a.querySelector('[data-ver]'),(t.match(/<meta name="version" content="(\d+)"/)||[])[1])).catch(()=>{}));
}
