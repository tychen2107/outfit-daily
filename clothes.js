'use strict';
const clothesLabels={
 'upperclothes':['上衣','上衣／外套'],'skirt':['裙子','裙子'],'pants':['褲子','褲子'],'dress':['洋裝','洋裝'],
 'leftshoe':['鞋子','鞋子'],'rightshoe':['鞋子','鞋子'],'bag':['包包','包包'],'hat':['配件','帽子'],
 'belt':['配件','皮帶'],'scarf':['配件','圍巾'],'sunglasses':['配件','太陽眼鏡']
};
let clothesSession=null,clothesWorker=null,clothesTimer=null;
function cleanupClothes(){clearTimeout(clothesTimer);if(clothesWorker){clothesWorker.terminate();clothesWorker=null}clothesSession=null}
function cancelClothes(){if(!clothesSession)return false;if(busy)return true;if((clothesSession.parts?.length||clothesWorker)&&!confirm('確定離開？還沒收錄的衣物不會儲存。'))return true;cleanupClothes();modal.close();return true}
function openClothesPicker(){cleanupClothes();clothesSession={stage:'pick'};open('穿搭照辨識','<div class="notice">從全身穿搭照分離看得見的衣物。照片在裝置上辨識，不上傳推論服務。首次使用需下載免費模型及執行套件，可能需要數十 MB 的網路流量。模型辨識可能有誤，不會補畫遮住的衣料。</div><button id="selectClothesPhoto" class="primary block">選擇全身穿搭照</button><p class="muted">上衣與外套可能被辨識成同一件；鞋子會合併成一組。結果可逐件勾選，也能手動修正。</p>');$('#selectClothesPhoto').onclick=()=>$('#outfitPhoto').click()}
$('#outfitPhoto').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;try{const src=await dataURL(f);const image=await loadImg(src),scale=Math.min(1,1000/Math.max(image.naturalWidth,image.naturalHeight)),w=Math.round(image.naturalWidth*scale)||1,h=Math.round(image.naturalHeight*scale)||1,c=canvas(w,h),ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(image,0,0,w,h);clothesSession={src,w,h,pixels:ctx.getImageData(0,0,w,h),parts:[],crop:null,stage:'ready'};showClothesReady()}catch{toast('無法開啟這張照片，請試試 JPG、PNG 或 WebP')}}
function showClothesReady(message=''){const s=clothesSession;if(!s)return;s.stage='ready';open('穿搭照辨識','<div class="canvasbox"><img src="'+esc(s.src)+'" alt="原始穿搭照" style="max-height:320px;max-width:100%;object-fit:contain"></div>'+(message?'<div class="notice">'+esc(message)+'</div>':'')+(s.diagnostics?.length?'<details class="panel"><summary>辨識錯誤細節</summary><pre class="ai-error">'+esc(s.diagnostics.join('\n\n'))+'</pre><button id="copyAiError" class="small">複製錯誤資訊</button></details>':'')+'<button class="soft block" id="cropPerson">'+(s.crop?'已框選人物・調整範圍':'先框選人物範圍（推薦）')+'</button>'+(s.crop?'<p class="muted">辨識只使用框內，完整原照片仍保留。</p>':'<p class="muted">人物較小或背景複雜時，先框人再辨識比較好。</p>')+'<button class="primary block" id="runClothes">開始 AI 衣物辨識</button><button class="block" id="manualClothes">手動框選衣物（可離線）</button><button class="block" id="pickOther">換一張照片</button>'+(s.parts.length?'<button class="block" id="backResults">返回已辨識衣物</button>':'')+'<p class="muted">只擷取實際看得到的衣料，不改色，也不生成缺失部分。</p>');if($('#copyAiError'))$('#copyAiError').onclick=async()=>{try{await navigator.clipboard.writeText(s.diagnostics.join('\n\n'));toast('已複製錯誤資訊')}catch{toast('請長按選取錯誤資訊')}};$('#runClothes').onclick=()=>{if(s.parts.length&&!confirm('重新辨識會取代尚未儲存的結果，確定嗎？'))return;runClothes()};$('#manualClothes').onclick=manualClothes;$('#cropPerson').onclick=selectPersonCrop;if($('#backResults'))$('#backResults').onclick=showClothesResults;$('#pickOther').onclick=()=>{if(s.parts.length&&!confirm('換照片會放棄尚未儲存的辨識結果，確定嗎？'))return;$('#outfitPhoto').click()}}
function runClothes(){const s=clothesSession;if(!s)return;s.stage='running';s.diagnostics=[];open('辨識衣物中','<div class="canvasbox"><img src="'+esc(s.src)+'" alt="穿搭照" style="max-height:240px;max-width:100%;object-fit:contain"></div><div class="panel"><h3 id="aiProgress" role="status">正在載入辨識引擎…</h3><p class="muted" id="aiDetail">第一次可能需要等待較久；請勿關閉此頁。</p></div><button class="block" id="stopClothes">停止辨識</button>');
let current='direct',lastStage='啟動';
function dispose(){clearTimeout(clothesTimer);if(clothesWorker){clothesWorker.terminate();clothesWorker=null}}
function stop(msg){dispose();if(clothesSession===s)showClothesReady(msg)}
function failure(stage,message){s.diagnostics.push((current==='direct'?'相容引擎':'備用引擎')+'｜'+stage+'：'+String(message||'未知錯誤').slice(0,1200));dispose();if(clothesSession!==s)return;if(current==='direct'){current='transformers';$('#aiProgress').textContent='切換備用辨識引擎…';$('#aiDetail').textContent='第一種載入方式未完成，正在自動重試。';launch()}else stop('兩種辨識方式都未完成。可查看下方錯誤細節，或使用手動框選。')}
function launch(){try{lastStage='啟動';const worker=new Worker('./clothes-worker.js',{type:'module'});clothesWorker=worker;worker.onerror=e=>{if(clothesWorker===worker)failure(lastStage,e.message||'Worker 啟動錯誤')};worker.onmessage=e=>{if(clothesSession!==s||clothesWorker!==worker)return;const m=e.data;if(m.type==='stage'){lastStage=m.stage;$('#aiProgress').textContent=m.stage+'…';$('#aiDetail').textContent=current==='direct'?'正在手機上執行，不會上傳照片。':'使用備用辨識方式，照片仍留在手機。'}else if(m.type==='progress'){$('#aiProgress').textContent='模型檔案下載 '+Math.max(0,Math.min(100,m.progress))+'%';$('#aiDetail').textContent=m.file||'下載模型中'}else if(m.type==='error'){failure(m.stage||lastStage,m.message)}else if(m.type==='result'){dispose();try{s.parts=partsFromMasks(s,m.masks);if(s.parts.length)showClothesResults();else showClothesReady('辨識已完成，但沒有找到可收錄的衣物。可選擇較近的穿搭照或手動框選。')}catch(e){s.diagnostics.push('結果整理：'+String(e.message||e));showClothesReady('辨識已完成，但整理結果失敗。')}}};clothesTimer=setTimeout(()=>failure(lastStage,'超過 180 秒未完成'),180000);const rect=clothesCrop(s),rgb=new Uint8ClampedArray(rect.w*rect.h*3);for(let y=0;y<rect.h;y++)for(let x=0;x<rect.w;x++){const p=y*rect.w+x,k=((rect.y+y)*s.w+rect.x+x)*4;rgb[p*3]=s.pixels.data[k];rgb[p*3+1]=s.pixels.data[k+1];rgb[p*3+2]=s.pixels.data[k+2]}worker.postMessage({type:'segment',engine:current,width:rect.w,height:rect.h,rgb:rgb.buffer},[rgb.buffer])}catch(e){failure(lastStage,e.message||e)}}
$('#stopClothes').onclick=()=>stop('已停止辨識。');launch()}
function clothesCrop(s){return s.crop||{x:0,y:0,w:s.w,h:s.h}}
function selectPersonCrop(){
 const s=clothesSession;if(!s)return;s.stage='crop';let rect=s.crop?{...s.crop}:null,anchor=null;
 open('框選人物範圍','<div class="notice">拖曳框住整個人（包含鞋子、包包），留一點邊界；不需要切掉衣服。照片本身不會被裁掉。</div><div class="canvasbox"><canvas id="personCropCanvas"></canvas></div><div class="row"><button id="resetPersonCrop">整張照片</button><button id="confirmPersonCrop" class="primary grow">確認範圍</button></div><button id="cancelPersonCrop" class="block">取消</button>');
 const c=$('#personCropCanvas');c.width=s.w;c.height=s.h;const ctx=c.getContext('2d');
 const point=e=>{const r=c.getBoundingClientRect();return [Math.max(0,Math.min(s.w,(e.clientX-r.left)*s.w/r.width)),Math.max(0,Math.min(s.h,(e.clientY-r.top)*s.h/r.height))]};
 function draw(){ctx.putImageData(s.pixels,0,0);if(rect){ctx.fillStyle='rgba(25,30,35,.43)';ctx.fillRect(0,0,s.w,rect.y);ctx.fillRect(0,rect.y,rect.x,rect.h);ctx.fillRect(rect.x+rect.w,rect.y,s.w-rect.x-rect.w,rect.h);ctx.fillRect(0,rect.y+rect.h,s.w,s.h-rect.y-rect.h);ctx.strokeStyle='#fff6e6';ctx.lineWidth=Math.max(2,s.w/140);ctx.strokeRect(rect.x,rect.y,rect.w,rect.h)}}
 c.onpointerdown=e=>{anchor=point(e);c.setPointerCapture(e.pointerId);};c.onpointermove=e=>{if(!anchor)return;const p=point(e);rect={x:Math.floor(Math.min(anchor[0],p[0])),y:Math.floor(Math.min(anchor[1],p[1])),w:Math.ceil(Math.abs(p[0]-anchor[0])),h:Math.ceil(Math.abs(p[1]-anchor[1]))};rect.w=Math.min(rect.w,s.w-rect.x);rect.h=Math.min(rect.h,s.h-rect.y);draw()};c.onpointerup=c.onpointercancel=()=>{anchor=null};
 $('#resetPersonCrop').onclick=()=>{rect=null;draw()};$('#cancelPersonCrop').onclick=()=>showClothesReady();$('#confirmPersonCrop').onclick=()=>{if(rect&&(rect.w<Math.max(24,s.w*.06)||rect.h<Math.max(24,s.h*.06))){toast('人物範圍太小，請再框大一點');return}s.crop=rect;showClothesReady()};draw()
}
// Find connected components without changing visible RGB. Keep major clothing shapes;
// discard tiny disconnected specks rather than saving them as clothing.
function clothesComponents(mask,w,h){
 const seen=new Uint8Array(mask.length),q=new Int32Array(mask.length),components=[];
 for(let p=0;p<mask.length;p++){if(seen[p]||mask[p]<=8)continue;let head=0,tail=1;seen[p]=1;q[0]=p;
  let x0=w,y0=h,x1=0,y1=0;
  while(head<tail){let k=q[head++],x=k%w,y=Math.floor(k/w);x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
   const add=j=>{if(!seen[j]&&mask[j]>8){seen[j]=1;q[tail++]=j}};if(x)add(k-1);if(x<w-1)add(k+1);if(y)add(k-w);if(y<h-1)add(k+w);
  }
  components.push({pixels:q.slice(0,tail),n:tail,x0,y0,x1,y1});
 }
 return components.sort((a,b)=>b.n-a.n)
}
function assessClothes(mask,s,key,confidence){
 const rect=clothesCrop(s),comps=clothesComponents(mask,s.w,s.h),total=comps.reduce((n,c)=>n+c.n,0);
 const minCount=Math.max(12,rect.w*rect.h*.0009);if(!comps.length||total<minCount)return null;
 const first=comps[0],keep=comps.filter((c,i)=>i===0||(c.n>=Math.max(12,first.n*.035)&&(key==='shoes'?i<2:i<4)));
 const clean=new Uint8ClampedArray(mask.length);
 for(const c of keep)for(const i of c.pixels)clean[i]=mask[i];
 const n=keep.reduce((v,c)=>v+c.n,0),x0=Math.min(...keep.map(c=>c.x0)),x1=Math.max(...keep.map(c=>c.x1)),y0=Math.min(...keep.map(c=>c.y0)),y1=Math.max(...keep.map(c=>c.y1)),bw=x1-x0+1,bh=y1-y0+1;
 const area=n/(rect.w*rect.h),density=n/(bw*bh),relativeY=(y0+y1-2*rect.y)/(2*rect.h),large=['upperclothes','pants','skirt','dress'].includes(key);
 const warnings=[];
 if(large&&(area<.012||bw<rect.w*.07||bh<rect.h*.08))warnings.push('辨識範圍偏小，可能不完整');
 if(density<.18||first.n<total*.60&&key!=='shoes')warnings.push('辨識區域零碎，可能混入其他物件');
 if(large&&keep.length>1&&first.n/n<.80)warnings.push('衣物可能被遮蔽或分成數塊');
 if(key==='bag'&&(area<.015||bw/bh<.38||density<.30))warnings.push('包包只辨識到局部或形狀不自然，可能是其他物件');
 if(['hat','scarf','belt','sunglasses'].includes(key)&&(area<.003||density<.22))warnings.push('配件範圍偏小或零碎，請對照原照');
 if(key==='upperclothes')warnings.push('上衣與外套可能重疊，模型無法可靠分離');
 if(key==='shoes'&&(relativeY<.50||bh>rect.h*.32))warnings.push('鞋子位置或範圍異常，可能黏到褲子');
 if(key==='pants'&&(relativeY<.30||bh<rect.h*.15))warnings.push('褲子範圍可能不完整');
 if(large&&(x0<=rect.x+1||x1>=rect.x+rect.w-2||y0<=rect.y+1||y1>=rect.y+rect.h-2))warnings.push('衣物接觸照片或框選邊緣，可能被截斷');
 if(typeof confidence==='number'&&confidence<.55)warnings.push('模型把握較低，請對照原照');
 const poor=large&&(area<.006||density<.10)||(key==='shoes'&&(relativeY<.32||bh>rect.h*.48));
 return {mask:clean,warnings,level:poor?'bad':warnings.length?'review':'ok'};
}
function partsFromMasks(s,results){
 const rect=clothesCrop(s),groups=new Map();
 for(const r of results){
  const k=String(r.label).toLowerCase().replace(/[^a-z]/g,''),v=clothesLabels[k];
  if(!v||!r.width||!r.height||!r.data||r.data.length<r.width*r.height*(r.channels||1))continue;
  const id=k==='leftshoe'||k==='rightshoe'?'shoes':k;
  let g=groups.get(id);if(!g){g={category:v[0],name:v[1],mask:new Uint8ClampedArray(s.w*s.h),scores:[]};groups.set(id,g)}
  if(typeof r.confidence==='number')g.scores.push(r.confidence);
  for(let y=0;y<rect.h;y++)for(let x=0;x<rect.w;x++){const i=(y+rect.y)*s.w+x+rect.x,rx=Math.min(r.width-1,Math.floor((x+.5)*r.width/rect.w)),ry=Math.min(r.height-1,Math.floor((y+.5)*r.height/rect.h));if(r.data[(ry*r.width+rx)*(r.channels||1)]>0)g.mask[i]=s.pixels.data[i*4+3]}
 }
 const parts=[];
 for(const [key,g] of groups){const a=assessClothes(g.mask,s,key,g.scores.length?Math.min(...g.scores):null);if(!a)continue;const p=makeClothesPart(s,a.mask,g.category,g.name,{...a,mask:undefined,source:'ai'});if(p)parts.push(p)}
 return parts
}
function makeClothesPart(s,mask,category,name,quality={level:"manual",warnings:[],source:"manual"}){let minX=s.w,minY=s.h,maxX=-1,maxY=-1,count=0;for(let i=0;i<mask.length;i++)if(mask[i]>8){const x=i%s.w,y=Math.floor(i/s.w);minX=Math.min(x,minX);minY=Math.min(y,minY);maxX=Math.max(x,maxX);maxY=Math.max(y,maxY);count++}if(count<Math.max(12,s.w*s.h*.00035))return null;
const full=canvas(s.w,s.h),ctx=full.getContext('2d'),image=new ImageData(new Uint8ClampedArray(s.pixels.data),s.w,s.h),mc=canvas(s.w,s.h),mx=mc.getContext('2d'),md=mx.createImageData(s.w,s.h);for(let i=0;i<mask.length;i++){image.data[i*4+3]=mask[i];md.data[i*4+3]=mask[i]}ctx.putImageData(image,0,0);mx.putImageData(md,0,0);
const cw=maxX-minX+1,ch=maxY-minY+1,pad=Math.ceil(Math.max(cw,ch)*.055),side=Math.max(cw,ch)+2*pad,out=canvas(side,side);out.getContext('2d').drawImage(full,minX,minY,cw,ch,Math.floor((side-cw)/2),Math.floor((side-ch)/2),cw,ch);
return {key:uid(),category,name,cut:out.toDataURL('image/png'),maskData:mc.toDataURL('image/png'),selected:quality.source==='manual',...quality,mask:mask.slice()}}
function showClothesResults(){
 const s=clothesSession;if(!s)return;s.stage='results';
 const stateLabel={ok:'請核對實物',review:'可能不完整／重疊',bad:'範圍異常・建議重框',manual:'已手動確認'};
 open('確認想收錄的衣物','<div class="notice">只保留原照看得到的部分。AI 結果不會自動勾選；確認真的找得到同一件衣服再收錄。辨識不到的外套可手動框選或日後補拍。</div><details class="panel ai-source"><summary>對照完整原始穿搭照</summary><img src="'+esc(s.src)+'" alt="原始穿搭照"></details><div class="grid ai-grid">'+s.parts.map(p=>'<div class="item"><div class="photo checker"><img src="'+esc(p.cut)+'" alt="'+esc(p.name)+'"></div><div class="details"><span class="quality-pill '+esc(p.level)+'">'+esc(stateLabel[p.level]||'請核對')+'</span>'+(p.warnings?.length?'<small class="ai-warn">'+p.warnings.map(esc).join('；')+'</small>':'')+'<label class="ai-check"><input type="checkbox" data-select-part="'+p.key+'" '+(p.selected?'checked':'')+'> 確認收錄</label><input data-name-part="'+p.key+'" aria-label="衣物名稱" value="'+esc(p.name)+'"><select data-cat-part="'+p.key+'" aria-label="衣物分類">'+options(cats,p.category)+'</select><button class="small soft block" data-refine-part="'+p.key+'">精修去背</button><button class="small block" data-redraw-part="'+p.key+'">重新框選</button></div></div>').join('')+'</div><button id="saveParts" class="primary block">收錄選取衣物</button><button id="addManual" class="soft block">再手動框選一件</button><button id="seeSource" class="block">返回原圖</button>');
 $$('[data-select-part]').forEach(el=>el.onchange=()=>{const p=s.parts.find(p=>p.key===el.dataset.selectPart);if(el.checked&&p.level==='bad'&&!confirm('這件的辨識範圍異常，可能無法辨認原本衣物。確定仍要收錄？')){el.checked=false;return}p.selected=el.checked});
 $$('[data-name-part]').forEach(el=>el.oninput=()=>{s.parts.find(p=>p.key===el.dataset.namePart).name=el.value});
 $$('[data-cat-part]').forEach(el=>el.onchange=()=>{s.parts.find(p=>p.key===el.dataset.catPart).category=el.value});
 $$('[data-refine-part]').forEach(el=>el.onclick=()=>refineClothes(el.dataset.refinePart));
 $$('[data-redraw-part]').forEach(el=>el.onclick=()=>manualClothes(el.dataset.redrawPart));
 $('#saveParts').onclick=async()=>{if(busy)return;const parts=s.parts.filter(p=>p.selected);if(!parts.length){toast('請先確認並勾選可辨認的衣物');return}const items=parts.map(p=>({id:uid(),name:p.name.trim()||p.category,category:p.category,season:'全年',color:'',brand:'',price:null,note:'由穿搭照收錄（僅保留可見部分）'+(p.level==='review'||p.level==='bad'?'；可能不完整，待補拍':''),sourceType:'outfit',original:s.src,cut:p.cut,maskData:p.maskData,created:Date.now()}));busy=true;$('#saveParts').disabled=true;try{if(await update({...state,items:[...items,...state.items]},'已收錄 '+items.length+' 件衣物')){cleanupClothes();modal.close();category='全部';query='';show('closet')}else $('#saveParts').disabled=false}finally{busy=false}};
 $('#addManual').onclick=()=>manualClothes();$('#seeSource').onclick=()=>showClothesReady()
}
function refineClothes(key){
 const s=clothesSession,p=s?.parts.find(a=>a.key===key);if(!p)return;s.stage='refine';
 let mask=p.mask.slice(),history=[],mode='erase',overlay=true,drawing=false,last=null,changed=false;
 open('精修衣物：'+p.name,'<div class="notice">彩色覆蓋表示將保留的衣物。擦掉誤認區域，或補回原照片中可見衣料；不會補畫不存在的衣服。</div><div class="row"><button id="refineErase" class="soft">擦除</button><button id="refineRestore">保留</button><button id="refineUndo">復原</button></div><div class="field"><label>筆刷大小</label><input id="refineBrush" type="range" min="5" max="70" value="25"></div><div class="canvasbox checker"><canvas id="refineCanvas"></canvas></div><button id="refineView" class="soft block">查看去背結果</button><button id="refineAccept" class="primary block">確認精修</button><button id="refineBack" class="block">返回（不套用）</button>');
 const c=$('#refineCanvas');c.width=s.w;c.height=s.h;const ctx=c.getContext('2d');
 function draw(){const img=new ImageData(new Uint8ClampedArray(s.pixels.data),s.w,s.h);for(let i=0;i<mask.length;i++){if(overlay&&mask[i]>8){img.data[i*4]=Math.round(img.data[i*4]*.65+190*.35);img.data[i*4+1]=Math.round(img.data[i*4+1]*.65+135*.35);img.data[i*4+2]=Math.round(img.data[i*4+2]*.65+225*.35)}else if(!overlay)img.data[i*4+3]=mask[i]}ctx.putImageData(img,0,0)}
 function point(e){const r=c.getBoundingClientRect();return [(e.clientX-r.left)*s.w/r.width,(e.clientY-r.top)*s.h/r.height]}
 function paint(x,y){const radius=+$('#refineBrush').value*s.w/c.getBoundingClientRect().width/2;for(let Y=Math.max(0,Math.floor(y-radius));Y<Math.min(s.h,y+radius+1);Y++)for(let X=Math.max(0,Math.floor(x-radius));X<Math.min(s.w,x+radius+1);X++)if((X-x)**2+(Y-y)**2<=radius**2){const i=Y*s.w+X;mask[i]=mode==='erase'?0:s.pixels.data[i*4+3]}}
 c.onpointerdown=e=>{history.push(mask.slice());if(history.length>8)history.shift();drawing=true;changed=true;last=point(e);c.setPointerCapture(e.pointerId);paint(...last);draw()};c.onpointermove=e=>{if(!drawing)return;const q=point(e),n=Math.max(1,Math.ceil(Math.hypot(q[0]-last[0],q[1]-last[1])/4));for(let j=1;j<=n;j++)paint(last[0]+(q[0]-last[0])*j/n,last[1]+(q[1]-last[1])*j/n);last=q;draw()};c.onpointerup=c.onpointercancel=()=>{drawing=false;last=null};
 $('#refineErase').onclick=()=>{mode='erase';$('#refineErase').classList.add('soft');$('#refineRestore').classList.remove('soft')};
 $('#refineRestore').onclick=()=>{mode='restore';$('#refineRestore').classList.add('soft');$('#refineErase').classList.remove('soft')};
 $('#refineUndo').onclick=()=>{if(history.length){mask=history.pop();draw()}};
 $('#refineView').onclick=()=>{overlay=!overlay;$('#refineView').textContent=overlay?'查看去背結果':'對照原照輪廓';draw()};
 $('#refineBack').onclick=()=>{if(changed&&!confirm('不套用這次精修，確定返回？'))return;showClothesResults()};
 $('#refineAccept').onclick=()=>{const replacement=makeClothesPart(s,mask,p.category,p.name,{source:'manual',level:'manual',warnings:[]});if(!replacement){toast('剩餘範圍太小，請復原或重新框選');return}replacement.key=p.key;s.parts[s.parts.indexOf(p)]=replacement;showClothesResults()};draw()
}
function manualClothes(replaceKey=null){const s=clothesSession;if(!s)return;const old=s.parts.find(p=>p.key===replaceKey);s.stage='manual';let points=[];
open('手動框選衣物','<div class="notice">點選衣物輪廓上的位置（至少三點），沿邊緣一圈，按確認。原本被遮住的部分不會補畫。</div><div class="canvasbox"><canvas id="outlineCanvas"></canvas></div><div class="row"><button id="undoPoint">撤回一點</button><button id="clearPoints">重新框選</button></div><div class="field"><label for="manualCategory">衣物分類</label><select id="manualCategory">'+options(cats,old?.category||'上衣')+'</select></div><button id="acceptOutline" class="primary block">確認框選</button><button id="goBackClothes" class="block">返回</button>');
const c=$('#outlineCanvas');c.width=s.w;c.height=s.h;const ctx=c.getContext('2d');function draw(){ctx.putImageData(s.pixels,0,0);if(points.length){ctx.strokeStyle='#ae88c5';ctx.fillStyle='#ae88c5';ctx.lineWidth=Math.max(2,s.w/150);ctx.beginPath();ctx.moveTo(...points[0]);for(const p of points.slice(1))ctx.lineTo(...p);ctx.stroke();for(const p of points){ctx.beginPath();ctx.arc(p[0],p[1],Math.max(3,s.w/120),0,Math.PI*2);ctx.fill()}}}c.onclick=e=>{const r=c.getBoundingClientRect();points.push([(e.clientX-r.left)*s.w/r.width,(e.clientY-r.top)*s.h/r.height]);draw()};$('#undoPoint').onclick=()=>{points.pop();draw()};$('#clearPoints').onclick=()=>{points=[];draw()};$('#goBackClothes').onclick=()=>s.parts.length?showClothesResults():showClothesReady();$('#acceptOutline').onclick=()=>{if(points.length<3){toast('請至少選取三個輪廓點');return}const m=canvas(s.w,s.h),mx=m.getContext('2d');mx.beginPath();mx.moveTo(...points[0]);for(const p of points.slice(1))mx.lineTo(...p);mx.closePath();mx.fill();const data=mx.getImageData(0,0,s.w,s.h).data,mask=new Uint8ClampedArray(s.w*s.h);for(let i=0;i<mask.length;i++)mask[i]=Math.round(data[i*4+3]*s.pixels.data[i*4+3]/255);const cat=$('#manualCategory').value,part=makeClothesPart(s,mask,cat,old?.name||cat);if(!part){toast('範圍太小，請重新框選');return}if(old){part.key=old.key;s.parts[s.parts.indexOf(old)]=part}else s.parts.push(part);showClothesResults()};draw()}
