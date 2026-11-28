// Isolated Electron utility process for MiraCode extensions.
// IMPORTANT: utilityProcess isolates crashes, not malicious Node.js capabilities.
// Only install trusted extension packages. A hardened sandbox requires a separate runtime.
const handlers=new Map();
let activated=null;
const api=Object.freeze({
  commands:Object.freeze({registerCommand(id,callback){if(typeof id!=='string'||typeof callback!=='function')throw Error('Invalid command');handlers.set(id,callback);return {dispose(){handlers.delete(id);}};}}),
  window:Object.freeze({showMessage(message){process.parentPort.postMessage({type:'message',message:String(message)});}})
});
process.parentPort.on('message',async({data:msg})=>{
  const {requestId,type}=msg;
  try{
    let result=null;
    if(type==='activate'){
      // CommonJS is used for deterministic loading from userData in packaged apps.
      const extension=require(msg.entry);
      if(typeof extension.activate!=='function')throw Error('Extension must export activate(mira)');
      activated=extension;
      await extension.activate(api);
    }else if(type==='execute'){
      const handler=handlers.get(msg.command);if(!handler)throw Error('Command not registered by extension');
      result=await handler();
      if(result!==undefined)result=JSON.parse(JSON.stringify(result));
    }else throw Error('Unknown request');
    process.parentPort.postMessage({type:'response',requestId,result});
  }catch(error){process.parentPort.postMessage({type:'response',requestId,error:String(error.message||error)});}
});
