"""Load More Settings for Reddit into headless Firefox and check it on live (logged-out) Reddit.

Run:  uv run --no-project --with selenium python tools/test_msr.py
Screenshots go to the system temp folder.
"""
import json, os, sys, tempfile, time, urllib.parse
from pathlib import Path
from selenium import webdriver
from selenium.webdriver.common.action_chains import ActionChains
from selenium.webdriver.common.keys import Keys
from selenium.webdriver.firefox.options import Options
from selenium.webdriver.firefox.service import Service

EXT = str(Path(__file__).resolve().parent.parent)
OUT = tempfile.gettempdir()
UUID = "5c1e2d3a-8b7f-4e61-9a2c-3d4e5f6a7b8c"
ID = "more-settings-for-reddit@timwjt"

o = Options()
o.add_argument("-headless")
o.set_preference("extensions.webextensions.uuids", json.dumps({ID: UUID}))
o.set_preference("media.autoplay.default", 0)
d = webdriver.Firefox(options=o, service=Service(service_args=["--allow-system-access"]))
d.set_window_size(1400, 1000)
results = []


def check(name, ok, info=""):
    results.append((name, bool(ok)))
    print(("PASS " if ok else "FAIL ") + name, info, flush=True)


try:
    d.install_addon(EXT, temporary=True)
    time.sleep(2)
    print("Firefox", d.capabilities.get("browserVersion"))
    web = d.current_window_handle
    before = set(d.window_handles)
    with d.context(d.CONTEXT_CHROME):
        d.execute_script("gBrowser.addTab(arguments[0], {triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal()})",
                         f"moz-extension://{UUID}/popup.html")
    time.sleep(1.5)
    ext = (set(d.window_handles) - before).pop()

    def ext_js(script):
        d.switch_to.window(ext)
        r = d.execute_async_script("const done=arguments[arguments.length-1];(async()=>{" + script + "})().then(done,e=>done('ERR '+e))")
        d.switch_to.window(web)
        return r

    def setting(obj):
        ext_js(f"await browser.storage.local.set({json.dumps(obj)}); return 1;")
        time.sleep(0.6)

    # 0 popup renders, permissions
    d.switch_to.window(ext)
    d.set_window_size(600, 900)
    tabs = d.execute_script("return [...document.querySelectorAll('.tab')].map(t=>t.textContent)")
    check("popup tabs", tabs == ["Video", "Clean up", "Reading", "Blocking", "Speed-ups"], tabs)
    for t in tabs:
        d.execute_script("[...document.querySelectorAll('.tab')].find(x=>x.textContent===arguments[0]).click()", t)
        time.sleep(0.2)
        d.save_screenshot(os.path.join(OUT, f"msr-popup-{t.replace(' ', '').lower()}.png"))
    d.execute_script("document.querySelector('.tab').click()")
    d.set_window_size(1400, 1000)
    d.switch_to.window(web)
    perm = ext_js("return await browser.permissions.contains({origins:['https://*.reddit.com/*','https://*.redd.it/*']})")
    print("host access granted:", perm)
    rules = ext_js("return await browser.declarativeNetRequest.getEnabledRulesets()")
    check("rulesets on", sorted(rules) == ["fullsize", "images"], rules)

    # 1 page loads, classes on
    d.get("https://www.reddit.com/r/nextfuckinglevel/")
    time.sleep(7)
    info = d.execute_script("""return {cls: document.documentElement.className,
      posts: document.querySelectorAll('shreddit-post').length,
      track: performance.getEntriesByType('resource').filter(e=>/w3-reporting|pi\\.reddit|svc\\/shreddit\\/(events|perfMetrics)/.test(e.name) && e.responseStatus>0).map(e=>e.name.slice(0,60))}""")
    check("classes applied", "msr-on" in info["cls"] and "msr-hideAds" in info["cls"], info["cls"][:120])
    check("feed loads", info["posts"] > 0, info["posts"])

    # 1b menu/footer links (logged out they sit in .legal-links at the bottom of the right column)
    LINKS = """return Object.fromEntries([...document.querySelectorAll('.legal-links a')].map(a =>
      [a.textContent.replace(/\\s+/g,' ').trim().slice(0,30), getComputedStyle(a.closest('li')||a).display !== 'none']))"""
    links = d.execute_script(LINKS)
    print("footer links shown:", links)
    want_shown = ["Home", "Popular", "News"]
    want_hidden = ["Explore", "Best of Reddit", "Reddit Rules", "Privacy Policy", "User Agreement", "Accessibility", "OSA Information"]
    check("Home, Popular and News stay", all(links.get(k) for k in want_shown), {k: links.get(k) for k in want_shown})
    check("Explore, Best of Reddit and legal links hidden", all(links.get(k) is False for k in want_hidden), {k: links.get(k) for k in want_hidden})
    check("copyright line hidden", not any(v for k, v in links.items() if k.startswith("Reddit, Inc")))
    setting({"hideBestOf": False, "hideNews": True})
    time.sleep(0.6)
    links = d.execute_script(LINKS)
    check("Hide News hides it, Best of switch off brings it back", links.get("News") is False and links.get("Best of Reddit") is True, links)
    setting({"hideBestOf": True})
    time.sleep(0.6)
    links = d.execute_script(LINKS)
    check("switch on hides Best of Reddit again", links.get("Best of Reddit") is False, links.get("Best of Reddit"))
    setting({"hideNews": False})

    # 1c a stand-in menu with items inside shadow roots: must not be blanked (that happened on 2026-12-13)
    d.execute_script("""
      const nav = document.createElement('reddit-sidebar-nav');
      nav.id = 'msr-test-nav';
      const ul = document.createElement('ul');
      for (const label of ['Home', 'Explore', 'Start a community', 'Create a custom feed', 'Reddit Pro', 'Help']) {
        const li = document.createElement('li');
        const item = document.createElement('left-nav-test-item');
        const sr = item.attachShadow({mode: 'open'});
        sr.innerHTML = '<a href="#"><span class="icon"></span><span>' + label + '</span>' + (label === 'Reddit Pro' ? '<span>BETA</span>' : '') + '</a>';
        li.appendChild(item); ul.appendChild(li);
      }
      nav.appendChild(ul);
      document.body.appendChild(nav);""")
    time.sleep(1)
    fake = d.execute_script("""return [...document.querySelectorAll('#msr-test-nav li')].map(li => {
      const t = li.firstChild.shadowRoot.textContent.trim(); const hidden = [li, li.firstChild, ...li.firstChild.shadowRoot.querySelectorAll('*')].some(e => getComputedStyle(e).display === 'none');
      return [t, !hidden]; })""")
    print("stand-in menu shown:", fake)
    fm = dict(fake)
    check("menu built inside components is left alone, never blanked", all(v for _, v in fake), fm)
    nav_shown = d.execute_script("return getComputedStyle(document.getElementById('msr-test-nav')).display !== 'none' && getComputedStyle(document.querySelector('#msr-test-nav ul')).display !== 'none'")
    check("the menu itself stays visible", nav_shown)
    d.execute_script("document.getElementById('msr-test-nav').remove()")

    # 2 video speed keys
    vinfo = d.execute_script("""
      const ps=[...document.querySelectorAll('shreddit-player, shreddit-player-2')];
      const p=ps.find(p=>p.shadowRoot?.querySelector('video')); if(!p) return null;
      p.scrollIntoView({block:'center'}); return p.getAttribute('post-id');""")
    if vinfo:
        time.sleep(2)
        rate = lambda: d.execute_script("""const p=document.querySelector('shreddit-player[post-id="%s"], shreddit-player-2[post-id="%s"]'); return p.shadowRoot.querySelector('video').playbackRate""" % (vinfo, vinfo))
        r0 = rate()
        body = d.find_element("tag name", "body")
        ActionChains(d).key_down(Keys.SHIFT).send_keys(".").send_keys(".").key_up(Keys.SHIFT).perform()
        time.sleep(0.4)
        osd = d.execute_script("const n=document.getElementById('msr-osd'); return n && n.classList.contains('show') ? n.textContent : null")
        r1 = rate()
        d.save_screenshot(os.path.join(OUT, "msr-speed.png"))
        check("Shift+. speeds video up", r1 > r0, f"{r0} -> {r1}")
        check("speed shown on video", osd == f"{r1}×", osd)
        for _ in range(12):
            ActionChains(d).key_down(Keys.SHIFT).send_keys(".").key_up(Keys.SHIFT).perform()
        time.sleep(0.2)
        check("stops at max speed (3x)", rate() == 3, rate())
        ActionChains(d).key_down(Keys.SHIFT).send_keys(",").key_up(Keys.SHIFT).perform()
        time.sleep(0.8)
        check("Shift+, slows down", rate() == 2.75, rate())
        saved = ext_js("return (await browser.storage.local.get('lastSpeed')).lastSpeed")
        check("speed remembered", saved == 2.75, saved)
        vid = """const p=document.querySelector('shreddit-player[post-id="%s"], shreddit-player-2[post-id="%s"]'); return p.shadowRoot.querySelector('video')""" % (vinfo, vinfo)
        d.execute_script(vid.replace("return ", "const v=") + "; v.muted=true; v.play(); v.currentTime=Math.min(20, (v.duration||40)/2);")
        time.sleep(1)
        t0 = d.execute_script(vid + ".currentTime")
        ActionChains(d).send_keys("j").perform(); time.sleep(0.4)
        t1 = d.execute_script(vid + ".currentTime")
        check("J goes back", t1 < t0 - 3, f"{t0} -> {t1}")
        ActionChains(d).send_keys("l").perform(); time.sleep(0.4)
        t2 = d.execute_script(vid + ".currentTime")
        check("L goes forward", t2 > t1 + 3, f"{t1} -> {t2}")
        ActionChains(d).send_keys(Keys.ARROW_LEFT).perform(); time.sleep(0.4)
        t3 = d.execute_script(vid + ".currentTime")
        check("left arrow goes back", t3 < t2 - 2, f"{t2} -> {t3}")
        ActionChains(d).send_keys("k").perform(); time.sleep(0.4)
        check("K pauses", d.execute_script(vid + ".paused"))
    else:
        check("found a video player", False)

    # 3 blocking: user, word
    first = d.execute_script("const p=document.querySelector('shreddit-post'); return [p.getAttribute('author'), p.getAttribute('post-title'), p.getAttribute('subreddit-name')]")
    setting({"blockedUsers": [first[0]]})
    hidden = d.execute_script("const p=document.querySelector('shreddit-post[author=\"%s\"]'); return getComputedStyle(p.closest('article')||p).display" % first[0])
    check("blocked user's post hidden", hidden == "none", hidden)
    setting({"blockUsers": False})
    shown = d.execute_script("const p=document.querySelector('shreddit-post[author=\"%s\"]'); return getComputedStyle(p.closest('article')||p).display" % first[0])
    check("user block switch off shows it again", shown != "none", shown)
    setting({"blockUsers": True, "blockedUsers": []})
    word = max(first[1].split(), key=len).strip(".,!?\"'():")
    setting({"blockedWords": [word]})
    time.sleep(0.5)
    hid = d.execute_script("const p=document.querySelector('shreddit-post'); return (p.closest('article')||p).getAttribute('data-msr-blocked')")
    check("blocked word hides post", hid == "word", f"{word!r} -> {hid}")
    setting({"blockedWords": []})
    time.sleep(0.5)
    hid = d.execute_script("const p=document.querySelector('shreddit-post'); return (p.closest('article')||p).getAttribute('data-msr-blocked')")
    check("clearing the word shows it again", hid is None, hid)

    # 4 power off
    setting({"enabled": False})
    cls = d.execute_script("return document.documentElement.className")
    check("power off removes all classes", "msr-" not in cls, cls)
    rules = ext_js("return await browser.declarativeNetRequest.getEnabledRulesets()")
    check("power off turns request rules off", rules == [], rules)
    setting({"enabled": True})

    # 5 feed sort remembered
    d.get("https://www.reddit.com/r/aww/new/")
    time.sleep(4)
    fs = ext_js("return (await browser.storage.local.get('feedSort')).feedSort")
    check("feed sort remembered", fs == "new", fs)
    d.get("https://www.reddit.com/r/pics/")
    time.sleep(4)
    check("other subreddit opens with that sort", "/r/pics/new/" in d.current_url, d.current_url)
    setting({"feedSort": ""})

    # 6 comment sort, thread colours, next button
    setting({"commentSort": "top"})
    d.get("https://www.reddit.com/r/AskReddit/")
    time.sleep(4)
    link = d.execute_script("return document.querySelector('shreddit-post').getAttribute('permalink')")
    d.get("https://www.reddit.com" + link)
    time.sleep(6)
    check("comment sort added to address", "sort=top" in d.current_url, d.current_url)
    sortlabel = d.execute_script("return document.querySelector('shreddit-comments-sort-dropdown [slot=\"selected-item\"]')?.textContent.trim()")
    check("Reddit shows Top sort", sortlabel == "Top", sortlabel)
    tc = d.execute_script("const g=document.querySelector('shreddit-comment[depth=\"0\"] > details > .comment-main-grid'); return g && getComputedStyle(g).getPropertyValue('--thread-color').trim()")
    check("thread colour set", tc == "#e8676b", tc)
    check("no arrow button on the page", d.execute_script("return !document.getElementById('msr-next')"))
    d.execute_script("document.activeElement?.blur(); window.scrollTo(0, 0)")
    y0 = d.execute_script("return scrollY")
    ActionChains(d).send_keys(Keys.ENTER).perform(); time.sleep(0.5)
    ActionChains(d).send_keys(Keys.ENTER).perform(); time.sleep(0.5)
    check("Enter jumps to next comment", d.execute_script("return scrollY") > y0)
    d.save_screenshot(os.path.join(OUT, "msr-comments.png"))
    setting({"commentSort": ""})

    # 7 images open directly
    d.get("https://www.reddit.com/media?url=" + urllib.parse.quote("https://i.redd.it/8ydon4q4a67i1.jpeg", safe=""))
    time.sleep(4)
    check("/media page goes to the image", d.current_url.startswith("https://i.redd.it/"), d.current_url)
    ct = d.execute_script("return document.contentType")
    check("i.redd.it gives the image, not a page", ct.startswith("image/"), ct)
finally:
    print(f"\n{sum(ok for _, ok in results)}/{len(results)} passed")
    d.quit()
