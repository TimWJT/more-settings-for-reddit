# Signed-in check: needs a throwaway folder holding a COPY of Firefox's cookies.sqlite (+ -wal/-shm), passed as
# MSR_PROFILE. Prints which left-menu items show, the top bar, posts after scrolling and a post page.
# Usage: MSR_PROFILE=<copy folder> uv run --no-project --with selenium python -I tools/test_signed_in.py out.png ['{"setting":false}']
# Delete the copy afterwards. Logged-out tests miss things: blocking Reddit's tracking only broke signed-in pages.
import json, os, sys, time
from selenium import webdriver
from selenium.webdriver.common.action_chains import ActionChains
from selenium.webdriver.firefox.options import Options
from selenium.webdriver.firefox.service import Service
from selenium.webdriver.firefox.firefox_profile import FirefoxProfile
EXT = "C:/Users/Tim/Documents/Coding/Browser Extensions/more-settings-for-reddit"
o = Options(); o.add_argument("-headless"); o.set_preference("extensions.webextensions.uuids", json.dumps({"more-settings-for-reddit@timwjt": "5c1e2d3a-8b7f-4e61-9a2c-3d4e5f6a7b8c"})); o.profile = FirefoxProfile(os.environ["MSR_PROFILE"])
d = webdriver.Firefox(options=o, service=Service(service_args=["--allow-system-access"]))
d.set_window_size(1500, 1100)
VIS = r"""
const out={}; const nav=document.querySelector('reddit-sidebar-nav'); if(!nav) return 'NO NAV';
function vis(e){ if(e.getClientRects().length===0) return false; let x=e; while(x){ if(x.nodeType===1 && getComputedStyle(x).display==='none') return false; x = x.parentElement || (x.parentNode instanceof ShadowRoot ? x.parentNode.host : null);} return true; }
function walk(r){ const w=document.createTreeWalker(r, NodeFilter.SHOW_TEXT|NodeFilter.SHOW_ELEMENT); for(let n=w.currentNode;n;n=w.nextNode()){ if(n.nodeType===3){const t=n.nodeValue.replace(/\s+/g,' ').trim(); if(t && t.length<45 && !/^\(\(\)/.test(t)) { const v=vis(n.parentElement); out[t]=(out[t]||false)||v; } } else if(n!==r && n.shadowRoot) walk(n.shadowRoot);} }
walk(nav);
const hdr = {create: !!document.querySelector('#create-post') && vis(document.querySelector('#create-post')), inbox: !!document.querySelector('#notifications-inbox-button') && vis(document.querySelector('#notifications-inbox-button')), advertise: !!document.querySelector('#advertise-button') && vis(document.querySelector('#advertise-button')), chat: !!document.querySelector('#header-action-item-chat-button') && vis(document.querySelector('#header-action-item-chat-button'))};
return {shown: Object.keys(out).filter(k=>out[k]), hidden: Object.keys(out).filter(k=>!out[k]), hdr, posts: document.querySelectorAll('shreddit-post').length};
"""
try:
    d.install_addon(EXT, temporary=True); time.sleep(2)
    if len(sys.argv) > 2:
        UUID = "5c1e2d3a-8b7f-4e61-9a2c-3d4e5f6a7b8c"
        web = d.current_window_handle; before = set(d.window_handles)
        with d.context(d.CONTEXT_CHROME):
            d.execute_script("gBrowser.addTab(arguments[0], {triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal()})", f"moz-extension://{UUID}/popup.html")
        time.sleep(1.5); ext = (set(d.window_handles) - before).pop(); d.switch_to.window(ext)
        d.execute_async_script("const done=arguments[0]; browser.storage.local.set(%s).then(()=>done(1))" % sys.argv[2])
        d.switch_to.window(web)
    d.get("https://www.reddit.com/"); time.sleep(8)
    r = d.execute_script(VIS)
    print("SHOWN :", r["shown"]); print("HIDDEN:", r["hidden"]); print("TOPBAR:", r["hdr"], "posts", r["posts"])
    d.save_screenshot(sys.argv[1])
    for i in range(10):
        ActionChains(d).scroll_by_amount(0, 1500).perform(); time.sleep(0.8)
    time.sleep(2)
    print("after scroll posts:", d.execute_script("return document.querySelectorAll('shreddit-post').length"))
    d.execute_script("window.scrollTo(0,0)"); time.sleep(1)
    d.execute_script("document.querySelector('shreddit-post a[slot=\"full-post-link\"]').click()"); time.sleep(6)
    print("post page:", d.execute_script("return [location.pathname.slice(0,40), document.querySelectorAll('shreddit-comment').length, !!document.querySelector('reddit-sidebar-nav')]"))
finally:
    d.quit()
