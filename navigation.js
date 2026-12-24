const roadNav = (() => {
  const get = id => document.getElementById(id);
  const tabs = [...document.querySelectorAll('.tab[data-tab]')];
  const main = document.querySelector('.main-content');
  const sheet = get('menuSheet'), items = get('menuItems'), dock = get('dock');
  const key = 'roadDock1';
  const defaults = ['point-tab','plan','cross','long'];
  const names = {cross:'横断',long:'縦断',stations:'IP間',pavement:'舗装',disclaimer:'情報'};
  const icons = {
    project:'M3 7H21V20H3Z M8 7V4H16V7 M3 12H21',
    'point-tab':'M12 22Q-3 4 12 2Q27 4 12 22Z M12 8a2 2 0 1 1-.01 0',
    plan:'M3 18H15Q22 18 20 12T10 10T4 4',
    cross:'M2 7H6L10 17H15L19 7H22',long:'M2 19L9 10L13 14L22 4',
    curve:'M2 19Q12 -10 22 19',stations:'M2 19L12 4L22 19Z M2 19L14 13',
    pavement:'M2 8L12 3L22 8L12 13Z M2 12L12 17L22 12 M2 16L12 21L22 16',
    heron:'M2 20L10 4L22 20Z M10 4V20',vcurve:'M2 18C16 18 8 6 22 6',
    drawing:'M3 21L5 14L17 2L22 7L10 19Z M14 5L19 10',
    memo:'M5 3H19V21H5Z M8 8H16 M8 12H16 M8 16H13',
    log:'M4 21V12H8V21Z M11 21V4H15V21Z M18 21V9H22V21Z',
    'todo-tab':'M2 7L5 10L9 4 M12 7H22 M2 16L5 19L9 13 M12 16H22',
    disclaimer:'M12 2a10 10 0 1 0 .01 0 M12 11V17 M12 7V8',
    all:'M3 3H21V21H3Z M9 3V21 M15 3V21 M3 9H21 M3 15H21'
  };
  const positions = new Map();
  let previous, selection=[], favorites;
  try { favorites=JSON.parse(localStorage.getItem(key)); } catch {}
  if(!Array.isArray(favorites)) favorites=defaults;
  const visible = () => tabs.filter(t=>!t.hidden);
  const active = () => tabs.find(t=>t.classList.contains('active'));
  const pinned = () => [...new Set([...favorites,...defaults,...visible().map(t=>t.dataset.tab)])]
    .map(id=>visible().find(t=>t.dataset.tab===id)).filter(Boolean).slice(0,4);
  // Keep browser Back inside the current app session. At the root allow
  // a second Back to leave, without trapping the user in the app.
  let replay=false, ready=false;
  const standalone=matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  function record(id,method='pushState') {
    history[method]({roadPage:id},'');
  }
  function start() {
    const initial=visible().find(t=>t.dataset.tab===history.state?.roadPage);
    const id=initial?.dataset.tab || 'project';
    record(id,'replaceState');
    switchTab(id);
    ready=true;
    if(standalone && id==='project'){
      document.addEventListener('pointerdown',()=>{
        if(active()?.dataset.tab==='project' && !history.state?.guard){
          history.pushState({roadPage:'project',guard:true},'');
        }
      },{once:true,capture:true});
    }
  }
  function closeLayer() {
    const modal=document.querySelector('dialog[open]');
    if(modal) modal.close();
    else if(get('calc').classList.contains('modal-mode')) closeCalcModal();
    else if(document.body.classList.contains('mobile-keypad-visible')) {
      hideMobileNumericKeypad();
      document.activeElement?.blur();
    } else if(get('quickMemoPanel').classList.contains('is-open')) toggleQuickMemo(false);
    else if(!get('projectSearchBar').classList.contains('is-hidden')) toggleProjectSearch();
    else if(panes.enabled) panes.exit();
    else return false;
    return true;
  }
  window.addEventListener('popstate',event=>{
    if(!ready || !event.state?.roadPage)return;
    const current=active()?.dataset.tab;
    if(closeLayer() || (vm_session && !confirm('連続録音を停止して戻りますか？'))){
      record(active()?.dataset.tab || current);
      return;
    }
    const target=visible().find(t=>t.dataset.tab===event.state.roadPage)?.dataset.tab || 'project';
    if(current===target){
      if(standalone && target==='project'){
        const toast=get('exitHint');
        toast.hidden=false;
        setTimeout(()=>toast.hidden=true,3000);
      }
      return;
    }
    replay=true;
    try { switchTab(target); } finally { replay=false; }
  });
  function leave(id) {
    const current=active();
    if(!current)return;
    positions.set(current,main.scrollTop);
    if(current.dataset.tab!==id) {
      previous=current;
      if(ready && !replay) record(id);
      get('exitHint').hidden=true;
    }
  }
  function button(tab,short,action) {
    const b=document.createElement('button');
    const id=tab?.dataset.tab || 'all';
    b.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+icons[id]+'"/></svg>';
    b.append(tab ? (short && names[id])||tab.textContent : '一覧');
    b.onclick=action;
    return b;
  }
  function go(t) {
    if(sheet.open)sheet.close();
    if(active()!==t)switchTab(t.dataset.tab);
  }
  function refresh(restore=false) {
    const current=active(), back=get('lastPage');
    get('pageName').textContent=current?.textContent;
    back.hidden=!previous || previous.hidden;
    back.textContent='← '+(previous?.textContent||'')+'に戻る';
    back.onclick=()=>go(previous);
    dock.replaceChildren();
    for(const t of pinned()){
      const b=button(t,true,()=>go(t));
      if(t===current)b.setAttribute('aria-current','page');
      dock.append(b);
    }
    dock.append(button(null,true,()=>show(false)));
    if(restore)main.scrollTop=positions.get(current)||0;
  }
  function show(edit) {
    items.replaceChildren();
    get('sheetTitle').textContent=edit?'下部メニューの編集':'機能一覧';
    const notice=get('menuNotice'), save=get('editDock');
    const count=Math.min(4,visible().length);
    selection=pinned();
    notice.textContent=edit?'タップで解除し、表示したい順に'+count+'件選択してください。':'';
    save.textContent=edit?'保存する':'下部メニューを編集';
    function update(){
      [...items.children].forEach((b,i)=>{
        const n=selection.indexOf(visible()[i]);
        b.dataset.order=n<0?'':String(n+1);
        b.setAttribute('aria-pressed',String(n>=0));
      });
      save.disabled=selection.length!==count;
    }
    for(const t of visible()){
      items.append(button(t,false,()=>{
        if(!edit)return go(t);
        if(selection.includes(t))selection=selection.filter(v=>v!==t);
        else if(selection.length<count)selection.push(t);
        else notice.textContent='先に番号の付いた機能をタップして解除してください。';
        update();
      }));
    }
    save.disabled=false;
    if(edit)update();
    save.onclick=()=>{
      if(!edit)return show(true);
      const ids=selection.map(t=>t.dataset.tab);
      try { localStorage.setItem(key,JSON.stringify(ids)); }
      catch { notice.textContent='設定を保存できませんでした。';return; }
      favorites=ids;
      sheet.close();
      refresh();
    };
    if(!sheet.open)sheet.showModal();
    sheet.scrollTop=0;
  }
  get('closeSheet').onclick=()=>sheet.close();
  sheet.onclick=e=>{if(e.target===sheet && e.clientY<sheet.getBoundingClientRect().top)sheet.close();};
  return {start,leave,refresh,edit:()=>show(true)};
})();
