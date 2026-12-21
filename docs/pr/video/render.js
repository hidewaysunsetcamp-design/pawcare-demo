// 使い方: node docs/pr/video/render.js story-motion 1080 1920
// ローカルサーバー（python3 -m http.server 8765）を起動しておく。GSAP の時間を1コマずつ進めて撮り、MP4 にする。
const {chromium}=require('playwright');const {execFileSync}=require('child_process');const fs=require('fs');const path=require('path');
const [name='story-motion',w='1080',h='1920']=process.argv.slice(2);const FPS=30;
(async()=>{const dir=fs.mkdtempSync('/tmp/frames-');const b=await chromium.launch();
const p=await b.newPage({viewport:{width:+w,height:+h}});
await p.goto('http://localhost:8765/docs/pr/video/'+name+'.html');await p.evaluate(()=>document.fonts.ready);await p.waitForTimeout(600);
const dur=await p.evaluate(()=>TL.duration());const n=Math.ceil(dur*FPS);
for(let i=0;i<=n;i++){await p.evaluate(t=>{TL.seek(t,false)},i/FPS);await p.screenshot({path:path.join(dir,String(i).padStart(4,'0')+'.png')});}
await b.close();
const out=path.join(__dirname,name+'.mp4');
execFileSync('ffmpeg',['-y','-loglevel','error','-framerate',String(FPS),'-i',path.join(dir,'%04d.png'),'-c:v','libx264','-pix_fmt','yuv420p','-crf','20','-movflags','+faststart',out]);
fs.rmSync(dir,{recursive:true});console.log(out,n+1,'frames',dur.toFixed(1)+'s');})();
