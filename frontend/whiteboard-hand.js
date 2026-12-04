/* Optional visual-only pen follower. Never controls lesson playback. */
(() => {
  'use strict';
  let image, owner, frame = 0, epoch = 0, suspended = false;
  const tracks = new Set();
  const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  function hide() { if (image) image.style.visibility = 'hidden'; owner = null; }
  function reset() { epoch++; tracks.clear(); if(frame) cancelAnimationFrame(frame); frame=0; hide(); }
  function pause() { suspended=true; reset(); }
  function resume() { suspended=false; }
  function visible(node) {
    const panel=document.getElementById('whiteboard-panel');
    return !suspended && !reduced() && node?.isConnected && (!panel || panel.classList.contains('is-open'));
  }
  function place(node, point, token) {
    try {
      if (!visible(node)) { if(owner===token) hide(); return; }
      const matrix=node.getScreenCTM(); if(!matrix) return;
      const p=new DOMPoint(point.x,point.y).matrixTransform(matrix);
      const root=node.ownerSVGElement || node;
      const bounds=root.getBoundingClientRect();
      if(!Number.isFinite(p.x)||!Number.isFinite(p.y)||p.x<bounds.left-2||p.x>bounds.right+2||p.y<bounds.top-2||p.y>bounds.bottom+2||p.x<0||p.y<0||p.x>innerWidth||p.y>innerHeight) { if(owner===token) hide(); return; }
      if(!image) {
        image=document.createElement('img'); image.alt=''; image.setAttribute('aria-hidden','true'); image.draggable=false;
        image.style.cssText='position:fixed;left:0;top:0;width:84px;height:177.1875px;pointer-events:none;z-index:10001;visibility:hidden;user-select:none;';
        image.addEventListener('error',()=>{image.dataset.failed='1';hide();});
        image.src='assets/drawing-hand.svg'; document.body.appendChild(image);
      }
      if(image.dataset.failed) return;
      // Marker tip in the original 512 x 1080 image is approximately (18, 15).
      image.style.transform=`translate3d(${p.x-84*18/512}px,${p.y-84*15/512}px,0)`;
      const left=p.x-84*18/512, top=p.y-84*15/512;
      image.style.clipPath=`inset(${Math.max(0,bounds.top-top)}px ${Math.max(0,left+84-bounds.right)}px ${Math.max(0,top+177.1875-bounds.bottom)}px ${Math.max(0,bounds.left-left)}px)`;
      image.style.visibility='visible'; owner=token;
    } catch (_) { if(owner===token) hide(); }
  }
  function path(node, fraction, token) {
    try { const n=node.getTotalLength(); if(n>0) place(node,node.getPointAtLength(n*Math.max(0,Math.min(1,fraction))),token); } catch (_) {}
  }
  function text(node, fraction, token) {
    try { const b=node.getBBox(); place(node,{x:b.x+b.width*Math.max(0,Math.min(1,fraction)),y:b.y+b.height*.8},token); } catch (_) {}
  }
  function end(token) { if(owner===token) hide(); }
  function tick() {
    frame=0;
    for(const t of tracks) {
      try {
        if(t.epoch!==epoch || !t.node.isConnected || ['finished','idle'].includes(t.animation.playState)) {tracks.delete(t);end(t);continue;}
        const p=t.animation.effect?.getComputedTiming().progress;
        if(p!==null && p!==undefined && t.animation.playState==='running') (t.kind==='text'?text:path)(t.node,p,t);
      } catch (_) {tracks.delete(t);end(t);}
    }
    if(tracks.size) frame=requestAnimationFrame(tick);
  }
  function track(node,animation,kind='path') {
    try { if(!animation||!visible(node)) return; tracks.add({node,animation,kind,epoch}); if(!frame) frame=requestAnimationFrame(tick); } catch (_) {}
  }
  window.EmoTutorHand={path,text,end,track,reset,pause,resume,visible};
  document.addEventListener('visibilitychange',()=>{if(document.hidden)hide();});
})();
