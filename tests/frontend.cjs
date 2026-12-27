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
    await page.addInitScript(({folder,items}) => {
      const settings = {theme:"liquidglass", opacity:85, peer_limit:64, folder,seed:false,notify:true,auto_select_all:true};
      window.demoItems = items;
      let suspended = false;
      window.__TAURI__ = {
        event:{listen:async (_,receive)=>{window.externalOpen=receive;}},
        core:{invoke:async (name,args) => {
        if (name==="imports") return (window.pendingImports || []).splice(0);
        if (name==="add") window.lastAdded=args.source;
        if (name === "snapshot") return structuredClone({settings,items,suspended,mac:true,version:"1.2.3"});
        if (name === "control") {
          if (args.action==="slow") settings.slow=!settings.slow;
          else suspended=args.action==="pause_all";
          return;
        }
        if (name === "choices") return [{index:0,path:"docs/a",bytes:3},{index:2,path:"media/b",bytes:7}];
        if (name === "choose") { window.selection=args.selection; return; }
        if (name === "save_settings") return Object.assign(settings,args.settings);
        if (name === "add" || name === "drop_file") return "duplicate";
        if (name === "action") { const t=items.find(i=>i.id===args.id); if (args.action==="seed") t.seed=true; if (args.action==="pause") { t.paused=true; t.status="Paused"; } if (args.action==="resume") { t.paused=false; t.error=null; t.status="Downloading"; } return; }
        throw Error("Unexpected command " + name);
      }}};
    }, require("./fixtures/demo-queue.js"));
    await page.clock.install();
    await page.goto(pathToFileURL(path.resolve("ui/index.html")).href);
    await page.locator("article").first().waitFor();
    assert.equal(await page.locator("article").count(),5);
    assert.equal(await page.locator("body").getAttribute("data-theme"),"liquidglass");
    assert.equal(await page.locator("body").getAttribute("data-platform"),"mac");
    const styles = fs.readFileSync(path.resolve("ui/style.css"),"utf8");
    assert.match(styles,/progress::-webkit-progress-value\s*\{\s*transition:\s*width 180ms var\(--ease-out\)/);
    assert.match(styles,/@media \(prefers-reduced-motion:\s*reduce\)[\s\S]*?progress::-webkit-progress-value[^}]*transition:\s*none/);
    await page.emulateMedia({reducedMotion:"reduce"});
    assert.equal(await page.locator("#message").evaluate(e=>getComputedStyle(e).transitionDuration),"0.12s");
    assert.equal(await page.locator("#message").evaluate(e=>getComputedStyle(e).transform),"none");
    await page.emulateMedia({reducedMotion:"no-preference"});
    assert.match(await page.locator("article").nth(0).locator(".details").textContent(),/8\.6\sMiB\/s/);
    assert.match(await page.locator("article").nth(1).locator(".details").textContent(),/2\.4\sMiB\/s/);
    assert.match(await page.locator("article").nth(2).locator(".details").textContent(),/3\.2\sMiB\/s/);
    assert.equal(await page.locator("article").nth(2).locator("strong").getAttribute("aria-label"),"Birdsong · Estuary field recordings");
    assert.equal(await page.locator("article").nth(2).locator("strong").evaluate(e => getComputedStyle(e).webkitLineClamp),"2");
    assert.equal(await page.locator("article").nth(0).locator(".track small").textContent(),"↓ 68%");
    assert.equal(await page.locator("article").nth(1).locator(".track small").textContent(),"↑ Seeding");
    const paused = page.locator("article").nth(3);
    assert.equal(await paused.locator(".track small").textContent(),"Ⅱ Paused");
    await page.keyboard.press("Escape");
    await page.locator("#about").click();
    assert.match(await page.locator("#content").textContent(),/1\.2\.3/);
    await page.keyboard.press("Escape");
    await page.setViewportSize({width:900,height:650});
    await page.locator("#settings").click();
    assert.equal(await page.evaluate(()=>document.activeElement.id),"theme");
    assert.equal((await page.locator("dialog").boundingBox()).width,640);
    assert.equal(await page.locator("#opacity").inputValue(),"85");
    assert.equal(await page.locator("#auto-select-all").isChecked(),true);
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
    assert.equal(await page.locator("#down_limit").getAttribute("placeholder"),"Unlimited");
    await page.locator("#down_limit").fill("2");
    await page.getByRole("button",{name:"Save",exact:true}).click();
    assert.equal(await page.evaluate(()=>document.activeElement.id),"down_limit");
    assert.match(await page.locator("#down_limit-error").textContent(),/16 KiB/);
    await page.locator("#down_limit").fill("256");
    await page.locator("#ratio_limit").fill("1.5");
    await page.locator("#opacity").press("ArrowRight");
    await page.locator("#auto-select-all").uncheck();
    await page.getByRole("button",{name:"Save",exact:true}).click();
    await page.locator("#settings").click();
    assert.equal(await page.locator("#down_limit").inputValue(),"256");
    assert.equal(await page.locator("#ratio_limit").inputValue(),"1.5");
    assert.equal(await page.locator("#opacity").inputValue(),"86");
    assert.equal(await page.locator("#auto-select-all").isChecked(),false);
    await page.locator("#auto-select-all").check();
    await page.getByRole("button",{name:"Save",exact:true}).click();
    await page.locator("#settings").click();
    assert.equal(await page.locator("#auto-select-all").isChecked(),true);
    await page.locator("#theme").selectOption("finch");
    assert.equal(await page.locator("#opacity").isVisible(),false);
    await page.keyboard.press("Escape");
    await page.setViewportSize({width:390,height:400});
    await page.locator("#settings").click();
    await page.locator("#theme").selectOption("liquidglass");
    await page.getByRole("button",{name:"Save",exact:true}).click();
    async function checkRates(glass) {
      const colors = await page.evaluate(()=>[".details","#rates"].map(selector=>{
        const parent = document.querySelector(selector);
        return [".download",".upload"].map(key=>getComputedStyle(parent.querySelector(key)).color);
      }));
      for (const [down,up] of colors) assert.equal(down!==up,glass);
      if (glass) assert.deepEqual(colors[0],colors[1]);
    }
    await page.emulateMedia({colorScheme:"dark"});
    await checkRates(true);
    await page.waitForFunction(()=>document.body.dataset.theme==="liquidglass");
    assert.equal(await paused.locator(".track small").evaluate(e=>e.scrollHeight<=e.clientHeight),true);
    await page.locator("#settings").click();
    assert.equal(await page.locator("#content").evaluate(e=>e.scrollWidth<=e.clientWidth),true);
    assert.equal(await page.locator("#close").evaluate(e=>e.getBoundingClientRect().bottom<=innerHeight),true);
    await page.keyboard.press("Escape");
    await page.emulateMedia({colorScheme:"light"});
    assert.match(await page.locator("#rates").textContent(), /11\.8.*2\.9/);
    assert.match(await page.locator(".details").first().textContent(), /min.*left/);
    await page.keyboard.press("Control+f");
    await page.locator("#search").fill("birdsong");
    assert.equal(await page.locator("article:visible").count(),1);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Space");
    await page.waitForFunction(()=>document.querySelector("article:not([hidden]) .track small").textContent==="Ⅱ Paused");
    await page.keyboard.press("Space");
    await page.waitForFunction(()=>document.querySelector("article:not([hidden]) .track small").textContent.startsWith("↓ "));
    await page.keyboard.press("Enter");
    assert.match(await page.locator("#panel-title").textContent(),/Birdsong/);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await page.evaluate(()=>{ window.savedItems=structuredClone(window.demoItems); window.demoItems.length=0; });
    await page.clock.fastForward(1500);
    await page.locator("#hint").waitFor();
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
    await page.evaluate(()=>window.demoItems.push(...window.savedItems));
    await page.evaluate(()=>refresh());
    await page.locator("article").first().focus();
    await page.keyboard.press("Enter");
    assert.ok(await page.locator("#panel").isVisible());
    assert.equal(await page.getByRole("button",{name:"Download now"}).count(),0);
    assert.ok(await page.locator(".transfer .glyph").count()>=4);
    await page.keyboard.press("Escape");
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
      await checkRates(theme==="liquidglass");
      if (theme === "finch") {
        const fonts = await page.evaluate(async () => {
          const loaded = await document.fonts.load("400 16px Electrolize");
          const weights = [...document.querySelectorAll("h1, h2, .name strong, .done .track small, header button")]
            .map(element => getComputedStyle(element).fontWeight);
          const done = getComputedStyle(document.querySelector("article.done"));
          return {loaded:loaded.length, weights, doneBackground:done.backgroundColor, doneShadow:done.boxShadow};
        });
        assert.equal(fonts.loaded,1);
        assert.ok(fonts.weights.every(weight => weight === "400"));
        assert.equal(fonts.doneBackground,"rgba(0, 0, 0, 0)");
        assert.equal(fonts.doneShadow,"none");
      }
      for (const width of [900,390,320]) {
        await page.setViewportSize({width,height:700});
        await page.evaluate(() => scrollTo(0,0));
        const layout = await page.evaluate(() => ({
          overflow:document.documentElement.scrollWidth > innerWidth,
          tracks:[...document.querySelectorAll(".track")].map(e=>e.getBoundingClientRect().x),
          labelsFit:[...document.querySelectorAll(".track small")].every(e=>e.scrollWidth<=e.clientWidth),
          images:[...document.images].every(e=>e.complete && e.naturalWidth>0)
        }));
        assert.equal(layout.overflow,false); assert.equal(layout.images,true); assert.equal(layout.labelsFit,true);
        assert.equal(layout.tracks[0],layout.tracks[1]);
        if (width !== 320) await page.screenshot({path:"target/ui-check/"+theme+"-"+width+".png",fullPage:false});
      }
    }
    await page.locator("html").evaluate(e=>e.dir="rtl");
    const rtl = await page.evaluate(()=>({
      overflow:document.documentElement.scrollWidth>innerWidth,
      direction:getComputedStyle(document.querySelector("progress")).direction,
      name:document.querySelector("article .name").getBoundingClientRect(),
      track:document.querySelector("article .track").getBoundingClientRect()
    }));
    assert.equal(rtl.overflow,false);
    assert.equal(rtl.direction,"rtl");
    assert.equal(rtl.name.right,rtl.track.right);
    await page.locator("html").evaluate(e=>e.dir="ltr");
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
    await page.locator("form input").fill("magnet:?xt=urn:btih:0123456789012345678901234567890123456789");
    await page.locator("form input").press("Enter");
    await page.waitForFunction(() => !document.querySelector("#message").hidden);
    assert.equal(await page.locator("#message").textContent(),"Already downloading this");
    await page.waitForFunction(() => document.querySelector("#message").classList.contains("visible"));
    await page.evaluate(()=>toast("Updated notice"));
    assert.equal(await page.locator("#message").textContent(),"Updated notice");
    assert.equal(await page.locator("#message").evaluate(e=>e.classList.contains("visible")),true);
    await page.clock.fastForward(7000);
    assert.equal(await page.locator("#message").evaluate(e=>e.classList.contains("exiting")),false);
    await page.clock.fastForward(1000);
    assert.equal(await page.locator("#message").evaluate(e=>e.classList.contains("exiting")),true);
    await page.evaluate(()=>toast("Replacement notice"));
    assert.equal(await page.locator("#message").evaluate(e=>!e.hidden && e.classList.contains("visible") && !e.classList.contains("exiting")),true);
    await page.clock.fastForward(160);
    assert.equal(await page.locator("#message").evaluate(e=>!e.hidden && e.classList.contains("visible")),true);
    await page.clock.fastForward(7000);
    assert.equal(await page.locator("#message").evaluate(e=>e.classList.contains("exiting")),false);
    await page.clock.fastForward(1000);
    assert.equal(await page.locator("#message").evaluate(e=>e.classList.contains("exiting")),true);
    await page.locator("#message").evaluate(e=>e.dispatchEvent(new TransitionEvent("transitionend",{propertyName:"opacity",bubbles:true})));
    assert.equal(await page.locator("#message").evaluate(e=>e.hidden),true);
    await page.evaluate(()=>toast("Fallback notice"));
    await page.waitForFunction(() => document.querySelector("#message").classList.contains("visible"));
    await page.clock.fastForward(8000);
    assert.equal(await page.locator("#message").evaluate(e=>e.classList.contains("exiting")),true);
    await page.clock.fastForward(160);
    assert.equal(await page.locator("#message").evaluate(e=>e.hidden),true);
    assert.equal(await page.locator("#panel").evaluate(e => e.open),false);
    const magnet = "magnet:?xt=urn:btih:0123456789012345678901234567890123456789";
    const external = magnet+"&dn=Northern+Skies"+"&tr=udp%3A%2F%2Ftracker.example.org%3A8000%2Fannounce".repeat(40);
    await page.setViewportSize({width:390,height:400});
    for (const theme of ["liquidglass","finch","directive","construct"]) {
      await page.evaluate(async({external,theme})=>{
        const s=await window.__TAURI__.core.invoke("snapshot");
        s.settings.theme=theme;
        await window.__TAURI__.core.invoke("save_settings",{settings:s.settings});
        await refresh();
        window.pendingImports=[external];
        window.externalOpen();
      },{external,theme});
      await page.locator(".source-name").waitFor();
      assert.equal(await page.locator(".source-name").textContent(),"Northern Skies");
      assert.equal(await page.evaluate(()=>document.activeElement.id),"close");
      await page.locator("#content summary").click();
      const confirm = page.locator(".dialog-actions .primary");
      const rect = await confirm.boundingBox();
      assert.ok(rect.y+rect.height<=400 && rect.x+rect.width<=390);
      assert.equal(rect.y,(await page.locator("#close").boundingBox()).y);
      assert.ok(await page.locator("#content").evaluate(e=>e.scrollHeight>e.clientHeight));
      await page.locator("#content").evaluate(e=>e.scrollTop=e.scrollHeight);
      assert.deepEqual(await confirm.boundingBox(),rect);
      await confirm.click();
      assert.equal(await page.evaluate(()=>window.lastAdded),external);
      await page.locator("#panel").waitFor({state:"hidden"});
    }
    await page.locator(".more").first().click();
    await page.locator("#content .danger").click();
    assert.equal(await page.locator(".dialog-actions .danger").textContent(),"Delete files");
    assert.equal(await page.evaluate(()=>document.activeElement.id),"close");
    await page.keyboard.press("Escape");
    await page.locator("#about").click();
    assert.equal(await page.locator(".dialog-actions button").count(),1);
    await page.keyboard.press("Escape");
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
    await page.evaluate(()=>{
      const data = new DataTransfer();
      for (const name of ["bad.txt","ok.torrent"]) data.items.add(new File(["demo"],name));
      document.dispatchEvent(new DragEvent("drop",{dataTransfer:data,bubbles:true,cancelable:true}));
    });
    await page.waitForFunction(()=>document.querySelector("#message").textContent.includes("1 duplicates · 1 failed"));
    await page.evaluate(async ()=>{
      window.demoItems[0].error = {summary:"Identity changed",details:"/example/demo",recheck:true};
      await refresh();
    });
    assert.equal(await page.locator("article").first().locator(".track small").textContent(),"Needs attention");
    await page.getByRole("button",{name:/Review.*Northern/}).click();
    assert.match(await page.locator("#content").textContent(),/may overwrite/);
    assert.equal(await page.getByRole("button",{name:"Recheck and resume"}).count(),1);
    await page.keyboard.press("Escape");
    for (const theme of ["liquidglass","directive","finch","construct"]) {
      await page.evaluate(async theme=>{
        const s=await window.__TAURI__.core.invoke("snapshot");
        s.settings.theme=theme;
        s.items=Object.keys(icon).map((kind,i)=>({...s.items[0],id:String(i),kind}));
        render(s);
        await Promise.all([...document.querySelectorAll("article img")].map(img=>img.decode()));
      },theme);
    }
    await page.evaluate(()=>refresh());
    for (const name of ["Pause all","Paused · Resume all","Turn on slow mode","Slow · Turn off slow mode"]) {
      await page.getByRole("button",{name,exact:true}).click();
    }
    await page.evaluate(async()=>{
      Object.assign(window.demoItems[0],{error:null,choosing:true,status:"Choose files"});
      await refresh();
    });
    await page.locator(".more").first().click();
    await page.getByRole("button",{name:"Choose files…",exact:true}).click();
    assert.equal(await page.evaluate(()=>document.activeElement.id),"file-filter");
    assert.match(await page.locator("#selection").textContent(),/2 of 2 selected · 10/);
    await page.fill("#file-filter","docs");
    assert.equal(await page.locator("#file-list details:visible").count(),1);
    await page.locator("#clear-files").click();
    assert.match(await page.locator("#selection").textContent(),/1 of 2 selected · 7/);
    await page.fill("#file-filter","");
    await page.getByRole("button",{name:"Clear",exact:true}).click();
    await page.getByRole("button",{name:"Download selected"}).click();
    assert.match(await page.locator("#content [role=alert]").textContent(),/at least one/);
    await page.locator(".file-choice input").last().check();
    await page.getByRole("button",{name:"Download selected"}).click();
    assert.deepEqual(await page.evaluate(()=>window.selection),[2]);
    await page.evaluate(async()=>{
      Object.assign(window.demoItems[0],{choosing:true,status:"Choose files"});
      await refresh();
    });
    await page.locator(".more").first().click();
    await page.getByRole("button",{name:"Choose files…",exact:true}).click();
    await page.evaluate(async()=>{
      Object.assign(window.demoItems[0],{choosing:false,status:"Downloading"});
      await refresh();
    });
    assert.equal(await page.locator("#panel").evaluate(e=>e.open),false);
    assert.deepEqual(errors,[]);
    console.log("Passed themes, settings, file selection, error recovery, speeds, titles, assets, duplicates, focus, hints and seeding.");
  } finally { await browser.close(); }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
