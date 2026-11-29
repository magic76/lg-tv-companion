(function(global){
  'use strict';
  var ORIGIN = 'https://koolo.app';
  // One opt-in iframe and private port; never forward keys, cookies or other
  // companion commands. The existing LAN socket supplies raw 16 kHz PCM16LE.
  function createKooloMicBridge(frame, sendPhone, status) {
    var opened = false, nonce = '', port = null, linked = false, available = false;
    var state = 'idle', timer = null, linkTimer = null;
    function clearTimer() { if (timer !== null) global.clearTimeout(timer); timer = null; }
    function clearLinkTimer() { if (linkTimer !== null) global.clearTimeout(linkTimer); linkTimer = null; }
    function send(type, buffer) {
      if (!port) return false;
      try {
        if (buffer) port.postMessage({type:type,buffer:buffer}, [buffer]);
        else port.postMessage({type:type});
        return true;
      } catch (error) { return false; }
    }
    function cancel(message) {
      var busy = state !== 'idle';
      clearTimer(); state = 'idle';
      if (busy) {
        send('audio_cancel');
        sendPhone({type:'audio_error',message:message});
      }
      if (opened) status(message);
    }
    function wait(ms, message) {
      clearTimer();
      timer = global.setTimeout(function(){cancel(message);}, ms);
    }
    function detach() {
      clearLinkTimer();
      cancel('Koolo 音訊連線已關閉。');
      linked = false; available = false;
      if (port) { port.onmessage = null; try { port.close(); } catch (error) {} port = null; }
    }
    function receive(event) {
      var message = event.data;
      if (!opened || !message || typeof message !== 'object') return;
      if (message.type === 'bridge_ready') {
        clearLinkTimer(); linked = true; status('網頁已連線，請先在 Koolo 開始老師通話。');
      } else if (message.type === 'session_available' && linked) {
        available = true; status('老師通話已啟動，等老師說完後使用手機語音。');
      } else if (message.type === 'session_closed') {
        available = false; cancel('老師通話已結束，請重新開始通話。');
      } else if (message.type === 'audio_ready' && state === 'pending') {
        clearTimer(); state = 'recording';
        if (!sendPhone({type:'audio_ready'})) { cancel('手機已斷線。'); return; }
        status('正在接收手機麥克風…');
        wait(60000, '本次收音已達 60 秒，請重新開始。');
      } else if (message.type === 'audio_done' && state === 'ending') {
        clearTimer(); state = 'idle';
        sendPhone({type:'audio_done'}); status('語音已送出，請等老師回覆。');
      } else if (message.type === 'audio_error' && state !== 'idle') {
        cancel('老師尚未準備好或正在說話，請稍後再試。');
      }
    }
    frame.addEventListener('load', function(){
      if (!opened) return;
      detach();
      status('正在連接 Koolo 網頁…');
      try {
        var channel = new MessageChannel();
        port = channel.port1;
        port.onmessage = receive;
        port.onmessageerror = function(){detach();status('Koolo 音訊橋接失敗。');};
        // Exact target origin protects against iframe navigation to another site.
        frame.contentWindow.postMessage({type:'koolo-lg-mic-v1',nonce:nonce}, ORIGIN, [channel.port2]);
        linkTimer = global.setTimeout(function(){
          if (!linked) status('尚未收到 Koolo 橋接回應；可能是網頁未部署或電視不支援內嵌。');
        }, 10000);
      } catch (error) { detach(); status('此電視無法建立 Koolo 音訊橋接。'); }
    });
    return {
      open:function(){
        if (opened) return true;
        try {
          var bytes = new Uint8Array(16);
          global.crypto.getRandomValues(bytes);
          nonce = Array.prototype.map.call(bytes,function(value){return ('0'+value.toString(16)).slice(-2);}).join('');
          opened = true;
          status('正在載入 Koolo 相容版…');
          frame.src = ORIGIN + '/tv/app/?lgMic=' + nonce + '#/';
          return true;
        } catch (error) { opened = false; status('無法初始化安全的音訊橋接。'); return false; }
      },
      close:function(){
        detach(); opened = false; nonce = ''; frame.src = 'about:blank';
      },
      isOpen:function(){return opened;},
      start:function(){
        if (!opened || !linked || !available || state !== 'idle') {
          sendPhone({type:'audio_error',message:'請先在電視內嵌 Koolo 開始老師通話，並等老師說完。'}); return;
        }
        state = 'pending';
        if (!send('audio_start')) { cancel('Koolo 音訊橋接已中斷。'); return; }
        wait(5000, 'Koolo 尚未確認收音，請重試。');
      },
      frame:function(buffer){
        if (state !== 'recording' || !(buffer instanceof ArrayBuffer) ||
          !buffer.byteLength || buffer.byteLength > 32000 || buffer.byteLength % 2) return;
        if (!send('audio_frame',buffer)) cancel('Koolo 音訊橋接已中斷。');
      },
      end:function(){
        if (state !== 'pending' && state !== 'recording') return;
        state = 'ending';
        if (!send('audio_end')) { cancel('Koolo 音訊橋接已中斷。'); return; }
        wait(5000,'Koolo 尚未確認收音結束。');
      },
      disconnect:function(){cancel('手機連線中斷，請重新配對或連線。');}
    };
  }
  global.createKooloMicBridge = createKooloMicBridge;
})(window);
