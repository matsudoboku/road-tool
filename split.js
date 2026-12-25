// Calculator stays outside the tab containers so changing tabs keeps the expression.
const splitCalc = (() => {
  const get = id => document.getElementById(id);
  const panel=get('calc'), body=document.body, take=get('takeNumber');
  const grip=get('calcGrip'), log=get('pastRows'), historyDialog=get('calcHistory');
  const resume=get('resumeCalc'), cards=get('calcCurves');
  let picking=false;
  function refresh() {

    if (get('curve').classList.contains('active')) {
      const logs=registeredCurves();
      cards.replaceChildren();
      if (logs.length) renderCurveCards(cards,logs);
    }
  }
  function sizeFormula() {
    if (!formula.clientWidth) return;
    for (const [el,max] of [[formula,21],[answer,30]]) {
      let size=max;
      el.style.fontSize=size+"px";
      while (size>16 && el.scrollWidth>el.clientWidth+1) {
        el.style.fontSize=(--size)+"px";
      }
    }
    if (formula.selectionEnd===formula.value.length) formula.scrollLeft=formula.scrollWidth;
  }
  new MutationObserver(sizeFormula).observe(answer,{childList:true});
  new ResizeObserver(sizeFormula).observe(panel);
  formula.addEventListener("input",sizeFormula);
  panel.addEventListener("click",sizeFormula);
  window.addEventListener("resize",sizeFormula);
  function setPick(on) {
    picking=on;
    body.classList.toggle('taking-value',on);
    take.setAttribute('aria-pressed',String(on));
    take.textContent='数値取込 '+(on?'ON':'OFF');
    if (!on) document.querySelector('.taken-number')?.classList.remove('taken-number');
    refresh();
  }
  function open() {
    hideMobileNumericKeypad();
    resume.hidden=true;
    panel.classList.add('modal-mode');
    body.classList.add('split-open');
    setPick(true);
    sizeFormula();
  }
  function close() {
    panel.classList.remove('modal-mode');
    body.classList.remove('split-open');
    setPick(false);
    resume.hidden=true;
  }
  function fold() {
    close();
    resume.hidden=false;
  }
  resume.onclick=open;
  get('foldCalc').onclick=fold;
  take.onclick=()=>setPick(!picking);
  get('fnKeys').onclick=e=>{
    const shown=panel.classList.toggle('functions');
    e.currentTarget.setAttribute('aria-expanded',String(shown));
    if (shown) panel.scrollTop=0;
  };
  get('pastKeys').onclick=()=>historyDialog.showModal();
  function remember(expr,value) {
    const entry=document.createElement('button');
    const display=expr.replaceAll('*','×').replaceAll('/','÷').replaceAll('-','−');
    entry.textContent=display+' = '+value;
    entry.onclick=()=>{
      historyDialog.close();
      formula.value=display;
      sizeFormula();
      formula.setSelectionRange(display.length,display.length);
      lastAnswer=value;
      answer.textContent='= '+value;
      answer.classList.toggle('long-answer',value.length>10);
      calcNotice.textContent='';
    };
    log.prepend(entry);
    if (log.children.length>30) log.lastChild.remove();
  }
  // Prevent a tap on a measurement from opening the input keypad.
  const selector='#pointTable .mid-input, [data-take], #stationForm input[inputmode=decimal], #curveResult td:not(:first-child), #stationOutput td:nth-child(2), #stationOutput td:nth-child(3), #curve #r';
  const main=document.querySelector('main');
  main.addEventListener('pointerdown',e=>{
    if (e.target.closest(".value-copy")) return;
    if(picking && e.target.matches(selector)) e.preventDefault();
  },true);
  main.addEventListener('click',e=>{
    if (e.target.closest(".value-copy")) return;
    const cell=e.target.closest(selector);
    if(!picking || !cell || cell.querySelector('input'))return;
    e.preventDefault();
    e.stopPropagation();
    const raw=(cell.dataset.take ?? cell.value ?? cell.textContent).trim();
    const value=raw.match(/\(([\d.]+)\)$/)?.[1] ?? raw;
    if(!/^-?(?:\d+\.?\d*|\.\d+)$/.test(value)){
      calcNotice.textContent='数値を選んでください';
      return;
    }
    const before=formula.value.slice(0,formula.selectionStart);
    if (!answer.textContent && /[\d.π)s]$/.test(before) && formula.selectionStart===formula.selectionEnd){
      calcNotice.textContent='先に演算記号を押してください';
      return;
    }
    document.querySelector('.taken-number')?.classList.remove('taken-number');
    cell.classList.add('taken-number');
    appendCalc(value.startsWith('-')?'('+value+')':value);
    sizeFormula();
  },true);
  function height(px) {
    body.style.setProperty('--calc-height',Math.round(Math.min(innerHeight-260,Math.max(210,px)))+'px');
  }
  grip.onpointerdown=e=>{e.preventDefault();grip.setPointerCapture(e.pointerId);};
  grip.onpointermove=e=>{
    if(!body.classList.contains('paired') && grip.hasPointerCapture(e.pointerId)) height(panel.getBoundingClientRect().bottom-e.clientY+8);
  };
  grip.onkeydown=e=>{
    if (['ArrowUp','ArrowDown'].includes(e.key)) {
      e.preventDefault();
      height(panel.offsetHeight+(e.key==='ArrowUp'?30:-30));
    }
  };
  return {open,close,fold,remember,refresh};
})();
function openCalcModal(){splitCalc.open();}
function closeCalcModal(){splitCalc.close();}

function addValueCopy(cell,label,value) {
  if (value==null || value==='—' || value==='') return;
  const button=document.createElement('button');
  button.type='button';
  button.className='value-copy';
  button.title=label+'をコピー';
  button.setAttribute('aria-label',button.title);
  button.innerHTML='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M5 16H3V3H16V5"/></svg>';
  button.onclick=async event=>{
    event.stopPropagation();
    const status=document.getElementById('copyNotice');
    try {
      await navigator.clipboard.writeText(String(value));
      status.textContent=label+'　'+value+' をコピーしました';
    } catch {
      status.textContent='コピーできませんでした。ブラウザの権限をご確認ください';
    }
    status.hidden=false;
    clearTimeout(addValueCopy.timer);
    addValueCopy.timer=setTimeout(()=>status.hidden=true,1900);
  };
  cell.append(button);
}
function addCurveCopies() {
  const table=document.querySelector('#curveResult .log-curve-table');
  for (const row of Array.from(table.rows).slice(1)) {
    for (const cell of Array.from(row.cells).slice(1)) {
      const raw=cell.textContent.trim();
      const value=cell.cellIndex===1 ? raw.match(/\(([^()]*)\)$/)?.[1] : raw;
      addValueCopy(cell,table.rows[0].cells[cell.cellIndex].textContent,value);
    }
  }
  const ia=document.querySelector('#curveResult .curve-result-table-summary tr:last-child td');
  addValueCopy(ia,'IA',ia.textContent);
}
