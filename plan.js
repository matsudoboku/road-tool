// 起点で上向き。画面座標で右回りを正とする。
function roadPosition(start, distance, curvature = 0) {
  const angle = distance * curvature;
  const chord = angle ? 2 * Math.sin(angle / 2) / curvature : distance;
  return {x:start.x + chord * Math.sin(start.a + angle/2),
          y:start.y - chord * Math.cos(start.a + angle/2), a:start.a + angle};
}

function roadSegments(first, last, curves) {
  let pos = {x:0,y:0,a:0}, at = first;
  const parts = [];
  function add(end, curve) {
    if (end <= at) return;
    const k = curve ? curve.side / curve.radius : 0;
    parts.push({start:at,end,pos,k,curve});
    pos = roadPosition(pos,end-at,k);
    at = end;
  }
  for (const c of curves) {
    if (!(c.radius > 0 && c.length > 0 && c.length < Math.PI*c.radius &&
          c.start >= at - 1e-8 && c.start+c.length <= last+1e-8)) {
      throw Error(c.name + " の半径・範囲・曲線の重なりを確認してください。");
    }
    add(c.start);
    add(c.start+c.length,c);
  }
  add(last);
  return parts;
}

if (typeof module !== "undefined") module.exports = {roadPosition,roadSegments};

