# More Settings for Reddit

Firefox add-on for **new Reddit** (www.reddit.com). Popup title: "Reddit Settings". Same popup layout as the other
"More Settings for X" add-ons (see `../DESIGN.md`). Built 2026-12-13 from the features Tim picked out of Sink It,
Reddit Enhancer, Load Reddit Images Directly and Reddit No Login Wall (catalog: `../audits/reddit-addons-catalog.md`).
All code written from scratch; only facts like Reddit's element names were checked against those add-ons.

## What it does

| Tab | Switches (default) |
|---|---|
| Video | Shift+. / Shift+, speed keys (on), max speed 3×, step 0.25×, show speed on video, start new videos at my speed. Videos still autoplay (Tim wants that). |
| Clean up | On: ads, app/login nags, award buttons; top bar Create, inbox, Advertise; left menu Games, News, Explore, Start a community, Create a custom feed, Reddit company links (About, Advertise, Developer Platform, Reddit Pro, Help, Blog, Careers, Press), rules and legal links + © line; "Help lead our community" moderator ad. Off: Chat, Join on posts, Best of Reddit, trending searches, Reddit Answers, related posts, community suggestions, home feed. Home and Popular always stay. Recommended posts in the feed stay. |
| Reading | Colour thread lines (on), fold AutoMod (off, Tim asked), next comment button (on), whole images (on), open images directly + full size (on), remember feed sort (on), comment sort (Reddit's choice). |
| Blocking | Subreddits, users, words: each list has its own switch. |
| Speed-ups | Skip off-screen posts (`content-visibility`), skip animations. |

Not included: office hours (Tim said no), old.reddit support (Tim uses new Reddit only).

Unload far-away posts was tried on 2026-12-13 and removed the same day: with it on, Tim's signed-in feed stopped
loading new posts. Don't take posts out of Reddit's feed.

Block Reddit tracking was removed on 2026-12-13: blocking w3-reporting / pi.reddit.com / /svc/shreddit/events /
perfMetrics broke signed-in Reddit (feed stopped at 3 posts, left menu never built). Logged-out pages were fine, so
always test signed in. Don't block Reddit's own requests.

## How it works

- `content.css`: every rule is behind a class on `<html>` (`msr-<setting>`) that `content.js` sets.
- Logged-out login wall: Reddit locks scrolling (`body.rpl-scroll-lock`); with nags hidden we unlock it while that wall is open.
- `content.js`: speed keys (the `<video>` is in `shreddit-player`'s open shadow root), sort redirects and link
  rewriting, blocking lists, AutoMod fold (`<details>` closed), image shapes, next-comment button, trending searches
  (a `<style>` put inside the search box's shadow root). Feed changes are grouped for 200 ms, nested roots are
  deduplicated and work yields after 120 steps or about 4 ms. Title and text edits revisit the affected post or
  comment. Block-list edits save immediately. Only page filtering waits for typing to settle.
- Thread colours: Reddit draws the lines with `--thread-color`; we set it per `depth` on `.comment-main-grid`.
- `background.js` turns the two request rulesets in `rules/` (image links) on and off.

## Testing

`uv run --no-project --with selenium python tools/test_local.py` runs the local Firefox checks in a temporary
profile against a loopback fixture. The temporary test package includes counters, simulated failed saves and
access to the local fixture. It does not use a Reddit account.

`uv run --no-project --with selenium python tools/test_msr.py` (uv at `~/AppData/Local/hermes/bin/uv`): loads the
add-on in headless Firefox against live, logged-out Reddit. 25/25 passed on 2026-12-13 (Firefox 162).

**Not checked yet (needs Tim's signed-in Reddit):** the signed-in left menu (Games, Start a community, custom feed,
Resources links), top bar buttons (Create, inbox, Advertise, Chat), the moderator ad, award buttons and ads only show
when logged in or weren't served to the test browser. Menu rows are matched by tracker name and by their text. Their selectors come from what Sink It and
Reddit Enhancer use, so they may need fixing once seen live. Trending searches only appear when the search box opens.

## Try it

`about:debugging#/runtime/this-firefox` → Load Temporary Add-on → pick `manifest.json`.

## Signed-in lessons (2026-12-13)

- Blocking Reddit's own report requests (w3-reporting, pi.reddit.com, /svc/shreddit/events, perfMetrics) broke
  signed-in Reddit: feed stuck at 3 posts, left menu never built. Removed. Logged out it looked fine.
- Signed-in left menu: Home/Popular/News/Explore are in `left-nav-top-section`'s shadow root (`#news-posts`,
  `#explore-communities`), so content.js adds a style there. Everything else is hidden by tracker `noun`.
  Never use `reddit-sidebar-nav nav:has(...)`: the whole menu is a `nav`, so it hides everything.
- Check with `tools/test_signed_in.py` before telling Tim a menu change works.
- Folded menu: content.js clicks Reddit's own `#flex-nav-collapse-button` once (localStorage `msr-folded`), then
  Reddit remembers the state on the account. `flex-left-nav-container[expanded="0"]` = folded. Tim tried an icon rail
  for the folded menu and didn't want it: keep Reddit's own folded look.
- Right column: Recent posts is `recent-posts`. An empty sidebar stays measurable outside the grid. Sidebar mutations,
  size changes, navigation, settings and returning to a visible tab can trigger a layout check. There is no idle
  polling. Post size uses CSS `zoom` on `#subgrid-container`.
- Post centred with a right column (>=1500px wide): `.main-container` gets an empty 316px column on the left.
- Moderator box is `#mod-recruitment-banner`.
- Keys: J/K/L and left/right arrows act only on a video playing in view or under the mouse, so Reddit's own
  J/K (next/previous post) still work otherwise. Enter on a post page jumps to the next top-level comment.
- Community column on every page is a panel off the right edge (`html.msr-rfold`, `#msr-rbtn`): click only (Tim didn't want hover),
  mirrored on the left strip, (localStorage `msr-right-open`). It floats, never back in the grid, so the post never moves. Left-menu fold retries up to 4 times, 3s apart, until Reddit reports folded.
- Centring: with the community panel tucked away the grid is one 732px column (any width); the right strip mirrors
  the left only while the left menu is folded (`.flex-nav-collapsed`). Many headless loads trigger Reddit's
  logged-out JS challenge for a while; signed-in copies still load.
