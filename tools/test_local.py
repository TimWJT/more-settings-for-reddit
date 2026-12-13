"""Reddit regression checks, entirely on loopback in a disposable Firefox profile.

Run with uv run --no-project --with selenium python tools/test_local.py
"""
import json
import tempfile
import threading
import time
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from selenium import webdriver
from selenium.webdriver.firefox.service import Service
from selenium.webdriver.support.ui import WebDriverWait

ROOT = Path(__file__).resolve().parents[1]
UUID = "5c1e2d3a-8b7f-4e61-9a2c-3d4e5f6a7b8c"
PAGE = b"""<!doctype html><html><body>
<div id="right-sidebar-container"><span hidden>Hidden</span></div>
<a href="/r/fruit/" id="fruit" onclick="this.dataset.clicked=this.href;return false">Fruit</a>
<shreddit-post post-title="Apple"><div data-aspect-ratio-container id="box" style="aspect-ratio:1/1">
<img width="400" height="300"></div></shreddit-post>
<shreddit-comment><details open><span slot="comment">Apple</span></details></shreddit-comment>
</body></html>"""


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/html")
        self.end_headers()
        self.wfile.write(PAGE)


def package(path):
    manifest = json.loads((ROOT / "manifest.json").read_text())
    manifest["content_scripts"][0]["matches"] = ["http://127.0.0.1/*"]
    manifest["host_permissions"].append("http://127.0.0.1/*")
    with zipfile.ZipFile(path, "w") as z:
        z.writestr("manifest.json", json.dumps(manifest))
        for f in [*ROOT.glob("*.js"), *ROOT.glob("*.css"), *ROOT.glob("*.html"),
                  ROOT / "icon.svg", *ROOT.glob("rules/*.json")]:
            src = f.read_text(encoding="utf-8")
            if f.name == "content.js":
                # Counters only in the temporary test package.
                src = src.replace("function layoutCheck() {", """function layoutCheck() {
                  html.dataset.checks = (+html.dataset.checks || 0) + 1;""")
                src = src.replace("function handle(el) {", """function handle(el) {
                  el.dataset.visits = (+el.dataset.visits || 0) + 1;""")
                src = src.replace("browser.storage.local.get(MSR_DEFAULTS).then((s)", """
                  browser.storage.local.get(MSR_DEFAULTS).then(async snapshot => {
                    if (location.search === '?delay') {
                      await browser.storage.local.set({enabled:false});
                      await new Promise(resolve=>setTimeout(resolve,200));
                      html.dataset.staleRead = 'done';
                    }
                    return snapshot;
                  }).then((s)""")
            if f.name == "popup.js":
                src = src.replace("await browser.storage.local.set(obj);", """
                  if (document.body.dataset.reject) throw Error('test rejection');
                  await browser.storage.local.set(obj);""")
            z.writestr(f.relative_to(ROOT).as_posix(), src)
    return manifest["browser_specific_settings"]["gecko"]["id"]


