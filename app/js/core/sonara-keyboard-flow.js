(function(root,factory){
  const api=factory();
  if(typeof module==="object" && module.exports) module.exports=api;
  else root.SonaraKeyboardFlow=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
  "use strict";
  const arrows={ArrowUp:"up",ArrowDown:"down",ArrowLeft:"left",ArrowRight:"right"};
  const physical={KeyW:"up",KeyA:"left",KeyS:"down",KeyD:"right"};
  const letters={z:"up",w:"up",q:"left",a:"left",s:"down",d:"right"};
  function directionFor(event) {
    return arrows[event.key] || physical[event.code] || letters[String(event.key||"").toLowerCase()] || "";
  }
  function isEditingControl(node) {
    return Boolean(node && (node.isContentEditable || node.matches?.("textarea,select,input:not([type=button]):not([type=submit]):not([type=reset]):not([type=file]):not([type=checkbox]):not([type=radio])")));
  }
  function chooseSpatialControl(items,current,direction) {
    if(!items.length)return null;
    if(!current)return items.find(item=>item.editable)||items[0];
    const rect=current.rect,cx=(rect.left+rect.right)/2,cy=(rect.top+rect.bottom)/2;
    const horizontal=direction==="left"||direction==="right";
    const sign=direction==="right"||direction==="down"?1:-1;
    let best=null,score=Infinity;
    for(const item of items) {
      if(item.control===current.control)continue;
      const r=item.rect,x=(r.left+r.right)/2,y=(r.top+r.bottom)/2;
      const forward=(horizontal?x-cx:y-cy)*sign;
      if(forward<=2)continue;
      const sideways=Math.abs(horizontal?y-cy:x-cx);
      const onSameLine=horizontal ? r.top<rect.bottom && r.bottom>rect.top : r.left<rect.right && r.right>rect.left;
      const rank=forward+sideways*(onSameLine?.65:3)+(!onSameLine?120:0);
      if(rank<score){score=rank;best=item;}
    }
    return best||current;
  }
  function install({getRoot,getNext}={}) {
    if(typeof document==="undefined" || !getRoot)return;
    let selected=null;
    const clear=()=>{if(selected?.visual)selected.visual.classList.remove("sonara-key-selected");selected=null;};
    const visible=node=>Boolean(node && node.isConnected && !node.closest?.("[hidden],[inert]") && node.getClientRects().length &&
      getComputedStyle(node).visibility!=="hidden" && getComputedStyle(node).display!=="none");
    const scopeFor=()=>document.querySelector("dialog[open]") || getRoot();
    function controls(scope) {
      return Array.from(scope.querySelectorAll("button,input,select,textarea,summary,a[href],[contenteditable=true]")).map(control=>{
        if(control.disabled || control.hidden || control.getAttribute("aria-disabled")==="true" || control.type==="hidden")return null;
        let visual=control;
        if(control.matches("input[type=file],input[type=checkbox],input[type=radio]")) visual=control.labels?.[0]||control;
        if(!visible(control) && !visible(visual))return null;
        if(!visible(visual))return null;
        if(control.closest("details:not([open])") && !control.matches("summary"))return null;
        const rect=visual.getBoundingClientRect();if(rect.width<2 || rect.height<2)return null;
        return {control,visual,rect,editable:isEditingControl(control)};
      }).filter(Boolean);
    }
    function select(item) {
      clear();if(!item)return;
      selected=item;item.visual.classList.add("sonara-key-selected");
      const r=item.visual.getBoundingClientRect();
      if(r.top<0||r.bottom>innerHeight)item.visual.scrollIntoView({block:"nearest",behavior:"auto"});
    }
    function activate(control) {
      if(!visible(control) && !visible(control.labels?.[0]))return;
      if(control.matches("input[type=file],input[type=checkbox],input[type=radio],button,summary,a[href]")) {
        control.click();return;
      }
      control.focus({preventScroll:true});
      if(control.matches("select") && typeof control.showPicker==="function"){
        try { control.showPicker(); } catch {}
      }
    }
    function activateKeepingSelection(control,scope) {
      const retain = control.matches("input[type=checkbox],input[type=radio],button[type=button],summary") &&
        !control.matches(".next-btn,.prev-btn,.submit-btn,[data-edit-next],[data-edit-back],[data-edit-finish]");
      clear();
      activate(control);
      // Une case cochée conserve son repère : les flèches partent de cette case.
      // Si l'action a changé d'écran ou ouvert une fenêtre, on ne conserve rien.
      if(retain && scopeFor()===scope && scope.contains(control)){
        const current=controls(scope).find(item=>item.control===control);
        if(current)select(current);
      }
    }
    document.addEventListener("pointerdown",clear,true);
    document.addEventListener("focusin",clear,true);
    document.addEventListener("keydown",event=>{
      if(event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing)return;
      const scope=scopeFor();
      if(!scope || !visible(scope))return;
      const target=event.target;
      const editable=isEditingControl(target);
      // Les lettres et les flèches restent natives dans un contrôle actif.
      if(editable) {
        if(event.key==="Escape" && target.matches("input,textarea,[contenteditable=true]")) {
          event.preventDefault();target.blur();clear();return;
        }
        if(event.key==="Enter" && target.matches("input:not([type=checkbox]):not([type=radio])") && !event.repeat) {
          event.preventDefault();target.blur();clear();return;
        }
        return;
      }
      if(event.key==="Tab"){clear();return;}
      if(event.key==="Escape"){clear();return;}
      if(event.key==="Enter"){
        if(event.repeat)return;
        if(selected && scope.contains(selected.control) && (visible(selected.control)||visible(selected.visual))){
          const control=selected.control;event.preventDefault();activateKeepingSelection(control,scope);return;
        }
        clear();
        if(target.matches?.("input[type=checkbox],input[type=radio]") && scope.contains(target)) {
          event.preventDefault();activateKeepingSelection(target,scope);return;
        }
        // L'activation par Entrée d'un bouton réellement focalisé reste native.
        if(target.matches?.("button,a[href],summary,input") || scope.matches("dialog[open]"))return;
        const next=getNext?.();
        if(next && scope.contains(next) && visible(next) && !next.disabled){
          event.preventDefault();next.click();
        }
        return;
      }
      const direction=directionFor(event);if(!direction)return;
      if(target!==document.body && target!==document.documentElement && !scope.contains(target))return;
      const items=controls(scope);
      if(!items.length)return;
      const current=items.find(item=>item.control===selected?.control) || items.find(item=>item.control===target) || null;
      const destination=chooseSpatialControl(items,current,direction);
      if(destination){
        event.preventDefault();
        if(target!==document.body && target!==document.documentElement)target.blur?.();
        select(destination);
      }
    });
    return {clear};
  }
  return {install,directionFor,isEditingControl,chooseSpatialControl};
});