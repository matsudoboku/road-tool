// Each feature keeps its original DOM and project state. Only its grid slot changes.
const panes = (() => {
  const get=id=>document.getElementById(id);
  const main=document.querySelector('main'), body=document.body;
  const eligible=matchMedia('(min-width:744px) and (min-height:600px)');
  const tabs=[...document.querySelectorAll('.tab[data-tab]')];
  const visible=()=>tabs.filter(t=>!t.hidden);
  const ids=()=>visible().map(t=>t.dataset.tab);
  const current=()=>document.querySelector('.tab.active').dataset.tab;
  const slots=[get('paneA'),get('paneB')], divider=get('divider');
  const list=get('pairList'), save=get('pairSave');
  const key='roadPairs1';
  let pairs=safeParseJSON(localStorage.getItem(key),[]);
  if(!Array.isArray(pairs)) pairs=[];
  let pages=[], focus=0, ratio=50;
  const positions=new Map();
  const enabled=()=>pages.length===2;
  const title=id=>tabs.find(t=>t.dataset.tab===id)?.textContent;
  const vertical=()=>innerHeight>innerWidth;
  function resize(value) {
    divider.setAttribute("aria-valuemin","30");
    divider.setAttribute("aria-valuemax","70");
    ratio=Math.max(30,Math.min(70,Math.round(value)||50));
    main.style.setProperty('--ratio',ratio+'%');
    divider.setAttribute('aria-valuenow',ratio);
    divider.setAttribute('aria-orientation',vertical()?'horizontal':'vertical');
  }
  function favorites(){
    list.replaceChildren(new Option('★ お気に入り',''));
    pairs.forEach((pair,i)=>{
      if(!Array.isArray(pair?.pages)||pair.pages.length!==2||!pair.pages.every(id=>ids().includes(id)))return;
      list.add(new Option(pair.pages.map(title).join(' ＋ '),i));
    });
    list.hidden=list.length===1;
    const stored=pairs.some(p=>p?.pages?.join?.()===pages.join() && p.ratio===ratio);
    save.textContent=stored?'★ 解除':'☆ 保存';
  }
  function mark(index) {
    focus=index;
    slots.forEach((s,i)=>s.classList.toggle('selected',i===focus));
    tabs.forEach(t=>t.classList.toggle('active',t.dataset.tab===pages[focus]));
    roadNav.refresh();
  }
  function display(next,index) {
    const old=pages;
    if(old.includes('cross')&&!next.includes('cross'))vm_stopRecording();
    old.forEach(id=>{
      if(next.includes(id))return;
      positions.set(id,get(id).scrollTop);
      get(id).classList.remove('active');
      delete get(id).dataset.pane;
    });
    pages=next;
    pages.forEach((id,i)=>{
      const el=get(id);
      el.dataset.pane=String(i);
      el.classList.add('active');
      slots[i].replaceChildren(...visible().map(t=>new Option(t.textContent,t.dataset.tab)));
      slots[i].value=id;
      if(!old.includes(id)){
        preparePage(id);
        el.scrollTop=positions.get(id)||0;
      }
    });
    get('vm_recordFab').classList.toggle('is-hidden',!pages.includes('cross'));
    mark(index);
    favorites();
    splitCalc.refresh();
  }
  function start(next,percent=50){
    hideMobileNumericKeypad();
    if(!eligible.matches || ids().length<2)return;
    if(!enabled()){
      const id=current();
      if(!next){
        const first=id==='project' && ids().includes('point-tab')?'point-tab':id;
        const other=['curve','point-tab',...ids()].find(v=>v!==first && ids().includes(v));
        next=[first,other];
      }
      positions.set(id,main.scrollTop);
      if(id==='cross'&&!next.includes(id))vm_stopRecording();
      get(id).classList.remove('active');
      body.classList.add('paired');
      get('pairToggle').textContent='全画面';
    }
    resize(percent);
    display(next,0);
  }
  function exit(){
    if(!enabled())return;
    hideMobileNumericKeypad();
    const id=pages[focus];
    pages.forEach(v=>{
      positions.set(v,get(v).scrollTop);
      delete get(v).dataset.pane;
      get(v).classList.remove('active');
      get(v).scrollTop=0;
    });
    pages=[];
    body.classList.remove('paired');
    get('pairToggle').textContent='▥ 2画面';
    switchTab(id);
    main.scrollTop=positions.get(id)||0;
    history.replaceState({roadPage:id},'');
    favorites();
  }
  function change(id,index=focus){
    if(pages.includes(id)){
      mark(pages.indexOf(id));
      return;
    }
    if(!ids().includes(id))return;
    const next=pages.slice();
    next[index]=id;
    display(next,index);
  }
  function preferences(){
    get('pairToggle').hidden=ids().length<2;
    if(enabled()){
      if(!pages.every(id=>ids().includes(id))){
        mark(pages.indexOf('project')===1?1:0);
        exit();
      }else display(pages,focus);
    }
    favorites();
  }
  slots.forEach((s,i)=>s.onchange=()=>{
    if(pages.includes(s.value))display([...pages].reverse(),i);
    else change(s.value,i);
  });
  main.addEventListener('pointerdown',event=>{
    const pane=event.target.closest('[data-pane]');
    if(pane && +pane.dataset.pane!==focus) mark(+pane.dataset.pane);
  },true);
  main.addEventListener("focusin",e=>{
    const pane=e.target.closest("[data-pane]");
    if(pane && +pane.dataset.pane!==focus)mark(+pane.dataset.pane);
  });
  get('pairToggle').onclick=()=>enabled()?exit():start();
  get('pairSwap').onclick=()=>display([...pages].reverse(),1-focus);
  save.onclick=()=>{
    const index=pairs.findIndex(p=>p?.pages?.join?.()===pages.join());
    const next=pairs.slice();
    if(index>=0)next.splice(index,1);
    if(index<0 || pairs[index].ratio!==ratio)next.push({pages:[...pages],ratio});
    try {localStorage.setItem(key,JSON.stringify(next));}
    catch {alert('お気に入りを保存できませんでした');return;}
    pairs=next;
    favorites();
  };
  list.onchange=()=>{
    const pair=pairs[list.value];
    if(pair)start([...pair.pages],pair.ratio);
  };
  divider.onpointerdown=e=>divider.setPointerCapture(e.pointerId);
  divider.onpointermove=e=>{
    if(!divider.hasPointerCapture(e.pointerId))return;
    const rect=main.getBoundingClientRect();
    resize(100*(vertical()?(e.clientY-rect.top)/rect.height:(e.clientX-rect.left)/rect.width));
  };
  divider.onpointerup=favorites;
  divider.onkeydown=e=>{
    if(!e.key.startsWith('Arrow'))return;
    e.preventDefault();
    resize(ratio+(['ArrowRight','ArrowDown'].includes(e.key)?5:-5));
    favorites();
  };
  const grip=get('calcGrip'), calc=get('calc');
  let drag;
  grip.addEventListener('pointerdown',e=>{
    if(!enabled())return;
    const b=calc.getBoundingClientRect();
    drag=[e.clientX-b.left,e.clientY-b.top];
  });
  grip.addEventListener('pointermove',e=>{
    if(!enabled() || !drag || !grip.hasPointerCapture(e.pointerId))return;
    const x=Math.min(innerWidth-calc.offsetWidth,Math.max(0,e.clientX-drag[0]));
    const y=Math.min(innerHeight-get('dock').offsetHeight-calc.offsetHeight,Math.max(56,e.clientY-drag[1]));
    calc.style.setProperty('--float-x',x+'px');
    calc.style.setProperty('--float-y',y+'px');
    calc.style.setProperty('--float-bottom','auto');
  });
  window.addEventListener('resize',()=>{
    calc.style.removeProperty('--float-x');
    calc.style.removeProperty('--float-y');
    calc.style.removeProperty('--float-bottom');
    if(!eligible.matches)exit();
    else if(enabled())resize(ratio);
  });
  function pointsChanged(){
    if(pages.includes('plan'))renderPlan();
    if(pages.includes('stations'))refreshStationForm();
  }
  function curvesChanged(){
    if(pages.includes("point-tab") && !get("pointCurveInfo").classList.contains("is-hidden")) renderCurveCards(get("pointCurveInfo"),registeredCurves());
    if(pages.includes('plan'))renderPlan();
    if(pages.includes('stations'))refreshStationForm();
    if(pages.includes('log'))updateLogTab();
  }
  return {get enabled(){return enabled();},change,exit,preferences,pointsChanged,curvesChanged};
})();
