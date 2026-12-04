
/* EmoTutor reusable doodle primitives */
(() => {
  const engine = {
    draw: null,
    objects: new Map(),
    hand: null,

    init(container, options = {}) {
        const host = typeof container === "string"
        ? document.querySelector(container)
        : container;

      if (!host) throw new Error("Doodle container not found");
      if (!window.SVG || !window.gsap || !window.rough) {
        throw new Error("SVG.js, GSAP or Rough.js did not load");
      }

      window.EmoTutorHand?.reset();
      host.querySelector(".doodle-stage")?.remove();

      const stage = document.createElement("div");
      stage.className = "doodle-stage";
      stage.style.cssText =
        "position:absolute;inset:0;pointer-events:none;overflow:hidden;";

      if (getComputedStyle(host).position === "static") {
        host.style.position = "relative";
      }

      host.appendChild(stage);
      this.draw = SVG().addTo(stage)
      .size("100%", "100%")
      .viewbox(...(options.viewBox || [0, 0, 1000, 420]))
      .attr({ preserveAspectRatio: "xMidYMid meet" });
      this.stage = stage;
      this.objects.clear();
      this.hand = null;
      return this;
    },


arrow(id, x1, y1, x2, y2, options = {}) {
  if (!this.draw) throw new Error("Call init() first");
  if (this.objects.has(id)) {
    throw new Error(`Object "${id}" already exists`);
  }

  const color = options.color || "#2878c8";
  const width = options.width || 3;
  const headLength = options.headLength || 13;
  const group = this.draw.group();

  const item = {
    type: "arrow",
    group,
    x1, y1, x2, y2,
    originalX2: x2,
    originalY2: y2,
    paths: [],
    redraw: null
  };

  // Rebuild the shaft and arrowhead at a chosen fraction
  // of the original arrow length.
  item.redraw = (ratio, hideForReveal = false) => {
    group.clear();

    const ex = x1 + (x2 - x1) * ratio;
    const ey = y1 + (y2 - y1) * ratio;
    const angle = Math.atan2(ey - y1, ex - x1);

    const shaft = rough.svg(this.draw.node).line(
      x1, y1, ex, ey,
      {
        stroke: color,
        strokeWidth: width,
        roughness: options.roughness ?? 1.1,
        bowing: 0.8
      }
    );

    group.node.appendChild(shaft);

    const a1 = angle + Math.PI * 0.82;
    const a2 = angle - Math.PI * 0.82;

    const head = this.draw.polyline([
      [ex + headLength * Math.cos(a1), ey + headLength * Math.sin(a1)],
      [ex, ey],
      [ex + headLength * Math.cos(a2), ey + headLength * Math.sin(a2)]
    ]).fill("none").stroke({
      color,
      width,
      linecap: "round",
      linejoin: "round"
    });

    group.add(head);

    item.paths = [...group.node.querySelectorAll("path, polyline")];

    item.paths.forEach(path => {
      try {
        const length = path.getTotalLength();
        path.style.strokeDasharray = length;
        path.style.strokeDashoffset = hideForReveal ? length : 0;
      } catch {}
    });

    item.ratio = ratio;
    item.x2 = ex;
    item.y2 = ey;
  };

  item.redraw(1, true);
  this.objects.set(id, item);
  return item;
},


    
reveal(id, duration = 0.8) {
  const item = this.get(id);
  const hand = window.EmoTutorHand;
  const token = {};
  if (item.type === "label") {
    const node=item.group.node;
    return gsap.fromTo(node,{opacity:0},{opacity:1,duration,ease:"power1.inOut",
      onUpdate:()=>hand?.text(node,Number(node.style.opacity)||0,token),
      onComplete:()=>hand?.end(token),onInterrupt:()=>hand?.end(token)});
  }
  if (item.type === "connector") {item.revealed=true;if(item.branchText)item.branchText.style.opacity="1";}
  const paths=item.paths;
  if (!paths || !paths.length) return;
  if (item.type === "dashed_line") {
    for(const path of paths){path.style.strokeDasharray="8 6";path.style.strokeDashoffset=0;}
    const node=item.group.node;
    return gsap.fromTo(node,{opacity:0},{opacity:1,duration,
      onUpdate:()=>hand?.path(paths[0],Number(node.style.opacity)||0,token),
      onComplete:()=>hand?.end(token),onInterrupt:()=>hand?.end(token)});
  }
  // Follow the actual dash offset, including the existing staggered strokes.
  return gsap.to(paths,{strokeDashoffset:0,duration,stagger:0.08,ease:"power1.inOut",
    onUpdate:()=>{
      if(!hand)return;
      try {
        let active=null;
        for(const path of paths){const len=path.getTotalLength();const off=parseFloat(path.style.strokeDashoffset);if(len>0&&Number.isFinite(off)&&off>0&&off<len)active={path,p:1-off/len};}
        if(active)hand.path(active.path,active.p,token);
      }catch(_){}
    },onComplete:()=>hand?.end(token),onInterrupt:()=>hand?.end(token)});
},


    move(id, dx, dy, duration = 0.5) {
      const item = this.get(id);
      return gsap.to(item.group.node, {
        x: dx,
        y: dy,
        duration,
        ease: "power2.inOut",
        onUpdate: () => this.refreshConnectors()
      });
    },

    rotate(id, degrees, duration = 0.5) {
  const item = this.get(id);

  let cx = 0;
  let cy = 0;

  if (item.type === "arrow" || item.type === "underline") {
    cx = (item.x1 + item.x2) / 2;
    cy = item.type === "arrow"
      ? (item.y1 + item.y2) / 2
      : item.y;
  } else if (item.type === "circle") {
    cx = item.cx;
    cy = item.cy;
  } else if (item.type === "box") {
    cx = item.x + item.width / 2;
    cy = item.y + item.height / 2;
  } else if (item.type === "label") {
    cx = item.x;
    cy = item.y;
  } else {
    const b=item.group.bbox(); cx=b.x+b.width/2; cy=b.y+b.height/2;
  }

  return gsap.to(item.group.node, {
    rotation: degrees,
    svgOrigin: `${cx} ${cy}`,
    duration,
    ease: "power2.inOut",
    onUpdate: () => this.refreshConnectors()
  });
},



shorten(id, ratio = 0.7, duration = 0.5) {
  const item = this.get(id);

  if (item.type !== "arrow") {
    throw new Error(`Object "${id}" is not an arrow`);
  }

  ratio = Math.max(0.1, Math.min(1, Number(ratio)));

  const progress = { ratio: item.ratio ?? 1 };

  return gsap.to(progress, {
    ratio,
    duration,
    ease: "power2.inOut",
    onUpdate: () => item.redraw(progress.ratio)
  });
},



    erase(id, duration = 0.3) {
      const item = this.get(id);
      return gsap.to(item.group.node, {
        opacity: 0,
        duration,
        onComplete: () => {
          item.group.remove();
          this.objects.delete(id);
          for (const [key,c] of this.objects) if(c.type === "connector" && (c.from === id || c.to === id)){c.group.remove();this.objects.delete(key);}
          this.refreshConnectors();
        }
      });
    },

    connector(id, from, to, options = {}) {
      if (this.objects.has(id) || from === to) throw new Error("Invalid connector");
      for (const key of [from,to]) if (!["circle","box","ellipse","polygon"].includes(this.get(key).type)) throw new Error("Invalid endpoint");
      const group=this.draw.group();
      const color=/^#[0-9a-f]{6}$/i.test(options.color||"")?options.color:"#2878c8";
      const path=group.path("M 0 0 L 1 1").fill("none").stroke({color,width:3,linecap:"round",linejoin:"round"}).node;
      const branch=typeof options.branchLabel==="string"?options.branchLabel.slice(0,24):"";
      const branchText=branch?group.text(branch).font({size:15,anchor:"middle"}).fill(color).node:null;
      if(branchText){branchText.setAttribute("paint-order","stroke");branchText.setAttribute("stroke","white");branchText.setAttribute("stroke-width","3");branchText.style.opacity="0";}
      const item={type:"connector",group,paths:[path],from,to,revealed:false,branchText};
      this.objects.set(id,item);
      this.refreshConnectors();
      return item;
    },

    rootBox(item) {
      const b=item.group.node.getBBox(), m=this.draw.node.getScreenCTM().inverse().multiply(item.group.node.getScreenCTM());
      const pts=[[b.x,b.y],[b.x+b.width,b.y],[b.x,b.y+b.height],[b.x+b.width,b.y+b.height]].map(([x,y])=>new DOMPoint(x,y).matrixTransform(m));
      const xs=pts.map(p=>p.x),ys=pts.map(p=>p.y);
      return {x:Math.min(...xs),y:Math.min(...ys),w:Math.max(...xs)-Math.min(...xs),h:Math.max(...ys)-Math.min(...ys)};
    },

    refreshConnectors() {
      const center=b=>({x:b.x+b.w/2,y:b.y+b.h/2});
      const edge=(b,t,ellipse)=>{const c=center(b),dx=t.x-c.x,dy=t.y-c.y;const rx=Math.max(1,b.w/2),ry=Math.max(1,b.h/2);const f=ellipse?1/Math.hypot(dx/rx,dy/ry):1/Math.max(Math.abs(dx)/rx,Math.abs(dy)/ry);return {x:c.x+dx*f,y:c.y+dy*f};};
      for(const item of this.objects.values()) {
        if(item.type!=="connector")continue;
        const a=this.objects.get(item.from),b=this.objects.get(item.to);
        if(!a||!b)continue;
        const ab=this.rootBox(a),bb=this.rootBox(b),ac=center(ab),bc=center(bb);
        const path=item.paths[0];
        if(ab.x<bb.x+bb.w&&ab.x+ab.w>bb.x&&ab.y<bb.y+bb.h&&ab.y+ab.h>bb.y){path.setAttribute("d","M 0 0");if(item.branchText)item.branchText.style.opacity="0";continue;}
        const start=edge(ab,bc,["circle","ellipse"].includes(a.type)),end=edge(bb,ac,["circle","ellipse"].includes(b.type));
        const vb=this.draw.viewbox(), pad=9;
        const obstacles=[...this.objects.values()].filter(o=>o!==a&&o!==b&&["label","box","circle","ellipse","polygon"].includes(o.type)).map(o=>this.rootBox(o)).filter(r=>[r.x,r.y,r.w,r.h].every(Number.isFinite));
        const rects=obstacles.map(r=>({x:r.x-pad,y:r.y-pad,w:r.w+2*pad,h:r.h+2*pad}));
        // Exact segment/rectangle intersection, including diagonal segments.
        const hits=(p,q,r)=>{let lo=0,hi=1;for(const [v,d,min,max] of [[p.x,q.x-p.x,r.x,r.x+r.w],[p.y,q.y-p.y,r.y,r.y+r.h]]){if(Math.abs(d)<1e-8){if(v<min||v>max)return false;continue;}const t=(min-v)/d,u=(max-v)/d;lo=Math.max(lo,Math.min(t,u));hi=Math.min(hi,Math.max(t,u));if(lo>hi)return false;}return true;};
        const inside=p=>p.x>=vb.x+3&&p.x<=vb.x+vb.width-3&&p.y>=vb.y+3&&p.y<=vb.y+vb.height-3;
        const candidates=[[start,end],[start,{x:start.x,y:end.y},end],[start,{x:end.x,y:start.y},end]];
        const xs=[(start.x+end.x)/2,vb.x+12,vb.x+vb.width-12],ys=[(start.y+end.y)/2,vb.y+12,vb.y+vb.height-12];
        for(const r of rects){xs.push(r.x-3,r.x+r.w+3);ys.push(r.y-3,r.y+r.h+3);}
        for(const x of xs)candidates.push([start,{x,y:start.y},{x,y:end.y},end]);
        for(const y of ys)candidates.push([start,{x:start.x,y},{x:end.x,y},end]);
        // Avoid re-entering either endpoint after leaving its boundary.
        const interior=r=>({x:r.x+1,y:r.y+1,w:Math.max(0,r.w-2),h:Math.max(0,r.h-2)});
        const score=pts=>{let cost=0;for(let i=1;i<pts.length;i++){const p=pts[i-1],q=pts[i];if(!inside(p)||!inside(q))return Infinity;cost+=Math.hypot(q.x-p.x,q.y-p.y)+8;for(const r of rects)if(hits(p,q,r))cost+=10000;if(!["circle","ellipse"].includes(a.type)&&hits(p,q,interior(ab)))cost+=10000;if(!["circle","ellipse"].includes(b.type)&&hits(p,q,interior(bb)))cost+=10000;}return cost;};
        let best=candidates[0],bestCost=Infinity;
        for(const candidate of candidates){const cost=score(candidate);if(cost<bestCost){best=candidate;bestCost=cost;}}
        const pts=best.filter((p,i,arr)=>!i||Math.hypot(p.x-arr[i-1].x,p.y-arr[i-1].y)>0.1);
        if(pts.length<2){path.setAttribute("d","M 0 0");if(item.branchText)item.branchText.style.opacity="0";continue;}
        const prev=pts[pts.length-2],tip=pts[pts.length-1],angle=Math.atan2(tip.y-prev.y,tip.x-prev.x),h=Math.min(12,Math.hypot(tip.x-prev.x,tip.y-prev.y)*.7);
        path.setAttribute("d",`M ${pts.map(p=>`${p.x} ${p.y}`).join(" L ")} M ${tip.x+h*Math.cos(angle+2.6)} ${tip.y+h*Math.sin(angle+2.6)} L ${tip.x} ${tip.y} L ${tip.x+h*Math.cos(angle-2.6)} ${tip.y+h*Math.sin(angle-2.6)}`);
        if(item.branchText){
          const text=item.branchText, w=Math.max(18,text.getComputedTextLength()), h=18;
          let bestLabel=null,bestLabelCost=Infinity;
          for(let i=1;i<pts.length;i++){const p=pts[i-1],q=pts[i],dx=q.x-p.x,dy=q.y-p.y,len=Math.hypot(dx,dy)||1;
            for(const sign of [-1,1]){const x=(p.x+q.x)/2-sign*16*dy/len,y=(p.y+q.y)/2+sign*16*dx/len;const r={x:x-w/2-3,y:y-h,w:w+6,h:h+4};
              if(!inside({x:r.x,y:r.y})||!inside({x:r.x+r.w,y:r.y+r.h}))continue;
              const overlap=o=>r.x<o.x+o.w&&r.x+r.w>o.x&&r.y<o.y+o.h&&r.y+r.h>o.y;
              const cost=[...rects,ab,bb].filter(overlap).length*10000-len;
              if(cost<bestLabelCost){bestLabel={x,y};bestLabelCost=cost;}
            }
          }
          if(bestLabel){text.setAttribute("x",bestLabel.x);text.setAttribute("y",bestLabel.y);}
          text.style.opacity=item.revealed&&bestLabel?"1":"0";
        }
        const len=path.getTotalLength();path.style.strokeDasharray=len;path.style.strokeDashoffset=item.revealed?0:len;
      }
    },

    // Build paths from numeric geometry only; never insert model-supplied SVG markup.
    advancedShape(action) {
      const {id, type} = action;
      if (!this.draw || this.objects.has(id)) throw new Error("Invalid shape creation");
      const point = (x,y) => {
        if (!Number.isFinite(x) || !Number.isFinite(y) || x<0 || x>1000 || y<0 || y>420) throw new Error("Point outside canvas");
        return [x,y];
      };
      const {cx,cy,rx,ry,x1,y1,x2,y2,qx,qy} = action;
      let d, head;
      if (type === "ellipse") {
        point(cx-rx,cy-ry); point(cx+rx,cy+ry);
        if (![cx,cy,rx,ry].every(Number.isFinite) || rx<=0 || ry<=0) throw new Error("Invalid ellipse");
        d = `M ${cx-rx} ${cy} A ${rx} ${ry} 0 1 0 ${cx+rx} ${cy} A ${rx} ${ry} 0 1 0 ${cx-rx} ${cy} Z`;
      } else if (type === "polygon") {
        if (!Array.isArray(action.points) || action.points.length<3 || action.points.length>12) throw new Error("Invalid polygon");
        const pts=action.points.map(p=>{if(!Array.isArray(p)||p.length!==2)throw new Error("Invalid point");return point(...p);});
        if(new Set(pts.map(p=>p.join(','))).size<3)throw new Error("Invalid polygon");
        d = `M ${pts.map(p=>p.join(' ')).join(' L ')} Z`;
      } else {
        point(x1,y1); point(x2,y2);
        if(x1===x2&&y1===y2)throw new Error("Identical endpoints");
        if(type === "dashed_line") d=`M ${x1} ${y1} L ${x2} ${y2}`;
        else {
          point(qx,qy); d=`M ${x1} ${y1} Q ${qx} ${qy} ${x2} ${y2}`;
          if(type === "curved_arrow") {
            const angle=Math.atan2(y2-(qy===y2&&qx===x2?y1:qy),x2-(qy===y2&&qx===x2?x1:qx));
            head=`M ${x2+13*Math.cos(angle+Math.PI*.82)} ${y2+13*Math.sin(angle+Math.PI*.82)} L ${x2} ${y2} L ${x2+13*Math.cos(angle-Math.PI*.82)} ${y2+13*Math.sin(angle-Math.PI*.82)}`;
          }
        }
      }
      const group=this.draw.group();
      const style=action.style||{};
      const color=/^#[0-9a-f]{6}$/i.test(style.color||'')?style.color:'#2878c8';
      const width=Number.isFinite(style.width)?Math.max(1,Math.min(8,style.width)):3;
      const paths=[d,head].filter(Boolean).map(data=>group.path(data).fill('none').stroke({color,width,linecap:'round',linejoin:'round'}).node);
      for(const path of paths){const length=path.getTotalLength();path.style.strokeDasharray=length;path.style.strokeDashoffset=length;}
      const item={type,group,paths};
      this.objects.set(id,item);return item;
    },

    circle(id, cx, cy, radius, options = {}) {
      if (!this.draw) throw new Error("Call init() first");
      if (this.objects.has(id)) throw new Error(`Object "${id}" already exists`);

      const color = options.color || "#2878c8";
      const shape = rough.svg(this.draw.node).circle(cx, cy, radius * 2, {
        stroke: color,
        strokeWidth: options.width || 2.5,
        fill: "none",
        roughness: options.roughness ?? 1.1
      });

      const group = this.draw.group();
      group.node.appendChild(shape);

      const paths = [...group.node.querySelectorAll("path, polyline")];
      paths.forEach(path => {
        try {
          const length = path.getTotalLength();
          path.style.strokeDasharray = length;
          path.style.strokeDashoffset = length;
        } catch {}
      });

      this.objects.set(id, { group, paths, type: "circle", cx, cy, radius });
      return this.objects.get(id);
    },

    box(id, x, y, width, height, options = {}) {
      if (!this.draw) throw new Error("Call init() first");
      if (this.objects.has(id)) throw new Error(`Object "${id}" already exists`);

      const shape = rough.svg(this.draw.node).rectangle(x, y, width, height, {
        stroke: options.color || "#2878c8",
        strokeWidth: options.width || 2.5,
        fill: "none",
        roughness: options.roughness ?? 1.1
      });

      const group = this.draw.group();
      group.node.appendChild(shape);

      const paths = [...group.node.querySelectorAll("path, polyline")];
      paths.forEach(path => {
        try {
          const length = path.getTotalLength();
          path.style.strokeDasharray = length;
          path.style.strokeDashoffset = length;
        } catch {}
      });

      this.objects.set(id, { group, paths, type: "box", x, y, width, height });
      return this.objects.get(id);
    },

    underline(id, x1, y, x2, options = {}) {
      if (!this.draw) throw new Error("Call init() first");
      if (this.objects.has(id)) throw new Error(`Object "${id}" already exists`);

      const shape = rough.svg(this.draw.node).line(x1, y, x2, y, {
        stroke: options.color || "#e59b22",
        strokeWidth: options.width || 3,
        roughness: options.roughness ?? 1.1
      });

      const group = this.draw.group();
      group.node.appendChild(shape);

      const paths = [...group.node.querySelectorAll("path, polyline")];
      paths.forEach(path => {
        try {
          const length = path.getTotalLength();
          path.style.strokeDasharray = length;
          path.style.strokeDashoffset = length;
        } catch {}
      });

      this.objects.set(id, { group, paths, type: "underline", x1, y, x2 });
      return this.objects.get(id);
    },

    // Layout in SVG user coordinates, including non-zero viewBox origins.
    layoutLabel(label, x, y, options) {
      const vb = this.draw.viewbox();
      const unit = Math.max(vb.width, vb.height) / 1000;
      const gap = 7 * unit;
      const bb = label.bbox();
      const w = bb.width, h = bb.height;
      const clamp = (v, lo, hi) => Math.max(lo, Math.min(Math.max(lo, hi), v));
      const obstacles = [];
      for (const item of this.objects.values()) {
        if (item.type !== "label" && item.type !== "arrow" && item.type !== "underline" && item.type !== "curved_arrow" && item.type !== "curve" && item.type !== "dashed_line") continue;
        try {
          const r = item.group.node.getBoundingClientRect();
          const inv = this.draw.node.getScreenCTM().inverse();
          const pts = [[r.left,r.top],[r.right,r.top],[r.left,r.bottom],[r.right,r.bottom]].map(([a,b]) => new DOMPoint(a,b).matrixTransform(inv));
          const xs = pts.map(p=>p.x), ys = pts.map(p=>p.y);
          obstacles.push({x:Math.min(...xs), y:Math.min(...ys), w:Math.max(...xs)-Math.min(...xs), h:Math.max(...ys)-Math.min(...ys)});
        } catch (_) {}
      }
      const score = (a,b) => obstacles.reduce((sum,r) => sum + Math.max(0, Math.min(a+w+gap,r.x+r.w+gap)-Math.max(a-gap,r.x-gap))*Math.max(0,Math.min(b+h+gap,r.y+r.h+gap)-Math.max(b-gap,r.y-gap)),0);
      let best = null;
      // Search locally, retaining the intended association with the component.
      for (let ring=0; ring<=5; ring++) {
        for (let i=0;i<(ring ? 16 : 1);i++) {
          const angle = i*Math.PI/8;
          const a=clamp(x+Math.cos(angle)*ring*12*unit,vb.x+gap,vb.x+vb.width-w-gap);
          const b=clamp(y+Math.sin(angle)*ring*12*unit,vb.y+gap,vb.y+vb.height-h-gap);
          const cost=score(a,b)*100 + Math.hypot(a-x,b-y)*unit;
          if (!best || cost<best.cost) best={x:a,y:b,cost};
        }
      }
      label.move(best.x,best.y);
      return best;
    },

    label(id, x, y, text, options = {}) {
      if (!this.draw) throw new Error("Call init() first");
      if (this.objects.has(id)) throw new Error(`Object "${id}" already exists`);

      const group = this.draw.group();
      const label = this.draw.text(String(text))
        .font({
          family: "Arial, sans-serif",
          size: options.fontSize || 20,
          weight: options.bold ? "bold" : "normal"
        })
        .fill(options.color || "#25334a")
        .move(x, y);

      group.add(label);
      const bounds = label.bbox();
      const placed = options.layoutCentered ? {x:x-bounds.width/2,y:y-bounds.height/2} : this.layoutLabel(label, x, y, options);
      if (options.layoutCentered) label.move(placed.x, placed.y);
      x = placed.x; y = placed.y;
      group.opacity(0);

      this.objects.set(id, {
        group,
        paths: [],
        type: "label",
        x, y,
        text: String(text)
      });

      this.refreshConnectors();
      return this.objects.get(id);
    },

showHand(x, y, options = {}) {
  if (!this.draw) throw new Error("Call init() first");

  const width = options.width ?? 190;
  const height = options.height ?? width * (1080 / 512);

  // Approximate marker-tip position within the PNG.
  // We can fine-tune these after seeing it in the browser.
  const tipX = options.tipX ?? width * (18 / 512);
  const tipY = options.tipY ?? height * (25 / 1080);

  if (!this.hand) {
    const group = this.draw.group();

    const image = group.image("assets/whiteboard-hand.png")
      .size(width, height);

    image.attr({
      preserveAspectRatio: "xMidYMid meet"
    });

    this.hand = { group, image, width, height, tipX, tipY };
  }

  gsap.set(this.hand.group.node, {
    x: x - tipX,
    y: y - tipY,
    rotation: options.rotation ?? 0,
    opacity: 1
  });

  return this.hand;
},

moveHand(x, y, duration = 0.5, options = {}) {
  if (!this.hand) {
    this.showHand(x, y, options);
    return gsap.to(this.hand.group.node, {
      opacity: 1,
      duration: 0
    });
  }

  const { tipX, tipY } = this.hand;

  const animation = {
    x: x - tipX,
    y: y - tipY,
    duration,
    ease: "power1.inOut"
  };

  if (options.rotation !== undefined) {
    animation.rotation = options.rotation;
  }

  return gsap.to(this.hand.group.node, animation);
},

hideHand(duration = 0.3) {
  if (!this.hand) return;

  return gsap.to(this.hand.group.node, {
    opacity: 0,
    duration,
    ease: "power1.inOut"
  });
},


    get(id) {
      const item = this.objects.get(id);
      if (!item) throw new Error(`Unknown doodle object: ${id}`);
      return item;
    }
  };


  window.EmoDoodle = engine;
})();
