// Runs the model locally. Only model/runtime files are downloaded.
let model;
self.onmessage=async ({data:m})=>{
  try{
    if(m.type!=='segment')return;
    const {pipeline,env,RawImage}=await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1');
    env.allowLocalModels=false;
    env.useBrowserCache=true;
    env.backends.onnx.wasm.numThreads=1;
    if(!model)model=await pipeline('image-segmentation','Xenova/segformer_b0_clothes',{
      device:'wasm',dtype:'q8',progress_callback:p=>{
        if(p.status==='progress')self.postMessage({type:'progress',file:p.file||'',progress:Math.round(p.progress||0)});
        else if(p.status==='initiate'||p.status==='download')self.postMessage({type:'loading'});
      }
    });
    self.postMessage({type:'running'});
    const inImage=new RawImage(new Uint8ClampedArray(m.rgb),m.width,m.height,3);
    const results=await model(inImage,{subtask:'semantic'});
    const masks=results.filter(r=>r.mask&&r.mask.data).map(r=>({label:r.label,width:r.mask.width,height:r.mask.height,channels:r.mask.channels||1,data:new Uint8Array(r.mask.data)}));
    self.postMessage({type:'result',masks},masks.map(x=>x.data.buffer));
  }catch(e){self.postMessage({type:'error',message:String(e?.message||e)})}
};
