
/* EmoTutor: validated drawing-plan executor */
(() => {
  const ALLOWED_ACTIONS = new Set([
    "circle", "box", "underline", "label", "arrow", "ellipse", "polygon", "curve", "curved_arrow", "dashed_line", "connector",
    "reveal", "move", "rotate", "shorten", "erase"
  ]);

  const CREATION_TYPES = new Set(["circle", "box", "underline", "label", "arrow", "ellipse", "polygon", "curve", "curved_arrow", "dashed_line", "connector"]);
  const MAX_ACTIONS = 100;
  const MAX_DURATION = 10;

  function requireNumber(value, name) {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new Error(`${name} must be a finite number`);
    }
    return value;
  }

  function requireId(value) {
    if (typeof value !== "string" ||
        !/^[a-zA-Z0-9_-]{1,64}$/.test(value)) {
      throw new Error("Invalid or missing object ID");
    }
    return value;
  }

  function durationOf(action) {
    const duration = action.duration ?? 0.6;
    requireNumber(duration, "duration");
    if (duration < 0 || duration > MAX_DURATION) {
      throw new Error(`Duration must be between 0 and ${MAX_DURATION}s`);
    }
    return duration;
  }

  async function executeAction(action) {
    if (!action || typeof action !== "object" || Array.isArray(action)) {
      throw new Error("Each action must be an object");
    }

    if (!ALLOWED_ACTIONS.has(action.type)) {
      throw new Error(`Unsupported action: ${action.type}`);
    }

    const id = requireId(action.id);
    const duration = durationOf(action);

    switch (action.type) {
      case "circle":
        EmoDoodle.circle(
          id,
          requireNumber(action.cx, "cx"),
          requireNumber(action.cy, "cy"),
          requireNumber(action.radius, "radius"),
          action.style || {}
        );
        break;

      case "box":
        EmoDoodle.box(
          id,
          requireNumber(action.x, "x"),
          requireNumber(action.y, "y"),
          requireNumber(action.width, "width"),
          requireNumber(action.height, "height"),
          action.style || {}
        );
        break;

      case "underline":
        EmoDoodle.underline(
          id,
          requireNumber(action.x1, "x1"),
          requireNumber(action.y, "y"),
          requireNumber(action.x2, "x2"),
          action.style || {}
        );
        break;

      case "label":
        if (typeof action.text !== "string" || action.text.length > 300) {
          throw new Error("Label text must be a string of at most 300 characters");
        }
        EmoDoodle.label(
          id,
          requireNumber(action.x, "x"),
          requireNumber(action.y, "y"),
          action.text,
          action.style || {}
        );
        break;

      case "arrow":
        EmoDoodle.arrow(
          id,
          requireNumber(action.x1, "x1"),
          requireNumber(action.y1, "y1"),
          requireNumber(action.x2, "x2"),
          requireNumber(action.y2, "y2"),
          action.style || {}
        );
        break;

      case "connector":
        EmoDoodle.connector(id, requireId(action.from_id), requireId(action.to_id), action.style || {});
        break;

      case "ellipse":
      case "polygon":
      case "curve":
      case "curved_arrow":
      case "dashed_line":
        EmoDoodle.advancedShape(action);
        break;

      case "reveal":
        await EmoDoodle.reveal(id, duration);
        break;

      case "move":
        await EmoDoodle.move(
          id,
          requireNumber(action.dx, "dx"),
          requireNumber(action.dy, "dy"),
          duration
        );
        break;

      case "rotate":
        await EmoDoodle.rotate(
          id,
          requireNumber(action.degrees, "degrees"),
          duration
        );
        break;

      case "shorten":
        await EmoDoodle.shorten(
          id,
          requireNumber(action.ratio, "ratio"),
          duration
        );
        break;

      case "erase":
        await EmoDoodle.erase(id, duration);
        break;
    }
  }

  // Only explicitly requested linear flowcharts; preserve action order and IDs.
  const layoutCache = new WeakMap();
  function layoutPlan(plan) {
    if (!plan || plan.layout !== 'linear_flowchart' || !Array.isArray(plan.actions)) return plan;
    if (layoutCache.has(plan)) return layoutCache.get(plan);
    const actions = plan.actions.map(a => ({...a, style: {...a.style}}));
    const nodes = actions.filter(a => ['box','ellipse','circle'].includes(a.type));
    const labels = actions.filter(a => a.type === 'label');
    const links = actions.filter(a => ['arrow','connector'].includes(a.type));
    if (nodes.length < 2 || nodes.length > 7 || labels.length !== nodes.length || links.length !== nodes.length-1 || actions.some(a=>!['box','ellipse','circle','label','arrow','connector','reveal'].includes(a.type))) return plan;
    const center = a => a.type === 'box' ? {x:a.x+a.width/2,y:a.y+a.height/2} : {x:a.cx,y:a.cy};
    const nearest = (x,y) => [...nodes].sort((a,b)=>Math.hypot(center(a).x-x,center(a).y-y)-Math.hypot(center(b).x-x,center(b).y-y))[0];
    const pairs = labels.map(a=>[a,nearest(a.x+(a.text.length*(a.style.fontSize||20)*.25),a.y+(a.style.fontSize||20)*.5)]);
    if(new Set(pairs.map(p=>p[1])).size!==nodes.length) return plan;
    const edges=links.map(a=>[a,a.type==='connector'?nodes.find(n=>n.id===a.from_id):nearest(a.x1,a.y1),a.type==='connector'?nodes.find(n=>n.id===a.to_id):nearest(a.x2,a.y2)]);
    if(edges.some(([,a,b])=>!a||!b||a===b))return plan;
    const first=nodes.filter(n=>!edges.some(e=>e[2]===n));
    if(first.length!==1)return plan;
    const ordered=[first[0]];
    while(ordered.length<nodes.length){const next=edges.filter(e=>e[1]===ordered[ordered.length-1]);if(next.length!==1||ordered.includes(next[0][2]))return plan;ordered.push(next[0][2]);}
    const gap=18, h=Math.min(58,(380-gap*(nodes.length-1))/nodes.length), top=(420-(h*nodes.length+gap*(nodes.length-1)))/2;
    const width=Math.min(850,Math.max(180,...labels.map(a=>a.text.length*14+48)));
    ordered.forEach((n,i)=>{const y=top+i*(h+gap),cy=y+h/2;if(n.type==='box')Object.assign(n,{x:500-width/2,y,width,height:h});else if(n.type==='ellipse')Object.assign(n,{cx:500,cy,rx:width/2,ry:h/2});else Object.assign(n,{cx:500,cy,radius:h/2});});
    for(const [a,n] of pairs){const c=center(n);a.x=c.x;a.y=c.y;a.style={...a.style,layoutCentered:true,fontSize:Math.min(20,h*.55,(n.type==='circle'?h:width)*.8/Math.max(1,a.text.length*.65))};}
    for(const [a,from,to] of edges){if(a.type==='arrow'){const f=center(from),t=center(to);Object.assign(a,{x1:f.x,y1:f.y+h/2,x2:t.x,y2:t.y-h/2});}}
    const result={...plan,actions};layoutCache.set(plan,result);return result;
  }

  // Only a single directed ring with one unambiguous label per node.
  function cycleLayout(plan) {
    if (layoutCache.has(plan)) return layoutCache.get(plan);
    const actions=plan.actions.map(a=>({...a,style:{...a.style}}));
    const nodes=actions.filter(a=>['box','ellipse','circle'].includes(a.type));
    const labels=actions.filter(a=>a.type==='label'), links=actions.filter(a=>a.type==='connector');
    if(nodes.length<3||nodes.length>7||labels.length!==nodes.length||links.length!==nodes.length||actions.some(a=>!['box','ellipse','circle','label','connector','reveal'].includes(a.type)))return plan;
    const center=n=>n.type==='box'?{x:n.x+n.width/2,y:n.y+n.height/2}:{x:n.cx,y:n.cy};
    const pairs=labels.map(l=>[l,[...nodes].sort((a,b)=>Math.hypot(center(a).x-l.x,center(a).y-l.y)-Math.hypot(center(b).x-l.x,center(b).y-l.y))[0]]);
    if(new Set(pairs.map(p=>p[1])).size!==nodes.length)return plan;
    if(nodes.some(n=>links.filter(e=>e.from_id===n.id).length!==1||links.filter(e=>e.to_id===n.id).length!==1))return plan;
    const order=[nodes[0]];
    while(order.length<nodes.length){const e=links.find(e=>e.from_id===order.at(-1).id),n=nodes.find(n=>n.id===e.to_id);if(!n||order.includes(n))return plan;order.push(n);}
    if(links.find(e=>e.from_id===order.at(-1).id).to_id!==order[0].id)return plan;
    const w=150,h=48;
    order.forEach((n,i)=>{const angle=-Math.PI/2+2*Math.PI*i/order.length,x=500+330*Math.cos(angle),y=210+145*Math.sin(angle);if(n.type==='box')Object.assign(n,{x:x-w/2,y:y-h/2,width:w,height:h});else if(n.type==='ellipse')Object.assign(n,{cx:x,cy:y,rx:w/2,ry:h/2});else Object.assign(n,{cx:x,cy:y,radius:h/2});const l=pairs.find(p=>p[1]===n)[0];Object.assign(l,{x,y,style:{...l.style,layoutCentered:true,fontSize:Math.min(18,(n.type==='circle'?h:w)*.75/Math.max(1,l.text.length*.65))}});});
    const result={...plan,actions};layoutCache.set(plan,result);return result;
  }

  // Recover simple flowcharts expressed with coordinate arrows rather than IDs.
  // Never rearrange free-form illustrations, moving objects or ambiguous graphs.
  function coordinateFlowLayout(plan) {
    if (!Array.isArray(plan?.actions)) return plan;
    if (layoutCache.has(plan)) return layoutCache.get(plan);
    const actions=plan.actions.map(a=>({...a,style:{...a.style}}));
    const types=['box','ellipse','circle','polygon'];
    if(actions.some(a=>![...types,'label','arrow','reveal'].includes(a.type)))return plan;
    const nodes=actions.filter(a=>types.includes(a.type)), labels=actions.filter(a=>a.type==='label'), arrows=actions.filter(a=>a.type==='arrow');
    if(nodes.length<2||nodes.length>7||labels.length!==nodes.length||arrows.length<nodes.length-1)return plan;
    const bounds=n=>n.type==='box'?{x:n.x+n.width/2,y:n.y+n.height/2,w:n.width,h:n.height}:n.type==='polygon'?(()=>{const xs=n.points.map(p=>p[0]),ys=n.points.map(p=>p[1]);return {x:(Math.min(...xs)+Math.max(...xs))/2,y:(Math.min(...ys)+Math.max(...ys))/2,w:Math.max(...xs)-Math.min(...xs),h:Math.max(...ys)-Math.min(...ys)};})():{x:n.cx,y:n.cy,w:2*(n.rx??n.radius),h:2*(n.ry??n.radius)};
    const bs=new Map(nodes.map(n=>[n,bounds(n)]));
    if([...bs.values()].some(b=>![b.x,b.y,b.w,b.h].every(Number.isFinite)||b.w<=0||b.h<=0))return plan;
    const nearest=(x,y,exclude)=>{const ranked=nodes.filter(n=>n!==exclude).map(n=>{const b=bs.get(n);return {n,d:Math.hypot(Math.max(0,Math.abs(x-b.x)-b.w/2),Math.max(0,Math.abs(y-b.y)-b.h/2)),c:Math.hypot(x-b.x,y-b.y)};}).sort((a,b)=>a.d-b.d||a.c-b.c);return ranked[0]?.d<=45?ranked[0].n:null;};
    const pairs=labels.map(l=>[l,nearest(l.x,l.y)]);
    if(pairs.some(p=>!p[1])||new Set(pairs.map(p=>p[1])).size!==nodes.length)return plan;
    const edges=arrows.map(a=>[a,nearest(a.x1,a.y1),nearest(a.x2,a.y2)]);
    if(edges.some(([,a,b])=>!a||!b||a===b))return plan;
    const roots=nodes.filter(n=>!edges.some(e=>e[2]===n));if(roots.length!==1)return plan;
    const ranks=new Map([[roots[0],0]]),pending=new Set(nodes.filter(n=>n!==roots[0]));
    while(pending.size){let changed=false;for(const n of pending){const incoming=edges.filter(e=>e[2]===n);if(incoming.length&&incoming.every(e=>ranks.has(e[1]))){ranks.set(n,1+Math.max(...incoming.map(e=>ranks.get(e[1]))));pending.delete(n);changed=true;}}if(!changed)return plan;}
    const levels=1+Math.max(...ranks.values()),gap=24,h=Math.min(62,(380-gap*(levels-1))/levels);
    if(h<28)return plan;
    for(let r=0;r<levels;r++){
      const row=nodes.filter(n=>ranks.get(n)===r),slot=840/row.length;
      row.forEach((n,i)=>{const x=80+slot*(i+.5),y=210-(levels*h+(levels-1)*gap)/2+r*(h+gap)+h/2,w=Math.min(240,slot-32),old=bs.get(n),l=pairs.find(p=>p[1]===n)[0];
        if(n.type==='box')Object.assign(n,{x:x-w/2,y:y-h/2,width:w,height:h});
        else if(n.type==='ellipse')Object.assign(n,{cx:x,cy:y,rx:w/2,ry:h/2});
        else if(n.type==='circle')Object.assign(n,{cx:x,cy:y,radius:h/2});
        else n.points=n.points.map(p=>[x+(p[0]-old.x)*w/old.w,y+(p[1]-old.y)*h/old.h]);
        Object.assign(l,{x,y,style:{...l.style,layoutCentered:true,fontSize:Math.min(22,h*.45,(n.type==='circle'?h*.7:n.type==='polygon'?w*.42:w*.85)/Math.max(1,l.text.length*.65))}});
      });
    }
    const boundary=(n,t)=>{const b=bounds(n),dx=t.x-b.x,dy=t.y-b.y,rx=b.w/2,ry=b.h/2;let f;
      if(n.type==='polygon'){f=Infinity;for(let i=0;i<n.points.length;i++){const p=n.points[i],q=n.points[(i+1)%n.points.length],ex=q[0]-p[0],ey=q[1]-p[1],den=dx*ey-dy*ex;if(Math.abs(den)<1e-8)continue;const ax=p[0]-b.x,ay=p[1]-b.y,k=(ax*ey-ay*ex)/den,u=(ax*dy-ay*dx)/den;if(k>=0&&u>=0&&u<=1)f=Math.min(f,k);} }
      else f=['ellipse','circle'].includes(n.type)?1/Math.hypot(dx/rx,dy/ry):1/Math.max(Math.abs(dx)/rx,Math.abs(dy)/ry);
      if(!Number.isFinite(f))f=1/Math.max(Math.abs(dx)/rx,Math.abs(dy)/ry);return {x:b.x+dx*f,y:b.y+dy*f};};
    for(const [a,from,to] of edges){const p=boundary(from,bounds(to)),q=boundary(to,bounds(from));Object.assign(a,{x1:p.x,y1:p.y,x2:q.x,y2:q.y});}
    const result={...plan,actions};layoutCache.set(plan,result);return result;
  }

  // Layout only explicit, connected DAGs with unambiguous node labels.
  function graphLayout(plan) {
    if (plan?.layout === 'cycle_flowchart' && Array.isArray(plan.actions)) return cycleLayout(plan);
    if (!plan || plan.layout !== 'graph_flowchart') { const linear=layoutPlan(plan); return linear===plan?coordinateFlowLayout(plan):linear; }
    if (layoutCache.has(plan)) return layoutCache.get(plan);
    const actions=plan.actions.map(a=>({...a,style:{...a.style}}));
    const nodes=actions.filter(a=>['box','ellipse','circle','polygon'].includes(a.type));
    const labels=actions.filter(a=>a.type==='label');
    const links=actions.filter(a=>a.type==='connector');
    if(nodes.length<3||nodes.length>7||labels.length!==nodes.length||actions.some(a=>!['box','ellipse','circle','polygon','label','connector','reveal'].includes(a.type)))return coordinateFlowLayout(plan);
    const byId=new Map(nodes.map(n=>[n.id,n]));
    const center=n=>n.type==='box'?{x:n.x+n.width/2,y:n.y+n.height/2}:n.type==='polygon'?{x:n.points.reduce((s,p)=>s+p[0],0)/n.points.length,y:n.points.reduce((s,p)=>s+p[1],0)/n.points.length}:{x:n.cx,y:n.cy};
    const pairs=labels.map(l=>[l,[...nodes].sort((a,b)=>Math.hypot(center(a).x-l.x,center(a).y-l.y)-Math.hypot(center(b).x-l.x,center(b).y-l.y))[0]]);
    if(new Set(pairs.map(p=>p[1])).size!==nodes.length||links.some(l=>!byId.has(l.from_id)||!byId.has(l.to_id)))return plan;
    const roots=nodes.filter(n=>!links.some(l=>l.to_id===n.id));
    if(roots.length!==1)return plan;
    const ranks=new Map([[roots[0].id,0]]),pending=new Set(nodes.filter(n=>n!==roots[0]).map(n=>n.id));
    while(pending.size){let progress=false;for(const id of pending){const incoming=links.filter(l=>l.to_id===id);if(incoming.length&&incoming.every(l=>ranks.has(l.from_id))){ranks.set(id,1+Math.max(...incoming.map(l=>ranks.get(l.from_id))));pending.delete(id);progress=true;}}if(!progress)return plan;}
    const levels=1+Math.max(...ranks.values()),h=Math.min(64,Math.floor((380-20*(levels-1))/levels));
    if(h<30)return plan;
    for(let r=0;r<levels;r++){const row=nodes.filter(n=>ranks.get(n.id)===r),slot=900/row.length;row.forEach((n,i)=>{const x=50+slot*(i+.5),y=210-(levels*h+(levels-1)*20)/2+r*(h+20)+h/2,w=Math.min(240,slot-30);if(n.type==='box')Object.assign(n,{x:x-w/2,y:y-h/2,width:w,height:h});else if(n.type==='ellipse')Object.assign(n,{cx:x,cy:y,rx:w/2,ry:h/2});else if(n.type==='circle')Object.assign(n,{cx:x,cy:y,radius:h/2});else {const xs=n.points.map(p=>p[0]),ys=n.points.map(p=>p[1]),loX=Math.min(...xs),loY=Math.min(...ys),dx=Math.max(...xs)-loX,dy=Math.max(...ys)-loY;if(dx&&dy)n.points=n.points.map(p=>[x-w/2+(p[0]-loX)*w/dx,y-h/2+(p[1]-loY)*h/dy]);}const l=pairs.find(p=>p[1]===n)[0],c=center(n);Object.assign(l,{x:c.x,y:c.y,style:{...l.style,layoutCentered:true,fontSize:Math.min(18,h*.4,(n.type==='circle'?h:n.type==='polygon'?w*.5:w*.8)/Math.max(1,l.text.length*.65))}});});}
    const result={...plan,actions};layoutCache.set(plan,result);return result;
  }

  async function play(plan) {
    plan = graphLayout(plan);
    if (!window.EmoDoodle || !EmoDoodle.draw) {
      throw new Error("Initialize EmoDoodle before playing a plan");
    }

    if (!plan || !Array.isArray(plan.actions)) {
      throw new Error("A plan must contain an actions array");
    }

    if (plan.actions.length > MAX_ACTIONS) {
      throw new Error(`A plan may contain at most ${MAX_ACTIONS} actions`);
    }

    // Validate the action names and IDs before execution.
    const knownIds = new Set();

    for (const action of plan.actions) {
      if (!action || !ALLOWED_ACTIONS.has(action.type)) {
        throw new Error(`Unsupported action: ${action?.type}`);
      }

      const id = requireId(action.id);

      if (CREATION_TYPES.has(action.type)) {
        if (knownIds.has(id) || EmoDoodle.objects.has(id)) {
          throw new Error(`Duplicate object ID: ${id}`);
        }
        knownIds.add(id);
      } else if (!knownIds.has(id) && !EmoDoodle.objects.has(id)) {
        throw new Error(`Action refers to an object not yet created: ${id}`);
      }

      durationOf(action);
    }


for (const action of plan.actions) {
  await executeAction(action);
}

// Ensure every created object is revealed, even if the AI
// accidentally omitted its reveal action.
const revealedIds = new Set(
  plan.actions
    .filter(action => action.type === "reveal")
    .map(action => action.id)
);

for (const action of plan.actions) {
  if (
    CREATION_TYPES.has(action.type) &&
    !revealedIds.has(action.id) && EmoDoodle.objects.has(action.id)
  ) {
    await EmoDoodle.reveal(action.id, 0.5);
  }
}

return { success: true, actionsExecuted: plan.actions.length };

  }

  async function playStep(plan, step, signal) {
  plan = graphLayout(plan);
  if (!plan || !Array.isArray(plan.actions) || !step) {
    throw new Error("Invalid teaching step.");
  }

  const start = step.action_start;
  const end = step.action_end;

  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end < start ||
    end >= plan.actions.length
  ) {
    throw new Error("Invalid teaching-step action range.");
  }

  for (let i = start; i <= end; i++) {
    if (signal?.aborted) return;
    const action = plan.actions[i];
    await executeAction(action);
    if (signal?.aborted) return;
    if (CREATION_TYPES.has(action.type) && !plan.actions.slice(i+1).some(a => a.id === action.id && a.type === "reveal")) {
      await EmoDoodle.reveal(action.id, 0.4);
    }
  }
}

window.EmoDoodlePlanner = { play, playStep };
})();
