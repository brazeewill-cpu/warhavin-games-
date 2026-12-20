import { decodePortableSave } from './portable.js';

self.onmessage=({data:code})=>{
  let decoded;
  try{decoded=decodePortableSave(code);}
  catch(error){self.postMessage({error:error.message});return;}
  self.postMessage({decoded});
};
