self.exports={};
importScripts('./vendor/vision_bundle.js');
let tracker;
self.onmessage=async({data})=>{
 try{
  if(data.type==='init'){
   const files=await exports.FilesetResolver.forVisionTasks(new URL('./vendor/',self.location.href).href);
   tracker=await exports.HandLandmarker.createFromOptions(files,{baseOptions:{modelAssetPath:new URL('./models/hand_landmarker.task',self.location.href).href,delegate:'CPU'},runningMode:'VIDEO',numHands:2,minHandDetectionConfidence:.6,minHandPresenceConfidence:.6,minTrackingConfidence:.6});
   postMessage({type:'ready'});return;
  }
  if(data.type==='frame'&&tracker){
   try{const r=tracker.detectForVideo(data.bitmap,data.timestamp);postMessage({type:'result',timestamp:data.timestamp,hands:r.landmarks.map((points,i)=>({points,world:r.worldLandmarks[i],side:r.handedness[i]?.[0]?.categoryName||'Unknown',score:r.handedness[i]?.[0]?.score||0}))});}
   finally{data.bitmap.close();}
  }
 }catch(e){data.bitmap?.close();postMessage({type:'error',message:String(e.message||e)});}
};


