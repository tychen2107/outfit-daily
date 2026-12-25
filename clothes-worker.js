// Local inference, no image is sent to remote servers.
const LABELS=['Background','Hat','Hair','Sunglasses','Upper-clothes','Skirt','Pants','Dress','Belt','Left-shoe','Right-shoe','Face','Left-leg','Right-leg','Left-arm','Right-arm','Bag','Scarf'];
const ORT_BASE='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/';
const MODEL_URL='https://huggingface.co/Xenova/segformer_b0_clothes/resolve/main/onnx/model_quantized.onnx';
let phase='啟動',engine='direct';
function report(stage){phase=stage;self.postMessage({type:'stage',stage,engine})}
async function modelBytes(){
  let cache=null;
  try{cache=await caches.open('yidian-ai-model-v1');const match=await cache.match(MODEL_URL);if(match)return await match.arrayBuffer()}catch{}
  const response=await fetch(MODEL_URL,{mode:'cors',credentials:'omit'});
  if(!response.ok)throw Error('模型下載 HTTP '+response.status);
  const bytes=await response.arrayBuffer();
  if(bytes.byteLength<100000)throw Error('模型檔案過小，下載可能不完整');
  try{if(cache)await cache.put(MODEL_URL,new Response(bytes.slice(0),{headers:{'Content-Type':'application/octet-stream'}}))}catch{}
  return bytes
}
function preprocess(rgb,w,h){const side=512,n=side*side,out=new Float32Array(n*3),mean=[.485,.456,.406],std=[.229,.224,.225];
  for(let y=0;y<side;y++){const sy=Math.max(0,Math.min(h-1,(y+.5)*h/side-.5)),y0=Math.floor(sy),y1=Math.min(h-1,y0+1),fy=sy-y0;
  for(let x=0;x<side;x++){const sx=Math.max(0,Math.min(w-1,(x+.5)*w/side-.5)),x0=Math.floor(sx),x1=Math.min(w-1,x0+1),fx=sx-x0;for(let c=0;c<3;c++){const a=rgb[(y0*w+x0)*3+c]*(1-fx)+rgb[(y0*w+x1)*3+c]*fx,b=rgb[(y1*w+x0)*3+c]*(1-fx)+rgb[(y1*w+x1)*3+c]*fx;out[c*n+y*side+x]=((a*(1-fy)+b*fy)/255-mean[c])/std[c]}}}return out}
function logitsMasks(t){const [batch,nc,h,w]=t.dims;if(batch!==1||nc!==LABELS.length||!w||!h)throw Error('模型輸出維度不符：'+t.dims.join('x'));const data=t.data,n=w*h,masks=new Map();
  // Upsample class scores to 512px before argmax to avoid stair-step masks.
  const side=512,sums=new Float64Array(nc),counts=new Uint32Array(nc),scores=new Float32Array(nc);for(let y=0;y<side;y++){const sy=Math.max(0,Math.min(h-1,(y+.5)*h/side-.5)),y0=Math.floor(sy),y1=Math.min(h-1,y0+1),fy=sy-y0;
  for(let x=0;x<side;x++){const sx=Math.max(0,Math.min(w-1,(x+.5)*w/side-.5)),x0=Math.floor(sx),x1=Math.min(w-1,x0+1),fx=sx-x0;let best=-Infinity,label=0;for(let c=0;c<nc;c++){let i=c*n;const a=data[i+y0*w+x0]*(1-fx)+data[i+y0*w+x1]*fx,b=data[i+y1*w+x0]*(1-fx)+data[i+y1*w+x1]*fx,score=a*(1-fy)+b*fy;scores[c]=score;if(score>best){best=score;label=c}}if(!masks.has(label))masks.set(label,new Uint8Array(side*side));masks.get(label)[y*side+x]=255;let denom=0;for(let c=0;c<nc;c++)denom+=Math.exp(scores[c]-best);sums[label]+=1/denom;counts[label]++}}
  return [...masks].map(([label,data])=>({label:LABELS[label],width:side,height:side,channels:1,data,confidence:sums[label]/Math.max(1,counts[label])}))
}
async function direct(m){report('載入相容辨識引擎');const ort=await import('https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/ort.wasm.min.mjs');ort.env.wasm.numThreads=1;ort.env.wasm.proxy=false;ort.env.wasm.wasmPaths=ORT_BASE;report('下載衣物模型');const bytes=await modelBytes();report('初始化辨識模型');const session=await ort.InferenceSession.create(bytes,{executionProviders:['wasm'],graphOptimizationLevel:'all'});try{report('辨識衣物');const data=preprocess(new Uint8Array(m.rgb),m.width,m.height);const feeds={[session.inputNames[0]]:new ort.Tensor('float32',data,[1,3,512,512])};const out=await session.run(feeds);const logits=out.logits||out[session.outputNames[0]];if(!logits)throw Error('未產生衣物辨識結果');return logitsMasks(logits)}finally{try{await session.release()}catch{}}}
async function transformers(m){report('載入備用辨識引擎');const {pipeline,env,RawImage}=await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1');env.allowLocalModels=false;env.useBrowserCache=true;env.backends.onnx.wasm.numThreads=1;report('下載及初始化備用模型');const model=await pipeline('image-segmentation','Xenova/segformer_b0_clothes',{device:'wasm',dtype:'q8',progress_callback:p=>{if(p.status==='progress')self.postMessage({type:'progress',file:p.file||'',progress:Math.round(p.progress||0)})}});report('辨識衣物');const results=await model(new RawImage(new Uint8ClampedArray(m.rgb),m.width,m.height,3),{subtask:'semantic'});return results.filter(r=>r.mask&&r.mask.data).map(r=>({label:r.label,width:r.mask.width,height:r.mask.height,channels:r.mask.channels||1,data:new Uint8Array(r.mask.data),confidence:typeof r.score==='number'?r.score:undefined}))}
self.onmessage=async({data:m})=>{if(m.type!=='segment')return;engine=m.engine||'direct';try{const masks=engine==='direct'?await direct(m):await transformers(m);self.postMessage({type:'result',masks},masks.map(x=>x.data.buffer))}catch(e){self.postMessage({type:'error',engine,stage:phase,message:String(e?.message||e).slice(0,1200)})}};