const renderPlan = typeof document === "undefined" ? null : (() => {
  const el = id => document.getElementById(id);
  const view = el("planView"), ctx = view.getContext("2d"), select = el("planPoint");
  const hint = el("planHint"), config = el("planConfig");
  const left = "#007a74", right = "#b74312";
  let anchor=null, incomplete=false;
  let rows=[], parts=[], hits=[], selected=0, map=false, zoom=1, dx=0, dy=0, invalid=false;
  const label = r => r.point || r.note || "測点"+(r.index+1);
  const sideText = c => c.side < 0 ? "L・左" : "R・右";
  const color = c => !c ? "#355779" : c.side < 0 ? left : right;
  const pointers = new Map();

  function load() {
    const project = getActiveProject();
    rows = (project?.points || []).map((row,index)=>({...row,index,d:Number(cleanDistance(row.tsuikyo))}))
      .filter(r=>cleanDistance(r.tsuikyo) && Number.isFinite(r.d)).sort((a,b)=>a.d-b.d);
    selected = 0;
    anchor=null;
    select.replaceChildren();
    rows.forEach((r,i)=>select.add(new Option(label(r)+"　"+r.d+" m",i)));
    const links = el("planLinks");
    links.replaceChildren();
    const logs = project ? registeredCurves() : [];
    const options = logs.map((log,i)=>{
      const name = "IP"+(ipName(log)||"（登録"+(i+1)+"）");
      const radius = Number(log.r), length = Number(completeCurve(log).cl);
      const key = JSON.stringify([i,name,radius,length]);
      const saved = project.planLinks?.[key];
      const box = document.createElement("div"), title = document.createElement("strong");
      title.textContent = name+"　R="+radius+"　CL="+length+" m";
      const bc = document.createElement("select"), side = document.createElement("select");
      bc.setAttribute("aria-label",name+" BC");
      side.setAttribute("aria-label",name+" 曲がり方向");
      bc.add(new Option("BCを選択",""));
      rows.forEach(r=>bc.add(new Option(label(r)+" "+r.d,String(r.d))));
      side.add(new Option("方向未設定",""));
      side.add(new Option("L・左カーブ","-1"));
      side.add(new Option("R・右カーブ","1"));
      if (saved) {
        bc.value=saved.bc;
        if (bc.selectedIndex<0) bc.selectedIndex=0;
        side.value=saved.side;
      }
      box.append(title,bc,side);
      links.append(box);
      bc.onchange=side.onchange=()=>{
        project.planLinks ??= {};
        project.planLinks[key]={bc:bc.value,side:side.value};
        build();
        try { save(); } catch { hint.textContent="曲線設定を保存できませんでした。"; }
      };
      return {name,radius,length,bc,side};
    });
    if (!logs.length) links.textContent="道路曲線タブで曲線を登録してください。";
    function build() {
      const curves = options.filter(o=>o.bc.value && o.side.value)
        .map(o=>({...o,start:+o.bc.value,side:+o.side.value})).sort((a,b)=>a.start-b.start);
      parts=[];
      invalid=false;
      incomplete=curves.length<logs.length || (!logs.length && rows.some(r=>/BC|MC|EC/i.test(label(r))));
      hint.textContent = !rows.length ? "測点タブで追距を入力してください。" :
        incomplete ? "未設定の曲線は直線扱いです。曲線設定でBCと左右を選択してください。" :
        "起点 → 終点　緑 L・左 ／ 橙 R・右　単位 m";
      if (rows.length) {
        try { parts=roadSegments(rows[0].d,rows.at(-1).d,curves); }
        catch(e) { invalid=true; hint.textContent=e.message; }
      }
      reset();
    }
    build();
  }

  function reset() {
    zoom=1; dx=dy=0;
    el("lineMode").setAttribute("aria-pressed",String(!map));
    el("mapMode").setAttribute("aria-pressed",String(map));
    draw();
  }
  function draw() {
    const w=view.clientWidth,h=view.clientHeight, ratio=window.devicePixelRatio||1;
    if (!w || !h) return;
    view.width=w*ratio; view.height=h*ratio;
    ctx.scale(ratio,ratio);
    hits=[];
    el("planEdit").hidden=!rows.length;
    el("planInfo").textContent="";
    el("planMeasure").hidden=!rows.length;
    el("planMeasure").textContent=anchor===null?"ここから距離を測る":"計測を終了";
    const result=el("planDistance");
    result.textContent="";
    if (!rows.length) return;
    const row=rows[selected];
    select.selectedIndex=selected;
    const active=parts.filter(p=>p.curve && p.start<=row.d && row.d<=p.end);
    el("planInfo").textContent="単距 "+(selected ? +(row.d-rows[selected-1].d).toFixed(6) : "—")+
      "　追距 "+row.d+" m　"+active.map(({curve:c})=>c.name+" "+sideText(c)+" 半径 "+c.radius+" m　曲線長 "+c.length+" m").join(" / ");
    function world(d) {
      const p=parts.find(p=>d<=p.end+1e-8)||parts.at(-1);
      return p ? roadPosition(p.pos,d-p.start,p.k) : {x:0,y:0};
    }
    if(anchor!==null) {
      const from=rows[anchor];
      const start=world(from.d), end=world(row.d);
      const chord=Math.hypot(end.x-start.x,end.y-start.y);
      result.textContent=anchor===selected ? label(from)+" から測る相手をタップ、または一覧で選択" :
        label(from)+" → "+label(row)+"　道なり "+Number(Math.abs(row.d-from.d).toFixed(6))+
        " m　平面直線 "+(invalid||incomplete?"（曲線設定を確認）":Number(chord.toFixed(3))+" m");
    }
    if (map && invalid) return;
    const samples=parts.map(p=> {
      const n=p.k ? 72 : 1;
      return Array.from({length:n+1},(_,i)=>roadPosition(p.pos,(p.end-p.start)*i/n,p.k));
    });
    const all=samples.flat(), xs=all.map(p=>p.x), ys=all.map(p=>p.y);
    const xmin=Math.min(0,...xs), xmax=Math.max(0,...xs), ymin=Math.min(0,...ys), ymax=Math.max(0,...ys);
    const scale=Math.min((w-150)/(xmax-xmin||0.001),(h-86)/(ymax-ymin||0.001))*zoom;
    const screen=p=>[w/2+dx+(p.x-(xmin+xmax)/2)*scale,h/2+dy+(p.y-(ymin+ymax)/2)*scale];
    const line=d=>[w*.43+dx,h/2+dy-((d-rows[0].d)/(rows.at(-1).d-rows[0].d||1)-.5)*(h-86)*zoom];
    function position(d) {
      if (!map) return line(d);
      return screen(world(d));
    }
    function stroke(points,ink,width) {
      ctx.beginPath();
      points.forEach(([x,y])=>ctx.lineTo(x,y));
      ctx.strokeStyle=ink; ctx.lineWidth=width; ctx.stroke();
    }
    function text(str,x,y,ink,align="left") {
      ctx.font="bold 13px sans-serif";ctx.textAlign=align;
      ctx.lineWidth=4;ctx.strokeStyle="#f7fbff";ctx.strokeText(str,x,y);
      ctx.fillStyle=ink;ctx.fillText(str,x,y);
    }
    for(let x=dx%24;x<w;x+=24) stroke([[x,0],[x,h]],"#dfebf4",1);
    for(let y=dy%24;y<h;y+=24) stroke([[0,y],[w,y]],"#dfebf4",1);
    if (!map) stroke([line(rows[0].d),line(rows.at(-1).d)],color(),3);
    parts.forEach((p,i)=>{
      const c=p.curve, ink=color(c);
      const path=map?samples[i].map(screen):[line(p.start),line(p.end)];
      stroke(path,ink,c?6:3);
      if (!c) return;
      const [x,y]=position((p.start+p.end)/2);
      if (map) {
        const ip=screen(roadPosition(p.pos,c.radius*Math.tan(c.length/c.radius/2)));
        ctx.setLineDash([4,3]);stroke([path[0],ip,path.at(-1)],ink,1.5);ctx.setLineDash([]);
        ctx.fillStyle=ink;ctx.fillRect(ip[0]-3,ip[1]-3,6,6);
      }
      text(c.name,x-14,y-12,ink,"right");
      text(sideText(c),x-14,y+4,ink,"right");
      text("R="+c.radius,x-14,y+20,ink,"right");
    });
    if(anchor!==null) {
      const a=position(rows[anchor].d);
      if(map && !incomplete) {
        ctx.setLineDash([6,4]);stroke([a,position(row.d)],"#8140b7",2);ctx.setLineDash([]);
      }
      ctx.beginPath();ctx.arc(...a,10,0,Math.PI*2);ctx.strokeStyle="#8140b7";ctx.lineWidth=3;ctx.stroke();
    }
    const labels=[];
    const order=rows.map((r,i)=>i).filter(i=>i!==selected);
    order.unshift(selected);
    for(const i of order) {
      const r=rows[i], [x,y]=position(r.d);
      if(y<0||y>h||x<0||x>w) continue;
      hits.push({x,y,i});
      const ink=i===selected?"#154ee1":"#203d5c";
      ctx.beginPath();ctx.arc(x,y,i===selected?7:4,0,Math.PI*2);ctx.fillStyle=ink;ctx.fill();
      if(labels.some(v=>Math.abs(v-y)<18)) continue;
      labels.push(y);
      text(label(r)+"  "+r.d,x+12,y+5,ink);
    }
    const [x,y]=position(rows[0].d);
    text("↑ 進行方向",x,y+24,color(),"center");
    text(map?"相対平面図":"模式図（追距順）",10,18,color());
  }
  el("planMeasure").onclick=()=>{anchor=anchor===null?selected:null;draw();};
  el("lineMode").onclick=()=>{map=false;reset();};
  el("mapMode").onclick=()=>{map=true;reset();};
  el("fitPlan").onclick=reset;
  function magnify(f,x=0,y=0) {
    const next=Math.min(128,Math.max(0.5,zoom*f));
    dx=x+(dx-x)*next/zoom;dy=y+(dy-y)*next/zoom;zoom=next;draw();
  }
  el("morePlan").onclick=()=>magnify(1.5);
  el("lessPlan").onclick=()=>magnify(1/1.5);
  select.onchange=()=>{selected=select.selectedIndex;reset();};
  el("planEdit").onclick=()=>{
    const index=rows[selected].index;
    switchTab("point-tab");
    const input=document.querySelector("#pointTable tbody").rows[index]?.querySelector("input");
    input?.focus();input?.scrollIntoView({block:"center"});
  };
  let tap;
  view.onpointerdown=e=>{
    view.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId,e);
    tap=pointers.size===1?e:null;
  };
  view.onpointermove=e=>{
    const old=pointers.get(e.pointerId);
    if(!old)return;
    const other=[...pointers.values()].find(p=>p.pointerId!==e.pointerId);
    pointers.set(e.pointerId,e);
    if(other) {
      const dist=p=>Math.hypot(p.clientX-other.clientX,p.clientY-other.clientY);
      const b=view.getBoundingClientRect();
      magnify(dist(e)/Math.max(1,dist(old)),other.clientX-b.left-b.width/2,other.clientY-b.top-b.height/2);
    } else {
      if(tap && Math.hypot(e.clientX-tap.clientX,e.clientY-tap.clientY)>5)tap=null;
      dx+=e.clientX-old.clientX;dy+=e.clientY-old.clientY;draw();
    }
  };
  view.onpointercancel=e=>{tap=null;pointers.delete(e.pointerId);};
  view.onpointerup=e=>{
    pointers.delete(e.pointerId);
    if(!tap)return;
    const dist=p=>Math.hypot(p.x-e.offsetX,p.y-e.offsetY);
    const hit=hits.sort((a,b)=>dist(a)-dist(b))[0];
    if(hit && dist(hit)<24){selected=hit.i;draw();}
    tap=null;
  };
  new ResizeObserver(draw).observe(view);
  return load;
})();
