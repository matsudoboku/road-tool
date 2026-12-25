// Tablet numeric pad. Coordinates are fractions of the available travel range.
const fieldPad = (() => {
  const get=id=>document.getElementById(id);
  const root=get('mobileNumericKeypad'), tags=get('fieldTags');
  const screen=get('fieldValue'), body=document.body;
  const tablet=matchMedia('(min-width:744px) and (min-height:600px)');
  const active=()=>body.classList.contains('field-open');
  const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
  const storageKey='tabletPad1';
  let prefs={x:1,y:1,width:356}, target=null;
  try {
    const stored=JSON.parse(localStorage.getItem(storageKey));
    if(stored && Object.keys(prefs).every(k=>Number.isFinite(stored[k])))prefs=stored;
  }catch{}
  function layout(){
    if(!active())return;
    const width=clamp(prefs.width,284,Math.min(innerWidth-24,510));
    root.style.setProperty('--pad-w',width+'px');
    root.style.setProperty('--pad-key',clamp(width*.16,44,(innerHeight-318)/4)+'px');
    const bottom=get('dock').offsetHeight+10;
    const availableX=innerWidth-root.offsetWidth-20;
    const availableY=Math.max(0,innerHeight-root.offsetHeight-bottom-60);
    let x=10+clamp(prefs.x,0,1)*availableX;
    let y=60+clamp(prefs.y,0,1)*availableY;
    // Temporarily avoid the focused cell after a rotation or a pane change.
    if(body.classList.contains('paired') && !root.querySelector(':active')){
      const r=target.getBoundingClientRect();
      if(r.bottom>y && r.top<y+root.offsetHeight && r.left<x+root.offsetWidth && r.right>x){
        if(r.right+8<=10+availableX)x=10+availableX;
        else if(r.left>=root.offsetWidth+18)x=10;
        else if(r.top>=root.offsetHeight+68)y=60;
        else if(r.bottom+8<=60+availableY)y=60+availableY;
      }
    }
    root.style.setProperty('--pad-x',x+'px');
    root.style.setProperty('--pad-y',y+'px');
    root.style.setProperty('--pad-max',innerHeight-bottom-60+'px');
    const left=prefs.x<.5;
    body.classList.toggle('field-left',left);
    body.style.setProperty('--field-space',width+20+'px');
  }
  function render(){
    if(!target)return;
    screen.textContent=target.value||'0';
    screen.scrollLeft=screen.scrollWidth;
  }
  function hide(){
    target?.classList.remove('field-current');
    target=null;
    body.classList.remove('field-open','field-left');
  }
  function show(input){
    hide();
    if(!tablet.matches || !isMobileNumericTarget(input))return;
    target=input;
    const row=input.closest('tr'), cell=input.closest('td');
    const title=input.closest('table')?.tHead?.rows[0]?.cells[cell?.cellIndex]?.textContent;
    get('fieldName').textContent=(row ? (row.sectionRowIndex+1)+'行　':'')+(title||'入力');
    tags.hidden=!row?.querySelector('.remark-input');
    input.classList.add('field-current');
    body.classList.add('field-open');
    layout();
    render();
  }
  function reveal(){
    if(!target)return;
    if(!target.isConnected || !target.getClientRects().length){hideMobileNumericKeypad();return;}
    target.scrollIntoView({block:'nearest',inline:'nearest'});
    layout();
    const rect=target.getBoundingClientRect(), pad=root.getBoundingClientRect();
    if(rect.bottom>pad.top && rect.top<pad.bottom && rect.left<pad.right && rect.right>pad.left){
      const scroller=target.closest('[data-pane]')||document.querySelector('main');
      scroller.scrollTop+=rect.bottom-pad.top+14;
    }
  }
  for(const text of ['道路端','側溝','法肩','法尻','境界','As','Co']){
    const b=document.createElement('button');
    b.type='button';
    b.textContent=text;
    b.onpointerdown=e=>e.preventDefault();
    b.onclick=()=>{
      const remark=target?.closest('tr')?.querySelector('.remark-input');
      if(!remark)return;
      if(!remark.value.split(/\s+/).includes(text)){
        remark.value=[remark.value,text].filter(Boolean).join(' ');
        remark.dispatchEvent(new Event('input',{bubbles:true}));
      }
      b.animate([{background:'#64ddc2'},{background:'#e3f0ff'}],350);
    };
    tags.append(b);
  }
  document.addEventListener('input',e=>{if(e.target===target)render();});
  function persist(){
    try{localStorage.setItem(storageKey,JSON.stringify(prefs));}catch{}
  }
  get('fieldScale').querySelectorAll('button').forEach((b,i)=>{
    b.onpointerdown=e=>e.preventDefault();
    b.onclick=()=>{
      prefs.width=clamp(root.offsetWidth+(i?32:-32),284,510);
      layout();
      persist();
      reveal();
    };
  });
  for(const handle of [get('fieldGrip'),get('fieldResize')]){
    let origin;
    handle.onpointerdown=e=>{
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      origin={x:e.clientX,y:e.clientY,rect:root.getBoundingClientRect()};
    };
    handle.onpointermove=e=>{
      if(!origin||!handle.hasPointerCapture(e.pointerId))return;
      const r=origin.rect, dx=e.clientX-origin.x, dy=e.clientY-origin.y;
      if(handle.id==='fieldGrip'){
        prefs.x=clamp((r.left+dx-10)/Math.max(1,innerWidth-r.width-20),0,1);
        prefs.y=clamp((r.top+dy-60)/Math.max(1,innerHeight-r.height-get('dock').offsetHeight-70),0,1);
      }else{
        prefs.width=clamp(r.width+(Math.abs(dx)>Math.abs(dy)?dx:dy),284,510);
      }
      layout();
    };
    handle.onlostpointercapture=()=>{
      origin=null;
      persist();
      reveal();
    };
  }
  window.addEventListener('resize',()=>{
    if(mobileKeypadTarget)show(mobileKeypadTarget);
    if(active())requestAnimationFrame(reveal);
  });
  new ResizeObserver(layout).observe(root);
  return {active,show,hide,reveal,tablet};
})();
