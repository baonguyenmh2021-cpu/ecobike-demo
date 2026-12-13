import {useCallback,useEffect,useRef,useState} from 'react';
import {useBlocker,type BlockerFunction} from 'react-router-dom';

export default function PosDraftExitGuard({dirty,pending,onSave,localAction,onLocalDone}:{
  dirty:boolean;pending:boolean;onSave:()=>Promise<boolean>;localAction:(()=>void)|null;onLocalDone:()=>void;
}){
  const blocker=useBlocker(useCallback<BlockerFunction>(({currentLocation,nextLocation})=>(dirty||pending)&&
    (currentLocation.pathname!==nextLocation.pathname||currentLocation.search!==nextLocation.search),[dirty,pending]));
  const dialog=useRef<HTMLDialogElement>(null),stay=useRef<HTMLButtonElement>(null),locked=useRef(false),active=useRef(true);
  const [saving,setSaving]=useState(false),[error,setError]=useState('');
  const blocked=blocker.state==='blocked'||Boolean(localAction);
  useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
  useEffect(()=>{
    if(!dirty&&!pending)return;
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
    window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);
  },[dirty,pending]);
  useEffect(()=>{
    if(blocked){setError('');if(dialog.current&&!dialog.current.open){dialog.current.showModal();stay.current?.focus();}}
    else if(dialog.current?.open)dialog.current.close();
  },[blocked]);
  function proceed(){
    if(localAction){const next=localAction;onLocalDone();next();}
    else if(blocker.state==='blocked')blocker.proceed();
  }
  function remain(){if(locked.current)return;onLocalDone();if(blocker.state==='blocked')blocker.reset();}
  async function saveThenProceed(){
    if(locked.current||pending)return;locked.current=true;setSaving(true);setError('');
    try{
      const saved=!dirty||await onSave();if(!active.current)return;
      if(saved)proceed();else setError('Chưa xác nhận được nháp đã lưu. Thử lưu lại, ở lại để chỉnh sửa hoặc chọn bỏ phần chưa lưu. Chưa đăng xuất.');
    }catch{if(active.current)setError('Không thể lưu nháp. Bạn vẫn đang ở quầy; hãy thử lại hoặc chọn ở lại.');}
    finally{locked.current=false;if(active.current)setSaving(false);}
  }
  return <dialog ref={dialog} className="pos-exit-dialog" aria-labelledby="pos-exit-title" aria-describedby="pos-exit-description" onCancel={event=>{event.preventDefault();remain();}} onKeyDown={event=>{
    if(event.key!=='Tab')return;
    const buttons=Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not([disabled])'));
    const first=buttons[0],last=buttons.at(-1);if(!first||!last)return;
    if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
    else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
  }}>
    <h2 id="pos-exit-title">Kiểm tra nháp trước khi rời quầy</h2>
    <p id="pos-exit-description">{pending?'Đang chờ thao tác tại quầy kết thúc. Chưa thể rời trang trong lúc xử lý.':dirty?'Nội dung đang nhập chưa được lưu. Lưu nháp để tiếp tục xử lý sau; nháp không giữ kho và không thu tiền.':'Thao tác tại quầy đã kết thúc. Bạn có thể tiếp tục điều hướng.'}</p>
    {error&&<p role="alert" className="form-error">{error}</p>}
    <div className="pos-actions"><button type="button" className="primary-button" disabled={pending||saving} onClick={()=>void saveThenProceed()}>{saving?'Đang lưu nháp…':dirty?'Lưu nháp và tiếp tục':'Tiếp tục'}</button>
      {dirty&&<button type="button" className="pos-secondary-button" disabled={pending||saving} onClick={()=>{if(!locked.current)proceed();}}>Bỏ phần chưa lưu</button>}
      <button ref={stay} type="button" className="pos-secondary-button" disabled={saving} onClick={remain}>Ở lại quầy</button></div>
  </dialog>;
}
