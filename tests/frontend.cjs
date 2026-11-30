// Run after installing playwright-core under target/qa (see README).
const {chromium} = require("../target/qa/node_modules/playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {pathToFileURL} = require("node:url");

async function main() {
  const browser = await chromium.launch({channel:"chrome",headless:true});
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror",e => errors.push(e.message));
    await page.addInitScript(() => {
      const settings = {theme:"directive", folder:"/Users/example/Downloads/" + "Long folder name ".repeat(4),seed:false,notify:true};
      const items = [
        {id:"a",name:"Sintel · 4K master",kind:"Video",total:100000000,bytes:68000000,down:1.42,up:0.04,status:"Downloading",done:false,paused:false,seed:false},
        {id:"b",name:"0 A.D. · release bundle",kind:"Game",total:20000000,bytes:20000000,down:0,up:0,status:"✓ Complete",done:true,paused:false,seed:false}
      ];
      window.__TAURI__ = {core:{invoke:async (name,args) => {
        if (name === "snapshot") return structuredClone({settings,items,mac:true});
        if (name === "save_settings") return Object.assign(settings,args.settings);
        if (name === "action") { const t=items.find(i=>i.id===args.id); if (args.action==="seed") t.seed=true; return; }
        throw Error("Unexpected command " + name);
      }}};
    });
    await page.clock.install();
    await page.goto(pathToFileURL(path.resolve("ui/index.html")).href);
    await page.locator("article").first().waitFor();
    assert.equal(await page.locator("article").count(),2);
    assert.equal(await page.locator("body").getAttribute("data-theme"),"directive");
    const hint = page.locator("#hint span");
    const first = await hint.textContent();
    await page.clock.fastForward(15100);
    assert.notEqual(await hint.textContent(),first);
    await page.emulateMedia({reducedMotion:"reduce"});
    const held = await hint.textContent();
    await page.clock.fastForward(31000);
    assert.equal(await hint.textContent(),held);
    await page.locator("#hint").focus();
    await page.keyboard.press("Enter");
    assert.notEqual(await hint.textContent(),held);
    await page.locator(".more").first().focus();
    await page.clock.fastForward(2000);
    assert.equal(await page.locator(".more").first().evaluate(e => e === document.activeElement),true);
    await page.keyboard.press("Enter");
    assert.equal(await page.locator("#panel-title").textContent(),"Sintel · 4K master");
    await page.keyboard.press("Escape");
    fs.mkdirSync("target/ui-check",{recursive:true});
    for (const theme of ["directive","finch","construct"]) {
      await page.locator("#settings").click();
      await page.locator("select").selectOption(theme);
      await page.getByRole("button",{name:"Save",exact:true}).click();
      assert.equal(await page.locator("body").getAttribute("data-theme"),theme);
      for (const width of [900,390]) {
        await page.setViewportSize({width,height:700});
        const layout = await page.evaluate(() => ({
          overflow:document.documentElement.scrollWidth > innerWidth,
          tracks:[...document.querySelectorAll("progress")].map(e=>e.getBoundingClientRect().x),
          images:[...document.images].every(e=>e.complete && e.naturalWidth>0)
        }));
        assert.equal(layout.overflow,false); assert.equal(layout.images,true);
        assert.equal(layout.tracks[0],layout.tracks[1]);
        await page.screenshot({path:"target/ui-check/"+theme+"-"+width+".png"});
      }
    }
    await page.locator("article.done .seed").click();
    assert.equal(await page.locator("article.done .seed").textContent(),"Seed on");
    assert.deepEqual(errors,[]);
    console.log("Passed all six theme/width combinations, assets, focus, hints and seeding controls.");
  } finally { await browser.close(); }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
