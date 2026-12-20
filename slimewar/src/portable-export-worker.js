import { encodePortableSlotSnapshot } from './portable.js';

self.onmessage=({data:snapshot})=>{
  try{
    const code=encodePortableSlotSnapshot(snapshot);
    self.postMessage({code,bytes:new TextEncoder().encode(code).length});
  }catch(error){self.postMessage({error:error.message});}
};
