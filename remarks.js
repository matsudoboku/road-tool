// Keep the panel outside the table. The selected input is valid only for this survey.
const remarks=(()=>{
  const get=id=>document.getElementById(id);
  const table=get('crossTable'), options=get('remarkOptions'), groups=get('remarkGroups');
  const dialog=get('remarkDialog'), text=get('remarkText'), category=get('remarkGroup');
  const panel=get('remarks'), grip=get('remarkGrip');
  const tablet=matchMedia('(min-width:744px) and (min-height:600px)');
  const positionKey='crossRemarkPosition';
  const main=document.querySelector('main');
  let position={x:1,y:1}, drag=null;
  try {
    const saved=JSON.parse(localStorage.getItem(positionKey));
    if(Number.isFinite(saved?.x)&&Number.isFinite(saved?.y))position=saved;
  }catch{}
  const clamp=n=>Math.min(1,Math.max(0,n));
  function place(event){
    if(!tablet.matches){
      panel.style.removeProperty('left');
      panel.style.removeProperty('top');
      return;
    }
    if(!panel.offsetWidth)return;
    const bounds=main.getBoundingClientRect();
    const left=bounds.left+10, top=bounds.top+6;
    const dx=Math.max(0,bounds.width-panel.offsetWidth-20);
    const dy=Math.max(0,bounds.height-panel.offsetHeight-16);
    if(event && drag){
      if(dx)position.x=clamp((event.clientX-drag.x-left)/dx);
      if(dy)position.y=clamp((event.clientY-drag.y-top)/dy);
    }
    panel.style.left=left+clamp(position.x)*dx+'px';
    panel.style.top=top+clamp(position.y)*dy+'px';
  }
  grip.onpointerdown=e=>{
    if(!e.isPrimary||e.button!==0)return;
    e.preventDefault();
    const r=panel.getBoundingClientRect();
    drag={id:e.pointerId,x:e.clientX-r.left,y:e.clientY-r.top};
    grip.setPointerCapture(e.pointerId);
  };
  grip.onpointermove=e=>{if(drag?.id===e.pointerId)place(e);};
  grip.onlostpointercapture=e=>{
    if(drag?.id!==e.pointerId)return;
    drag=null;
    try{localStorage.setItem(positionKey,JSON.stringify(position));}catch{}
  };
  const observer=new ResizeObserver(()=>place());
  observer.observe(panel);
  observer.observe(main);
  tablet.addEventListener('change',()=>place());
  const defaults={
    '道路':['道路端','路肩','白線','As舗','Con舗','As','Co','中心'],
    '排水':['側溝','集水桝','BF','VS','車U','鉄U','OS','特車'],
    '法面等':['法肩','法尻','境界','擁壁','ブロック','3分ブロック','伸ばし','SL','3分','練石','空石']
  };
  const names=Object.keys(defaults);
  const initial=()=>({items:names.flatMap(group=>defaults[group].map(name=>({name,group}))),recent:[]});
  let owner, data, target, undo=[], group='道路', manual=false, editing=null;
  const button=(label,fn)=>{
    const b=document.createElement('button');
    b.type='button';b.textContent=label;b.onclick=fn;return b;
  };
  function store(){
    if(!owner || owner!==getActiveProject())return;
    owner.remarkChoices=data;
    try{save();}catch{alert('候補を保存できませんでした。端末の空き容量を確認してください。');}
  }
  function preview(){
    const row=target?.closest('tr');
    get('remarkPreview').textContent=row?(row.sectionRowIndex+1)+'行目　'+(target.value||'候補を選んでください'):'表の備考欄を選んでください';
    get('remarkUndo').disabled=!undo.length;
    get('remarkType').disabled=!row;
    options.querySelectorAll('button').forEach(b=>b.disabled=!row);
  }
  function write(value){
    if(!target?.isConnected || owner!==getActiveProject())return;
    target.value=value;
    target.dispatchEvent(new Event('input',{bubbles:true}));
    target.scrollLeft=target.scrollWidth;
    preview();
  }
  function add(item){
    if(!target?.isConnected)return;
    undo.push(target.value);
    write([target.value.trimEnd(),item.name].filter(Boolean).join(' '));
    data.recent=[item.name,...data.recent.filter(n=>n!==item.name)].slice(0,12);
    store();
  }
  function render(){
    groups.replaceChildren();
    for(const name of ['★','最近',...names]){
      const b=button(name,()=>{group=name;render();});
      b.setAttribute('aria-pressed',String(name===group));
      if(name==='★')b.title='お気に入り';
      groups.append(b);
    }
    const items=group==='最近'?data.recent.map(n=>data.items.find(i=>i.name===n)).filter(Boolean):
      data.items.filter(i=>group==='★'?i.star:i.group===group);
    options.replaceChildren(...items.map(item=>button(item.name,()=>add(item))));
    if(!items.length)options.textContent=group==='最近'?'使用した候補がここに表示されます':'「＋ 編集」で候補を追加・登録できます';
    options.scrollTop=0;
    preview();
  }
  function reset(){
    target?.classList.remove('remark-selected');
    target=null;undo=[];
    refresh();
  }
  function refresh(){
    const project=getActiveProject();
    if(owner!==project || !data){
      owner=project;
      data=project?.remarkChoices||initial();
      group=data.items.some(i=>i.star)?'★':'道路';
      target=null;undo=[];
    }
    render();
  }
  function expand(open){
    get('remarkContent').hidden=!open;
    get('remarkToggle').textContent=open?'備考 ▾':'備考 ▴';
    get('remarkToggle').setAttribute('aria-expanded',String(open));
  }
  function select(row,open){
    if(!row?.isConnected)return;
    const input=row.querySelector('.remark-input');
    if(!input)return;
    if(target!==input){
      target?.classList.remove('remark-selected');
      target=input;undo=[];
      target.classList.add('remark-selected');
    }
    if(open){
      hideMobileNumericKeypad();
      expand(true);
      place();
    }
    preview();
    if(open) requestAnimationFrame(()=>{
      if(!target?.isConnected || tablet.matches)return;
      const box=target.getBoundingClientRect(), limit=get('remarks').getBoundingClientRect().top;
      if(box.bottom>limit) (table.closest('[data-pane]')||document.querySelector('main')).scrollTop+=box.bottom-limit+6;
    });
  }
  table.addEventListener('click',e=>{
    const row=e.target.closest('tr.cross-data-row');
    if(row)select(row,!!e.target.closest('.cross-remark-cell'));
  });
  get('remarkToggle').onclick=()=>expand(get('remarkContent').hidden);
  get('remarkUndo').onclick=()=>{if(undo.length)write(undo.pop());};
  for(const name of names)category.add(new Option(name,name));
  function clearEdit(){
    editing=null;text.value='';get('remarkSubmit').textContent='追加';
    get('remarkFeedback').textContent='';
  }
  function reorder(item,to){
    const from=data.items.indexOf(item), index=data.items.indexOf(to);
    if(from<0||index<0||from===index)return;
    data.items.splice(from,1);data.items.splice(index,0,item);
    store();render();editor();
  }
  function editor(){
    const list=get('remarkList');
    list.replaceChildren();
    const items=data.items.filter(i=>i.group===category.value);
    items.forEach((item,index)=>{
      const row=document.createElement('div');
      const handle=button('⠿',()=>{});
      handle.className='remarkGrip';handle.title='長押しで並べ替え';
      let timer,drag=false;
      handle.onpointerdown=e=>{
        handle.setPointerCapture(e.pointerId);
        timer=setTimeout(()=>{drag=true;row.classList.add('dragging');},350);
      };
      handle.onpointercancel=()=>{clearTimeout(timer);drag=false;row.classList.remove('dragging');};
      handle.onpointerup=e=>{
        clearTimeout(timer);row.classList.remove('dragging');
        if(!drag)return;
        drag=false;
        const dest=document.elementFromPoint(e.clientX,e.clientY)?.closest('#remarkList > div');
        reorder(item,items[[...list.children].indexOf(dest)]);
      };
      const star=button(item.star?'★':'☆',()=>{
        item.star=!item.star;store();editor();render();
      });
      star.title='お気に入り';
      const edit=button(item.name,()=>{
        editing=item;text.value=item.name;get('remarkSubmit').textContent='変更';text.focus();
      });
      edit.title='名前を変更';
      const remove=button('削除',()=>{
        if(!confirm('「'+item.name+'」を候補から削除しますか？ 入力済みの備考は残ります。'))return;
        data.items=data.items.filter(i=>i!==item);
        data.recent=data.recent.filter(n=>n!==item.name);
        clearEdit();store();editor();render();
      });
      const up=button('↑',()=>reorder(item,items[index-1]));
      const down=button('↓',()=>reorder(item,items[index+1]));
      up.disabled=index===0;down.disabled=index===items.length-1;
      row.append(handle,star,edit,up,down,remove);list.append(row);
    });
  }
  function open(isManual){
    manual=isManual;
    clearEdit();
    get('remarkTitle').textContent=manual?'備考の手入力':'工事別の候補編集';
    get('remarkSettings').hidden=manual;
    if(manual){
      text.value=target.value;text.placeholder='備考';get('remarkSubmit').textContent='確定';
    }else{
      text.placeholder='新しい候補';
      category.value=names.includes(group)?group:names[0];
      editor();
    }
    dialog.showModal();
    if(manual)text.focus();
  }
  get('remarkClose').onclick=()=>dialog.close();
  get('remarkType').onclick=()=>open(true);
  get('remarkEdit').onclick=()=>{
    if(!getActiveProject())return alert('候補を保存する工事を選択してください');
    open(false);
  };
  category.onchange=()=>{clearEdit();editor();};
  get('remarkForm').onsubmit=e=>{
    e.preventDefault();
    const name=text.value.trim();
    if(manual){
      if(target && name!==target.value){undo.push(target.value);write(name);}
      dialog.close();return;
    }
    if(!name || data.items.some(i=>i!==editing && i.name===name)){
      get('remarkFeedback').textContent=name?'同じ候補が登録されています':'候補名を入力してください';return;
    }
    group=category.value;
    if(editing){
      data.recent=data.recent.map(n=>n===editing.name?name:n);
      editing.name=name;
    }else data.items.unshift({name,group});
    store();clearEdit();render();editor();
    get('remarkFeedback').textContent='保存しました';
  };
  return {select,reset,refresh};
})();
