/* Pembantu pemasangan MySpensab. Banner hanya muncul jika alamat berakhiran ?pasang=1 */
(function(){
  var standalone=matchMedia('(display-mode: standalone)').matches||navigator.standalone;
  var want=/[?&]pasang=1/.test(location.search);
  if(standalone||!want) return;
  var ios=/iphone|ipad|ipod/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  var ev=null;
  addEventListener('beforeinstallprompt',function(e){e.preventDefault();ev=e;draw();});
  addEventListener('appinstalled',function(){var b=document.getElementById('pasang-bar');if(b)b.remove();});
  var bar;
  function draw(){
    if(!bar){
      bar=document.createElement('div');bar.id='pasang-bar';
      bar.style.cssText='position:fixed;left:12px;right:12px;bottom:12px;z-index:99999;background:#F2B84B;color:#0B1B2B;border-radius:14px;padding:14px 16px;font:15px/1.5 system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.35);display:flex;gap:12px;align-items:center;justify-content:space-between';
      document.body.appendChild(bar);
    }
    var msg,btn='';
    if(ios) msg='<b>Pasang MySpensab di iPhone:</b> ketuk tombol <b>Bagikan</b> di Safari, lalu pilih <b>Tambah ke Layar Utama</b>.';
    else if(ev){msg='<b>Pasang MySpensab</b> sebagai aplikasi di perangkat ini.';btn='<button id="pasang-go" style="border:0;border-radius:10px;padding:10px 16px;font-weight:700;background:#0B1B2B;color:#fff;cursor:pointer">Pasang</button>';}
    else msg='<b>Pasang MySpensab:</b> buka menu browser (&#8942;), lalu pilih <b>Instal aplikasi</b> atau <b>Tambahkan ke layar utama</b>.';
    bar.innerHTML='<span>'+msg+'</span><span style="display:flex;gap:8px;align-items:center;flex:none">'+btn+'<button id="pasang-x" aria-label="Tutup" style="border:0;background:none;font-size:22px;cursor:pointer;color:#0B1B2B">&times;</button></span>';
    document.getElementById('pasang-x').onclick=function(){bar.remove();};
    var go=document.getElementById('pasang-go');
    if(go) go.onclick=function(){ev.prompt();ev.userChoice.then(function(){ev=null;bar.remove();});};
  }
  if(document.readyState!=='loading') draw(); else addEventListener('DOMContentLoaded',draw);
})();
