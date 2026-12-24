// Same local Chrome and Playwright setup as frontend.cjs. No native app or network.
const {chromium} = require("../target/qa/node_modules/playwright-core");
const assert = require("node:assert/strict");
const {pathToFileURL} = require("node:url");
const fixture = require("./fixtures/demo-queue.js");

async function main() {
  const browser = await chromium.launch({channel:"chrome",headless:true});
  try {
    for (const count of [0,60]) {
      const page = await browser.newPage({viewport:{width:900,height:650}});
      const session = await page.context().newCDPSession(page);
      await session.send("Performance.enable");
      async function metrics() {
        const {metrics} = await session.send("Performance.getMetrics");
        return Object.fromEntries(metrics.map(m=>[m.name,m.value]));
      }
      await page.addInitScript(({count,fixture})=>{
        const items = Array.from({length:count},(_,i)=>({...fixture.items[i%fixture.items.length],id:String(i)}));
        const settings = {theme:"liquidglass",opacity:85,folder:fixture.folder};
        window.__TAURI__ = {core:{invoke:async name=>{
          if (name !== "snapshot") throw Error(name);
          return structuredClone({items,settings,mac:true});
        }}};
      },{count,fixture});
      await page.goto(pathToFileURL("ui/index.html").href);
      await page.waitForSelector("#controls:enabled");
      assert.equal(await page.locator("article").count(),count);
      const startup = await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve(performance.now()))));
      const start = await metrics();
      await new Promise(resolve=>setTimeout(resolve,5100));
      const end = await metrics();
      const busy = 100*(end.TaskDuration-start.TaskDuration)/(end.Timestamp-start.Timestamp);
      assert.ok(startup>0 && busy>=0 && end.JSHeapUsedSize>0);
      console.log(count+" rows, "+startup.toFixed(0)+" ms to sampled frame, "+busy.toFixed(2)+"% renderer task time, "+(end.JSHeapUsedSize/1048576).toFixed(1)+" MiB JS heap");
      await page.close();
    }
  } finally { await browser.close(); }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
