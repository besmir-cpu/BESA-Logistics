// Runs first on every practice page. All requests for the live database go to the pretend one in the outer page,
// and nothing is written to this browser's storage, so a real sign-in on this device is never touched.
(()=>{
 const outer=window.parent===window?null:window.parent.besaPractice;
 if(!outer){location.replace('/practice/');return;}
 const store=map=>({getItem:k=>map.has(k)?map.get(k):null,setItem:(k,v)=>{map.set(k,String(v));},removeItem:k=>{map.delete(k);},clear:()=>map.clear(),key:n=>[...map.keys()][n]??null,get length(){return map.size;}});
 Object.defineProperty(window,'localStorage',{value:store(outer.local),configurable:true});Object.defineProperty(window,'sessionStorage',{value:store(outer.tab),configurable:true});
 const real=window.fetch.bind(window);
 window.fetch=(input,init)=>{const r=new Request(input,init);return /\.supabase\.co\//.test(r.url)?outer.handle(r):real(r);};
 window.WebSocket=class{constructor(){this.readyState=3;}addEventListener(){}removeEventListener(){}send(){}close(){}};
 addEventListener('hashchange',()=>outer.moved(location));addEventListener('DOMContentLoaded',()=>outer.moved(location));
})();