def test(d, addon, url):
    d.install_addon(str(addon), temporary=True)
    print("Firefox", d.capabilities["browserVersion"])
    web = d.current_window_handle
    wait = WebDriverWait(d, 8, poll_frequency=0.05)
    js = d.execute_script

    def check(name, expr):
        wait.until(lambda _: js("return " + expr), message=name)
        print("PASS", name, flush=True)

    def popup():
        with d.context(d.CONTEXT_CHROME):
            js("""gBrowser.addTab(arguments[0], {
                triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal()})""",
               f"moz-extension://{UUID}/popup.html")
        ext = wait.until(lambda _: next((t for t in d.window_handles if t != web), None))
        d.switch_to.window(ext)
        check("popup ready", "!!document.querySelector('textarea')")
        return ext

    def settings(**values):
        d.switch_to.window(ext)
        d.execute_async_script("browser.storage.local.set(arguments[0]).then(arguments[1])", values)
        d.switch_to.window(web)

    popup()
    edit = """const ta = document.querySelector('[aria-label="Block words"]');
      ta.value=arguments[0]; ta.dispatchEvent(new Event('input'));"""
    js(edit, "pear")
    d.close()
    d.switch_to.window(web)
    ext = popup()
    check("draft survives immediate close", """document.querySelector('[aria-label="Block words"]').value === 'pear'""")
    js("document.body.dataset.reject='1'; document.getElementById('power').click()")
    check("failed switch rolls back", """!document.getElementById('save-error').hidden &&
        document.getElementById('power').getAttribute('aria-checked')==='true'""")
    js(edit, "kiwi")
    check("failed draft preserved", """document.querySelector('[aria-label="Block words"]').value === 'kiwi'""")
    js("delete document.body.dataset.reject; document.getElementById('retry-save').click()")
    check("retry succeeds", "document.getElementById('save-error').hidden && document.body.classList.contains('off')")
    settings(enabled=True, feedSort="new")
    d.get(url)
    classes = "document.documentElement.classList"
    check("empty sidebar", classes + ".contains('msr-right-empty')")
    time.sleep(0.8)
    count = js("return +document.documentElement.dataset.checks")
    time.sleep(2.2)
    check("idle layout checks stop", f"+document.documentElement.dataset.checks === {count}")
    js("document.querySelector('#right-sidebar-container span').hidden=false")
    check("late card visible", classes + ".contains('msr-rfold')")
    js("document.getElementById('right-sidebar-container').replaceWith(Object.assign(document.createElement('div'),{id:'right-sidebar-container'}))")
    check("sidebar replacement", classes + ".contains('msr-right-empty')")
    js("history.pushState({}, '', '/r/test/comments/1'); document.body.append(document.createElement('section'))")
    check("SPA route", classes + ".contains('msr-on-post')")
    js("history.back()")
    check("back navigation", classes + ".contains('msr-at-home')")
    d.find_element("id", "fruit").click()
    check("sort applies only to click", "fruit.dataset.clicked.endsWith('/r/fruit/new/') && fruit.getAttribute('href') === '/r/fruit/'")
    check("original ratio left intact", "box.style.aspectRatio==='1 / 1' && getComputedStyle(box).aspectRatio === '400 / 300'")
    js("box.style.aspectRatio = '5 / 4'")
    settings(uncroppedImages=False)
    check("feature off restores site ratio", "getComputedStyle(box).aspectRatio==='5 / 4'")
    settings(uncroppedImages=True)
    check("image feature on again", "getComputedStyle(box).aspectRatio==='400 / 300'")
    js("""document.querySelector('shreddit-post').setAttribute('post-title','Kiwi');
       document.querySelector('[slot="comment"]').firstChild.data='Kiwi';""")
    check("late title and text", "document.querySelectorAll('[data-msr-blocked]').length===2")
    js("""const wrap=document.createElement('div');document.body.append(wrap);
        for(let i=0;i<1000;i++){
          const c=document.createElement('shreddit-comment');wrap.append(c);
          c.innerHTML='<details><span slot="comment">Kiwi</span></details>';
        }""")
    check("all 1000 filtered", "document.querySelectorAll('[data-msr-blocked]').length===1002")
    check("one visit per nested addition", """document.querySelectorAll('div > shreddit-comment[data-visits="1"]').length===1000""")
    settings(enabled=False)
    check("power off", """!document.documentElement.className.includes('msr-') &&
        getComputedStyle(box).aspectRatio==='5 / 4' && getComputedStyle(document.querySelector('shreddit-post')).display!=='none'""")
    settings(enabled=True, blockedWords=[])
    check("power on with list cleared", classes + ".contains('msr-on') && !document.querySelector('[data-msr-blocked]')")
    js("""const c = document.querySelector('shreddit-comment');
       c.setAttribute('author','AutoModerator'); c.querySelector('details').open=true;""")
    settings(collapseAutoMod=True)
    check("fold AutoMod", "!document.querySelector('details').open")
    settings(collapseAutoMod=False)
    check("restore AutoMod", "document.querySelector('details').open")
    d.get(url + '?delay')
    check("new power state wins over stale startup read",
          "document.documentElement.dataset.staleRead==='done' && !document.documentElement.className.includes('msr-')")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp, ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        addon = Path(tmp) / "test.zip"
        ext_id = package(addon)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        opts = webdriver.FirefoxOptions()
        opts.add_argument("-headless")
        opts.set_preference("extensions.webextensions.uuids", json.dumps({ext_id: UUID}))
        with webdriver.Firefox(options=opts, service=Service(service_args=["--allow-system-access"])) as driver:
            test(driver, addon, f"http://127.0.0.1:{server.server_port}/")
        server.shutdown()
