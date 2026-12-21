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
      const settings = {theme:"liquidglass", opacity:85, peer_limit:64, folder:"/Users/example/Downloads/Torrents",seed:false,notify:true};
      const items = [
        {id:"a",name:"Northern Skies · 4K restoration",kind:"Video",bytes:2920577762,total:4294967296,down:8.6,up:0.34,status:"Downloading"},
        {id:"b",name:"Coastal Survey · Pacific atlas",kind:"Archive",bytes:859832320,total:859832320,done:true,seed:true,up:2.4,status:"✓ Complete"},
        {id:"c",name:"Birdsong · Estuary field recordings",kind:"Folder",bytes:178257920,total:524288000,down:3.2,up:0.12,status:"Downloading"},
        {id:"d",name:"Alpine trails · Offline maps",kind:"Archive",bytes:398458880,total:524288000,paused:true,status:"Paused"},
        {id:"e",name:"City lights · Short film",kind:"Video",bytes:671088640,total:671088640,done:true,seed:false,status:"✓ Complete"}
      ];
      window.__TAURI__ = {core:{invoke:async (name,args) => {
        if (name === "snapshot") return structuredClone({settings,items,mac:true,version:"1.2.3"});
        if (name === "save_settings") return Object.assign(settings,args.settings);
        if (name === "add" || name === "drop_file") return "duplicate";
        if (name === "action") { const t=items.find(i=>i.id===args.id); if (args.action==="seed") t.seed=true; if (args.action==="resume") { t.error=null; t.status="Checking files"; } return; }
        throw Error("Unexpected command " + name);
      }}};
    });
    await page.clock.install();
    await page.goto(pathToFileURL(path.resolve("ui/index.html")).href);
    await page.locator("article").first().waitFor();
    assert.equal(await page.locator("article").count(),5);
    assert.equal(await page.locator("body").getAttribute("data-theme"),"liquidglass");
    assert.equal(await page.locator("body").getAttribute("data-platform"),"mac");
    assert.match(await page.locator("article").nth(0).locator(".details").textContent(),/8\.6\sMiB\/s/);
    assert.match(await page.locator("article").nth(1).locator(".details").textContent(),/2\.4\sMiB\/s/);
    assert.match(await page.locator("article").nth(2).locator(".details").textContent(),/3\.2\sMiB\/s/);
    assert.equal(await page.locator("article").nth(2).locator("strong").getAttribute("aria-label"),"Birdsong · Estuary field recordings");
    assert.equal(await page.locator("article").nth(2).locator("strong").evaluate(e => getComputedStyle(e).webkitLineClamp),"2");
    const paused = page.locator("article").nth(3);
    assert.equal(await paused.locator(".status").textContent(),"Paused");
    await page.keyboard.press("Escape");
    await page.locator("#about").click();
    assert.match(await page.locator("#content").textContent(),/1\.2\.3/);
    await page.keyboard.press("Escape");
    await page.setViewportSize({width:900,height:650});
    await page.locator("#settings").click();
    assert.equal(await page.evaluate(()=>document.activeElement.id),"theme");
    assert.equal((await page.locator("dialog").boundingBox()).width,640);
    assert.equal(await page.locator("#opacity").inputValue(),"85");
    await page.locator("#opacity").press("End");
    await page.clock.fastForward(2100);
    const alpha = () => page.evaluate(()=>{
      const ctx = document.createElement("canvas").getContext("2d");
      ctx.fillStyle = getComputedStyle(document.body).backgroundColor;
      ctx.fillRect(0,0,1,1);
      return ctx.getImageData(0,0,1,1).data[3];
    });
    assert.equal(await alpha(),255);
    await page.keyboard.press("Escape");
    await page.waitForFunction(()=>document.body.style.getPropertyValue("--opacity")==="85%");
    await page.locator("#settings").click();
    assert.ok(Math.abs(await alpha()/255 - .85) < .01);
    await page.locator("#opacity").press("ArrowRight");
    await page.getByRole("button",{name:"Save",exact:true}).click();
    await page.locator("#settings").click();
    assert.equal(await page.locator("#opacity").inputValue(),"86");
    await page.locator("#theme").selectOption("finch");
    assert.equal(await page.locator("#opacity").isVisible(),false);
    await page.keyboard.press("Escape");
    await page.setViewportSize({width:390,height:400});
    await page.emulateMedia({colorScheme:"dark"});
    await page.waitForFunction(()=>document.body.dataset.theme==="liquidglass");
    assert.equal(await paused.locator(".status").evaluate(e=>e.scrollHeight<=e.clientHeight),true);
    await page.locator("#settings").click();
    assert.equal(await page.locator("#content").evaluate(e=>e.scrollWidth<=e.clientWidth),true);
    assert.equal(await page.locator("#close").evaluate(e=>e.getBoundingClientRect().bottom<=innerHeight),true);
    await page.keyboard.press("Escape");
    await page.emulateMedia({colorScheme:"light"});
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
    assert.equal(await page.locator("#panel-title").textContent(),"Northern Skies · 4K restoration");
    await page.keyboard.press("Escape");
    fs.mkdirSync("target/ui-check",{recursive:true});
    for (const theme of ["liquidglass","directive","finch","construct"]) {
      await page.locator("#settings").click();
      await page.locator("#theme").selectOption(theme);
      await page.getByRole("button",{name:"Save",exact:true}).click();
      assert.equal(await page.locator("body").getAttribute("data-theme"),theme);
      if (theme === "finch") {
        const fonts = await page.evaluate(async () => {
          const loaded = await document.fonts.load("400 16px Electrolize");
          const weights = [...document.querySelectorAll("h1, h2, .name strong, .done .status, header button")]
            .map(element => getComputedStyle(element).fontWeight);
          const done = getComputedStyle(document.querySelector("article.done"));
          return {loaded:loaded.length, weights, doneBackground:done.backgroundColor, doneShadow:done.boxShadow};
        });
        assert.equal(fonts.loaded,1);
        assert.ok(fonts.weights.every(weight => weight === "400"));
        assert.equal(fonts.doneBackground,"rgba(0, 0, 0, 0)");
        assert.equal(fonts.doneShadow,"none");
      }
      for (const width of [900,390]) {
        await page.setViewportSize({width,height:700});
        await page.evaluate(() => scrollTo(0,0));
        const layout = await page.evaluate(() => ({
          overflow:document.documentElement.scrollWidth > innerWidth,
          tracks:[...document.querySelectorAll("progress")].map(e=>e.getBoundingClientRect().x),
          images:[...document.images].every(e=>e.complete && e.naturalWidth>0)
        }));
        assert.equal(layout.overflow,false); assert.equal(layout.images,true);
        assert.equal(layout.tracks[0],layout.tracks[1]);
        await page.screenshot({path:"target/ui-check/"+theme+"-"+width+".png",fullPage:width===390});
      }
    }
    await page.setViewportSize({width:900,height:700});
    await page.locator("#settings").click();
    await page.locator("#theme").selectOption("liquidglass");
    await page.locator("#opacity").press("ArrowLeft");
    await page.mouse.move(0,0);
    await page.screenshot({path:"target/ui-check/settings-900.png"});
    await page.setViewportSize({width:390,height:400});
    assert.deepEqual(await page.locator("#peer-limit option").allTextContents(),["64 (recommended)","128 (dangerous)"]);
    assert.equal(await page.locator(".notice").isVisible(),false);
    await page.locator("#peer-limit").selectOption("128");
    assert.equal(await page.locator(".notice").isVisible(),true);
    assert.match(await page.locator(".notice").textContent(),/open-file limit/);
    await page.getByRole("button",{name:"Save",exact:true}).click();
    await page.locator("#settings").click();
    assert.equal(await page.locator("#peer-limit").inputValue(),"128");
    assert.equal(await page.locator(".notice").isVisible(),true);
    await page.locator("#close").click();
    await page.locator("#add").click();
    await page.locator("input").fill("magnet:?xt=urn:btih:0123456789012345678901234567890123456789");
    await page.locator("input").press("Enter");
    await page.waitForFunction(() => !document.querySelector("#message").hidden);
    assert.equal(await page.locator("#message").textContent(),"Already downloading this");
    assert.equal(await page.locator("#panel").evaluate(e => e.open),false);
    const magnet = "magnet:?xt=urn:btih:0123456789012345678901234567890123456789";
    await page.evaluate(value => {
      const data = new DataTransfer(); data.setData("text/plain",value);
      document.dispatchEvent(new ClipboardEvent("paste",{clipboardData:data,bubbles:true,cancelable:true}));
    },magnet);
    await page.waitForFunction(() => !document.querySelector("#message").hidden);
    await page.evaluate(value => {
      const data = new DataTransfer(); data.setData("text/plain",value);
      document.dispatchEvent(new DragEvent("drop",{dataTransfer:data,bubbles:true,cancelable:true}));
    },magnet);
    await page.waitForFunction(() => !document.querySelector("#message").hidden);
    await page.locator("article.done .seed:visible").first().click();
    assert.equal(await page.locator("article.done .seed:visible").first().textContent(),"Seed on");
    assert.deepEqual(errors,[]);
    console.log("Passed themes, opacity, compact settings, error recovery, speeds, titles, assets, duplicates, focus, hints and seeding.");
  } finally { await browser.close(); }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
