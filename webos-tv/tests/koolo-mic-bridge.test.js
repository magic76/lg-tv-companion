const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const path=require("node:path");
const code=fs.readFileSync(path.join(__dirname,"../app/koolo-mic-bridge.js"),"utf8");
function setup(){
 const events={},sent=[],messages=[],phone=[],statuses=[],timers=new Map();
 let seq=0,channel;
 class MessageChannel{
  constructor(){
   this.port1={postMessage:(msg,transfer)=>sent.push({msg,transfer}),close(){this.closed=true}};
   this.port2={};channel=this;
  }
 }
 const window={crypto:{getRandomValues(bytes){bytes.fill(42)}},setTimeout(fn){timers.set(++seq,fn);return seq},clearTimeout(id){timers.delete(id)}};
 vm.runInNewContext(code,{window,Uint8Array,ArrayBuffer,MessageChannel});
 const frame={src:"",addEventListener(name,fn){events[name]=fn},contentWindow:{postMessage(...args){messages.push(args)}}};
 const bridge=window.createKooloMicBridge(frame,packet=>{phone.push(packet);return true},message=>statuses.push(message));
 return {bridge,frame,events,sent,messages,phone,statuses,timers,deliver(type){channel.port1.onmessage({data:{type}})}};
}
test("only fixed HTTPS iframe and ready session can receive existing phone PCM",()=>{
 const t=setup();
 t.bridge.start();assert.equal(t.phone.at(-1).type,"audio_error");
 assert.equal(t.bridge.open(),true);
 assert.match(t.frame.src,/^https:\/\/koolo\.app\/tv\/app\/\?lgMic=[a-f0-9]{32}#\/$/);
 t.events.load();
 assert.equal(t.messages[0][1],"https://koolo.app");
 assert.equal(t.messages[0][0].type,"koolo-lg-mic-v1");
 t.bridge.frame(new ArrayBuffer(4));assert.equal(t.sent.length,0);
 t.deliver("bridge_ready");t.deliver("session_available");
 t.bridge.start();assert.equal(t.sent.at(-1).msg.type,"audio_start");
 t.deliver("audio_ready");assert.equal(t.phone.at(-1).type,"audio_ready");
 const n=t.sent.length;
 t.bridge.frame(new ArrayBuffer(3));t.bridge.frame(new ArrayBuffer(32002));assert.equal(t.sent.length,n);
 const frame=new ArrayBuffer(4);
 t.bridge.frame(frame);assert.equal(t.sent.at(-1).msg.buffer,frame);
 assert.equal(t.sent.at(-1).transfer[0],frame);
 t.bridge.end();assert.equal(t.sent.at(-1).msg.type,"audio_end");
 t.deliver("audio_done");assert.equal(t.phone.at(-1).type,"audio_done");
 t.bridge.frame(frame);assert.equal(t.sent.at(-1).msg.type,"audio_end");
 t.bridge.close();assert.equal(t.frame.src,"about:blank");assert.equal(t.bridge.isOpen(),false);
});
test("disconnection cancels recording and blocks subsequent frames",()=>{
 const t=setup();t.bridge.open();t.events.load();t.deliver("bridge_ready");t.deliver("session_available");
 t.bridge.start();t.deliver("audio_ready");
 t.bridge.disconnect();assert.equal(t.sent.at(-1).msg.type,"audio_cancel");assert.equal(t.phone.at(-1).type,"audio_error");
 t.bridge.frame(new ArrayBuffer(4));assert.equal(t.sent.at(-1).msg.type,"audio_cancel");
 assert.equal(t.timers.size,0);
});
