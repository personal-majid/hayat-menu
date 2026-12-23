// Repo test suites (tests/*.test.js) do not blank the Firebase config: run them with  node -r ./tools/harness/offline-preload.cjs tests/counter.test.js
// so their pages can never reach the live h-menu project (Google hosts mapped to a dead port). Uses $CHROME_PATH when set.
const pw=require('playwright'); const orig=pw.chromium.launch.bind(pw.chromium);
pw.chromium.launch=(o={})=>orig(Object.assign({},o,{executablePath:o.executablePath||process.env.CHROME_PATH,args:[...(o.args||[]),'--no-sandbox','--host-resolver-rules=MAP *.googleapis.com 127.0.0.1:9, MAP *.gstatic.com 127.0.0.1:9, MAP *.firebaseio.com 127.0.0.1:9, MAP *.firebaseapp.com 127.0.0.1:9, MAP *.google.com 127.0.0.1:9']}));
